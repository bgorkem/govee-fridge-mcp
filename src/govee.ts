import { redact } from './redact.js';

const GOVEE_ORIGIN = 'https://openapi.api.govee.com';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRY_WAIT_SECONDS = 60;

export interface GoveeDevice {
  sku: string;
  device: string;
  deviceName: string;
  type?: string;
  capabilities: { type: string; instance: string }[];
}

export interface ParsedState {
  online: boolean | null;
  temperatureRaw: number | null;
  humidity: number | null;
}

export class GoveeError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'GoveeError';
  }
}

export class GoveeRateLimitError extends GoveeError {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message, 429);
    this.name = 'GoveeRateLimitError';
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface RequestOptions {
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
}

export interface GoveeApi {
  listDevices(): Promise<GoveeDevice[]>;
  getState(sku: string, device: string): Promise<ParsedState>;
}

export class GoveeClient implements GoveeApi {
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly apiKey: string,
    options: RequestOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async listDevices(): Promise<GoveeDevice[]> {
    const body = await this.request('GET', '/router/api/v1/user/devices');
    const data = Array.isArray(body.data) ? body.data : [];
    return data.filter(isRecord).map(parseDevice).filter((device): device is GoveeDevice => device !== null);
  }

  async getState(sku: string, device: string): Promise<ParsedState> {
    const body = await this.request('POST', '/router/api/v1/device/state', {
      requestId: crypto.randomUUID(),
      payload: { sku, device },
    });
    const payload = isRecord(body.payload) ? body.payload : {};
    const capabilities = Array.isArray(payload.capabilities) ? payload.capabilities : [];
    return {
      online: booleanish(capabilityValue(capabilities, 'online')),
      temperatureRaw: numeric(capabilityValue(capabilities, 'sensorTemperature')),
      humidity: numeric(capabilityValue(capabilities, 'sensorHumidity')),
    };
  }

  private async request(method: 'GET' | 'POST', path: string, jsonBody?: unknown): Promise<Record<string, unknown>> {
    try {
      return await this.requestOnce(method, path, jsonBody);
    } catch (error) {
      if (!(error instanceof GoveeRateLimitError) || error.retryAfterSeconds > MAX_RETRY_WAIT_SECONDS) {
        throw error;
      }
      await this.sleep(Math.max(error.retryAfterSeconds, 1) * 1000);
      return await this.requestOnce(method, path, jsonBody);
    }
  }

  private async requestOnce(
    method: 'GET' | 'POST',
    path: string,
    jsonBody?: unknown,
  ): Promise<Record<string, unknown>> {
    const url = new URL(path, GOVEE_ORIGIN);
    if (url.origin !== GOVEE_ORIGIN) {
      throw new GoveeError('Refusing to call a host other than the Govee API.', null);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Govee-API-Key': this.apiKey,
          'User-Agent': 'govee-fridge-mcp/1.0',
        },
        ...(jsonBody === undefined ? {} : { body: JSON.stringify(jsonBody) }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'network request failed';
      throw new GoveeError(`Could not reach Govee: ${this.safe(message)}`, null);
    }

    if (response.status >= 300 && response.status < 400) {
      throw new GoveeError('Govee redirected the request. The redirect was not followed.', response.status);
    }

    const text = await response.text();
    const parsed = parseJson(text);
    const code = typeof parsed.code === 'number' ? parsed.code : response.status;
    const detail = this.safe(typeof parsed.message === 'string' ? parsed.message : typeof parsed.msg === 'string' ? parsed.msg : '');

    if (response.status === 401 || code === 401) {
      throw new GoveeError('Govee rejected the API key.', 401);
    }
    if (response.status === 429 || code === 429) {
      throw new GoveeRateLimitError(
        'Govee rate limit reached. Try again shortly.',
        retryAfterSeconds(response.headers.get('retry-after')),
      );
    }
    if (response.status >= 400 || code !== 200) {
      throw new GoveeError(detail ? `Govee request failed (${code}): ${detail}` : `Govee request failed (${code}).`, response.status);
    }
    return parsed;
  }

  private safe(text: string): string {
    return redact(text, this.apiKey);
  }
}

function parseJson(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

function retryAfterSeconds(header: string | null): number {
  if (!header) return 2;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(header);
  if (Number.isNaN(date)) return 2;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDevice(value: Record<string, unknown>): GoveeDevice | null {
  if (typeof value.sku !== 'string' || typeof value.device !== 'string') return null;
  const capabilities = Array.isArray(value.capabilities) ? value.capabilities.filter(isRecord) : [];
  const device: GoveeDevice = {
    sku: value.sku,
    device: value.device,
    deviceName: typeof value.deviceName === 'string' && value.deviceName.trim() ? value.deviceName.trim() : value.sku,
    capabilities: capabilities
      .filter((entry) => typeof entry.type === 'string' && typeof entry.instance === 'string')
      .map((entry) => ({ type: String(entry.type), instance: String(entry.instance) })),
  };
  if (typeof value.type === 'string') device.type = value.type;
  return device;
}

function capabilityValue(capabilities: unknown[], instance: string): unknown {
  for (const entry of capabilities) {
    if (!isRecord(entry) || entry.instance !== instance) continue;
    const state = entry.state;
    if (isRecord(state) && 'value' in state) return state.value;
  }
  return undefined;
}

export function numeric(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function booleanish(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 'true') return true;
  if (value === 0 || value === 'false') return false;
  return null;
}

export function isThermometer(device: GoveeDevice): boolean {
  return device.capabilities.some((capability) => capability.instance === 'sensorTemperature');
}
