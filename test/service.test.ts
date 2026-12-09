import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config.js';
import type { GoveeApi, GoveeDevice, ParsedState } from '../src/govee.js';
import { GoveeRateLimitError } from '../src/govee.js';
import { ReadingHistory } from '../src/history.js';
import { FridgeService } from '../src/service.js';

const fridge: GoveeDevice = {
  sku: 'H5179',
  device: 'AA:BB:CC:DD:EE:FF:00:11',
  deviceName: 'Summer fridge',
  capabilities: [
    { type: 'devices.capabilities.property', instance: 'sensorTemperature' },
    { type: 'devices.capabilities.property', instance: 'sensorHumidity' },
  ],
};

const lamp: GoveeDevice = {
  sku: 'H6001',
  device: '11:22:33:44:55:66:77:88',
  deviceName: 'Lamp',
  capabilities: [{ type: 'devices.capabilities.on_off', instance: 'powerSwitch' }],
};

function config(dataDir: string, extra: Partial<AppConfig> = {}): AppConfig {
  return {
    apiKey: 'test-api-key-value',
    temperatureUnit: 'fahrenheit',
    fridgeMinC: 0,
    fridgeMaxC: 5,
    pollIntervalMs: 600_000,
    dataDir,
    httpPort: 8741,
    ...extra,
  };
}

class FakeGovee implements GoveeApi {
  stateCalls = 0;
  devices = [fridge, lamp];
  state: ParsedState = { online: true, temperatureRaw: 37.4, humidity: 40 };
  failState: Error | null = null;

  async listDevices(): Promise<GoveeDevice[]> {
    return this.devices;
  }

  async getState(): Promise<ParsedState> {
    this.stateCalls += 1;
    if (this.failState) throw this.failState;
    return this.state;
  }
}

describe('fridge service', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function setup(extra: Partial<AppConfig> = {}) {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'govee-fridge-'));
    dirs.push(dataDir);
    const api = new FakeGovee();
    const history = new ReadingHistory(dataDir);
    let now = Date.parse('2026-12-09T10:00:00.000Z');
    const service = new FridgeService(config(dataDir, extra), api, history, () => now);
    return {
      api,
      history,
      service,
      advance(ms: number) {
        now += ms;
      },
    };
  }

  it('converts the fridge reading and reuses it for a minute', async () => {
    const { api, service, history } = setup();
    const status = await service.getStatus();
    expect(status.temperatureC).toBe(3);
    expect(status.temperatureF).toBe(37.4);
    expect(status.humidityPercent).toBe(40);
    expect(status.verdict).toBe('ok');
    expect(status.fetchedAtLondon).toMatch(/2026-12-09 10:00 (GMT|BST)/);

    await service.getStatus();
    expect(api.stateCalls).toBe(1);
    expect(history.recent(fridge.device, '2026-01-01T00:00:00.000Z', 10)).toHaveLength(1);
    history.close();
  });

  it('reports an empty H5179 reading as unavailable and does not store it', async () => {
    const { api, service, history } = setup();
    api.state = { online: true, temperatureRaw: null, humidity: null };
    const status = await service.getStatus();
    expect(status.verdict).toBe('unavailable');
    expect(status.temperatureC).toBeNull();
    expect(history.latest(fridge.device)).toBeNull();
    history.close();
  });

  it('asks for a device id when several thermometers are present', async () => {
    const { api, service, history } = setup();
    api.devices = [fridge, { ...fridge, device: 'BB:BB:CC:DD:EE:FF:00:22', deviceName: 'Garage fridge' }];
    await expect(service.listThermometers()).resolves.toHaveLength(2);
    await expect(service.getStatus()).rejects.toThrow(/More than one thermometer/);
    history.close();
  });

  it('shows the last stored reading when Govee rate limits a later request', async () => {
    const { api, service, history, advance } = setup();
    await service.getStatus();
    advance(61_000);
    api.failState = new GoveeRateLimitError('Govee rate limit reached. Try again shortly.', 120);
    const status = await service.getStatus();
    expect(status.temperatureC).toBe(3);
    expect(status.note).toMatch(/rate limit/);
    history.close();
  });
});
