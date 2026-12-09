import path from 'node:path';

export type TemperatureUnit = 'fahrenheit' | 'celsius';

export interface AppConfig {
  apiKey: string;
  deviceId?: string;
  deviceName?: string;
  temperatureUnit: TemperatureUnit;
  fridgeMinC: number;
  fridgeMaxC: number;
  pollIntervalMs: number;
  dataDir: string;
  httpPort: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const MIN_POLL_SECONDS = 60;
const MAX_POLL_SECONDS = 86_400;

function optionalText(value: string | undefined, label: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 200 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new ConfigError(`${label} must be short text without control characters.`);
  }
  return trimmed;
}

function numberSetting(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new ConfigError(`${name} must be a number.`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv, cwd = process.cwd()): AppConfig {
  const apiKey = env.GOVEE_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new ConfigError(
      'Set GOVEE_API_KEY to the key from the Govee Home app (Profile, Settings, Apply for API Key).',
    );
  }

  const unitRaw = (env.GOVEE_TEMP_UNIT ?? 'fahrenheit').trim().toLowerCase();
  if (unitRaw !== 'fahrenheit' && unitRaw !== 'celsius') {
    throw new ConfigError('GOVEE_TEMP_UNIT must be fahrenheit or celsius.');
  }

  const fridgeMinC = numberSetting(env.FRIDGE_MIN_C, 0, 'FRIDGE_MIN_C');
  const fridgeMaxC = numberSetting(env.FRIDGE_MAX_C, 5, 'FRIDGE_MAX_C');
  if (fridgeMinC >= fridgeMaxC) {
    throw new ConfigError('FRIDGE_MIN_C must be lower than FRIDGE_MAX_C.');
  }
  if (fridgeMinC < -40 || fridgeMaxC > 80) {
    throw new ConfigError('The fridge band must stay between -40°C and 80°C.');
  }

  const pollSeconds = numberSetting(env.POLL_INTERVAL_SECONDS, 600, 'POLL_INTERVAL_SECONDS');
  if (!Number.isInteger(pollSeconds) || pollSeconds < MIN_POLL_SECONDS || pollSeconds > MAX_POLL_SECONDS) {
    throw new ConfigError(
      `POLL_INTERVAL_SECONDS must be a whole number from ${MIN_POLL_SECONDS} to ${MAX_POLL_SECONDS}.`,
    );
  }

  const httpPort = numberSetting(env.GOVEE_HTTP_PORT, 8741, 'GOVEE_HTTP_PORT');
  if (!Number.isInteger(httpPort) || httpPort < 1 || httpPort > 65535) {
    throw new ConfigError('GOVEE_HTTP_PORT must be a whole number from 1 to 65535.');
  }

  const dataDirRaw = (env.DATA_DIR ?? './data').trim();
  if (!dataDirRaw || dataDirRaw.includes('\0')) {
    throw new ConfigError('DATA_DIR must be a directory path.');
  }

  const deviceId = optionalText(env.GOVEE_DEVICE_ID, 'GOVEE_DEVICE_ID');
  const deviceName = optionalText(env.GOVEE_DEVICE_NAME, 'GOVEE_DEVICE_NAME');

  return {
    apiKey,
    ...(deviceId ? { deviceId } : {}),
    ...(deviceName ? { deviceName } : {}),
    temperatureUnit: unitRaw,
    fridgeMinC,
    fridgeMaxC,
    pollIntervalMs: pollSeconds * 1000,
    dataDir: path.resolve(cwd, dataDirRaw),
    httpPort,
  };
}
