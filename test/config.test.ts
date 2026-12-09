import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

describe('config', () => {
  it('requires an API key and applies the fridge defaults', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    const config = loadConfig({ GOVEE_API_KEY: 'test-api-key-value' }, '/work');
    expect(config.temperatureUnit).toBe('fahrenheit');
    expect(config.fridgeMinC).toBe(0);
    expect(config.fridgeMaxC).toBe(5);
    expect(config.pollIntervalMs).toBe(600_000);
    expect(config.dataDir).toBe('/work/data');
    expect(config.httpPort).toBe(8741);
    expect(config.deviceId).toBeUndefined();
  });

  it('rejects a poll interval that would hammer the API', () => {
    expect(() => loadConfig({ GOVEE_API_KEY: 'test-api-key-value', POLL_INTERVAL_SECONDS: '1' })).toThrow(
      /POLL_INTERVAL_SECONDS/,
    );
  });
});
