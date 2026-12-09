import type { AppConfig } from './config.js';
import { fridgeVerdict, toCelsiusAndFahrenheit, type FridgeVerdict, type RangeVerdict } from './fridge.js';
import { GoveeError, GoveeRateLimitError, isThermometer, type GoveeApi, type GoveeDevice } from './govee.js';
import type { ReadingHistory, StoredReading } from './history.js';
import { redact } from './redact.js';
import { formatLondon } from './time.js';

const CACHE_MS = 60_000;
const DEVICE_LIST_CACHE_MS = 5 * 60_000;
const HISTORY_LIMIT = 500;

export interface DeviceRef {
  id: string;
  sku: string;
  name: string;
}

export interface FridgeStatus {
  device: DeviceRef;
  temperatureC: number | null;
  temperatureF: number | null;
  humidityPercent: number | null;
  online: boolean | null;
  unitFromApi: AppConfig['temperatureUnit'];
  verdict: FridgeVerdict;
  range: RangeVerdict | null;
  bandC: { min: number; max: number };
  fetchedAt: string;
  fetchedAtLondon: string;
  note: string | null;
}

export interface DeviceSelector {
  deviceId?: string;
  deviceName?: string;
}

export class FridgeService {
  private devices: { at: number; list: GoveeDevice[] } | null = null;
  private cache = new Map<string, { at: number; status: FridgeStatus }>();
  private inflight = new Map<string, Promise<FridgeStatus>>();

  constructor(
    private readonly config: AppConfig,
    private readonly client: GoveeApi,
    private readonly history: ReadingHistory,
    private readonly now: () => number = Date.now,
  ) {}

  async listThermometers(): Promise<DeviceRef[]> {
    const devices = await this.deviceList();
    return devices.filter(isThermometer).map(toRef);
  }

  async getStatus(selector: DeviceSelector = {}, force = false): Promise<FridgeStatus> {
    const device = await this.resolve(selector);
    const cached = this.cache.get(device.device);
    if (!force && cached && this.now() - cached.at < CACHE_MS) return cached.status;

    const existing = this.inflight.get(device.device);
    if (existing) return existing;

    const pending = this.fetchStatus(device).finally(() => {
      this.inflight.delete(device.device);
    });
    this.inflight.set(device.device, pending);
    return pending;
  }

  async getHistory(selector: DeviceSelector = {}, hours = 24): Promise<StoredReading[]> {
    const deviceId = await this.resolveHistoryDevice(selector);
    const since = new Date(this.now() - hours * 60 * 60 * 1000).toISOString();
    return this.history.recent(deviceId, since, HISTORY_LIMIT);
  }

  private async fetchStatus(device: GoveeDevice): Promise<FridgeStatus> {
    try {
      const state = await this.client.getState(device.sku, device.device);
      const status = this.buildStatus(device, state.temperatureRaw, state.humidity, state.online, new Date(this.now()).toISOString(), null);
      this.cache.set(device.device, { at: this.now(), status });
      this.record(status);
      return status;
    } catch (error) {
      const fallback = this.fallbackStatus(device, error);
      if (fallback) return fallback;
      throw new GoveeError(redact(error instanceof Error ? error.message : 'Govee request failed.', this.config.apiKey), null);
    }
  }

  private fallbackStatus(device: GoveeDevice, error: unknown): FridgeStatus | null {
    const cached = this.cache.get(device.device)?.status ?? storedToStatus(this.history.latest(device.device), this.config);
    if (!cached) return null;
    const rateLimited = error instanceof GoveeRateLimitError;
    const note = rateLimited
      ? 'Govee rate limit reached. Showing the last stored reading.'
      : 'Govee could not be reached. Showing the last stored reading.';
    return { ...cached, note };
  }

  private buildStatus(
    device: GoveeDevice,
    temperatureRaw: number | null,
    humidity: number | null,
    online: boolean | null,
    fetchedAt: string,
    note: string | null,
  ): FridgeStatus {
    const converted = temperatureRaw === null ? null : toCelsiusAndFahrenheit(temperatureRaw, this.config.temperatureUnit);
    const judged = fridgeVerdict({
      temperatureC: converted?.temperatureC ?? null,
      online,
      minC: this.config.fridgeMinC,
      maxC: this.config.fridgeMaxC,
    });
    return {
      device: toRef(device),
      temperatureC: converted?.temperatureC ?? null,
      temperatureF: converted?.temperatureF ?? null,
      humidityPercent: humidity === null ? null : Math.round(humidity * 10) / 10,
      online,
      unitFromApi: this.config.temperatureUnit,
      verdict: judged.verdict,
      range: judged.range,
      bandC: { min: this.config.fridgeMinC, max: this.config.fridgeMaxC },
      fetchedAt,
      fetchedAtLondon: formatLondon(fetchedAt),
      note,
    };
  }

