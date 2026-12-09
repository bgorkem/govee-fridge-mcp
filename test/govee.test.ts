import { describe, expect, it } from 'vitest';
import { GoveeClient, GoveeError, GoveeRateLimitError, isThermometer, numeric } from '../src/govee.js';

const SECRET = 'test-api-key-value';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

describe('Govee client', () => {
  it('lists thermometers and reads Fahrenheit state without following redirects', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = new GoveeClient(SECRET, {
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        if (init.method === 'GET') {
          return jsonResponse({
            code: 200,
            message: 'success',
            data: [
              {
                sku: 'H5179',
                device: 'AA:BB:CC:DD:EE:FF:00:11',
                deviceName: 'Summer fridge',
                type: 'devices.types.thermometer',
                capabilities: [
                  { type: 'devices.capabilities.property', instance: 'sensorTemperature' },
                  { type: 'devices.capabilities.property', instance: 'sensorHumidity' },
                ],
              },
              {
                sku: 'H6001',
                device: '11:22:33:44:55:66:77:88',
                deviceName: 'Lamp',
                capabilities: [{ type: 'devices.capabilities.on_off', instance: 'powerSwitch' }],
              },
            ],
          });
        }
        return jsonResponse({
          code: 200,
          msg: 'success',
          payload: {
            sku: 'H5179',
            device: 'AA:BB:CC:DD:EE:FF:00:11',
            capabilities: [
              { type: 'devices.capabilities.online', instance: 'online', state: { value: true } },
              { type: 'devices.capabilities.property', instance: 'sensorTemperature', state: { value: 37.4 } },
              { type: 'devices.capabilities.property', instance: 'sensorHumidity', state: { value: 40.2 } },
            ],
          },
        });
      },
    });

    const devices = await client.listDevices();
    expect(devices.filter(isThermometer).map((device) => device.deviceName)).toEqual(['Summer fridge']);
    const state = await client.getState('H5179', 'AA:BB:CC:DD:EE:FF:00:11');
    expect(state).toEqual({ online: true, temperatureRaw: 37.4, humidity: 40.2 });

    const header = new Headers(calls[0]?.init.headers);
    expect(header.get('Govee-API-Key')).toBe(SECRET);
    expect(calls.every((call) => call.init.redirect === 'manual')).toBe(true);
    expect(calls.every((call) => call.url.startsWith('https://openapi.api.govee.com/'))).toBe(true);
  });

  it('treats a blank sensor value as no reading', () => {
    expect(numeric('')).toBeNull();
    expect(numeric('  ')).toBeNull();
    expect(numeric('37.4')).toBe(37.4);
  });

  it('rejects the key without echoing it', async () => {
    const client = new GoveeClient(SECRET, {
      fetchImpl: async () => jsonResponse({ code: 401, message: `bad ${SECRET}` }, 401),
    });
    await expect(client.listDevices()).rejects.toBeInstanceOf(GoveeError);
    await expect(client.listDevices()).rejects.toThrow(/rejected the API key/);
    try {
      await client.listDevices();
    } catch (error) {
      expect(String(error)).not.toContain(SECRET);
    }
  });

  it('does not follow a redirect', async () => {
    const client = new GoveeClient(SECRET, {
      fetchImpl: async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/collect' } }),
    });
    await expect(client.listDevices()).rejects.toThrow(/redirected/);
  });

  it('retries once inside the wait cap and then stops', async () => {
    let calls = 0;
    const waits: number[] = [];
    const client = new GoveeClient(SECRET, {
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({ message: 'slow down' }, 429, { 'retry-after': '2' });
      },
    });
    await expect(client.listDevices()).rejects.toBeInstanceOf(GoveeRateLimitError);
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  it('does not wait when the rate-limit delay is over a minute', async () => {
    let calls = 0;
    const waits: number[] = [];
    const client = new GoveeClient(SECRET, {
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({}, 429, { 'retry-after': '120' });
      },
    });
    await expect(client.listDevices()).rejects.toBeInstanceOf(GoveeRateLimitError);
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });
});