  private record(status: FridgeStatus): void {
    if (status.temperatureC === null || status.temperatureF === null) return;
    this.history.insert({
      deviceId: status.device.id,
      sku: status.device.sku,
      deviceName: status.device.name,
      temperatureC: status.temperatureC,
      temperatureF: status.temperatureF,
      humidityPercent: status.humidityPercent,
      online: status.online,
      verdict: status.verdict,
      fetchedAt: status.fetchedAt,
    });
  }

  private async deviceList(): Promise<GoveeDevice[]> {
    if (this.devices && this.now() - this.devices.at < DEVICE_LIST_CACHE_MS) return this.devices.list;
    const list = await this.client.listDevices();
    this.devices = { at: this.now(), list };
    return list;
  }

  private async resolve(selector: DeviceSelector): Promise<GoveeDevice> {
    assertSelector(selector);
    const devices = await this.deviceList();
    const thermometers = devices.filter(isThermometer);
    const deviceId = selector.deviceId ?? (selector.deviceName ? undefined : this.config.deviceId);
    const deviceName = selector.deviceName ?? (selector.deviceId ? undefined : this.config.deviceName);

    if (deviceId) {
      const found =
        thermometers.find((device) => device.device.toLowerCase() === deviceId.toLowerCase()) ??
        devices.find((device) => device.device.toLowerCase() === deviceId.toLowerCase());
      if (!found) throw new GoveeError(`No Govee device has id ${deviceId}.`, null);
      return found;
    }

    if (deviceName) {
      const matches = thermometers.filter((device) => device.deviceName.toLowerCase() === deviceName.toLowerCase());
      if (matches.length === 1) return matches[0]!;
      if (matches.length === 0) throw new GoveeError(`No thermometer is named ${deviceName}.`, null);
      throw new GoveeError(`More than one thermometer is named ${deviceName}. Set GOVEE_DEVICE_ID.`, null);
    }

    if (thermometers.length === 1) return thermometers[0]!;
    if (thermometers.length === 0) {
      throw new GoveeError('This Govee account has no device that reports sensorTemperature.', null);
    }
    const names = thermometers.map((device) => `${device.deviceName} (${device.sku}, ${device.device})`).join('; ');
    throw new GoveeError(`More than one thermometer is on this account. Set GOVEE_DEVICE_ID or GOVEE_DEVICE_NAME. Found: ${names}`, null);
  }

  private async resolveHistoryDevice(selector: DeviceSelector): Promise<string> {
    try {
      return (await this.resolve(selector)).device;
    } catch (error) {
      if (this.config.deviceId && !selector.deviceId && !selector.deviceName) return this.config.deviceId;
      throw error;
    }
  }
}

function toRef(device: GoveeDevice): DeviceRef {
  return { id: device.device, sku: device.sku, name: device.deviceName };
}

function storedToStatus(reading: StoredReading | null, config: AppConfig): FridgeStatus | null {
  if (!reading) return null;
  const judged = fridgeVerdict({
    temperatureC: reading.temperatureC,
    online: reading.online,
    minC: config.fridgeMinC,
    maxC: config.fridgeMaxC,
  });
  return {
    device: { id: reading.deviceId, sku: reading.sku, name: reading.deviceName },
    temperatureC: reading.temperatureC,
    temperatureF: reading.temperatureF,
    humidityPercent: reading.humidityPercent,
    online: reading.online,
    unitFromApi: config.temperatureUnit,
    verdict: judged.verdict,
    range: judged.range,
    bandC: { min: config.fridgeMinC, max: config.fridgeMaxC },
    fetchedAt: reading.fetchedAt,
    fetchedAtLondon: formatLondon(reading.fetchedAt),
    note: null,
  };
}

function assertSelector(selector: DeviceSelector): void {
  for (const value of [selector.deviceId, selector.deviceName]) {
    if (value === undefined) continue;
    if (value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new GoveeError('Device id and name must be short text without control characters.', null);
    }
  }
}

export function startPoller(
  service: FridgeService,
  intervalMs: number,
  log: (line: string) => void = console.error,
  secret?: string,
): () => void {
  let stopped = false;
  let running = false;

  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await service.getStatus({}, true);
    } catch (error) {
      log(redact(error instanceof Error ? error.message : 'Fridge poll failed.', secret));
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
