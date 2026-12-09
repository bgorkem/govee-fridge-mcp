import type { TemperatureUnit } from './config.js';

export type RangeVerdict = 'ok' | 'cold' | 'warm';
export type FridgeVerdict = RangeVerdict | 'offline' | 'unavailable';

export function roundTo(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function toCelsiusAndFahrenheit(
  raw: number,
  unit: TemperatureUnit,
): { temperatureC: number; temperatureF: number } {
  if (unit === 'celsius') {
    return {
      temperatureC: roundTo(raw, 2),
      temperatureF: roundTo((raw * 9) / 5 + 32, 2),
    };
  }
  return {
    temperatureC: roundTo(((raw - 32) * 5) / 9, 2),
    temperatureF: roundTo(raw, 2),
  };
}

export function rangeVerdict(temperatureC: number, minC: number, maxC: number): RangeVerdict {
  if (temperatureC < minC) return 'cold';
  if (temperatureC > maxC) return 'warm';
  return 'ok';
}

export function fridgeVerdict(input: {
  temperatureC: number | null;
  online: boolean | null;
  minC: number;
  maxC: number;
}): { verdict: FridgeVerdict; range: RangeVerdict | null } {
  if (input.temperatureC === null || !Number.isFinite(input.temperatureC)) {
    return { verdict: 'unavailable', range: null };
  }
  const range = rangeVerdict(input.temperatureC, input.minC, input.maxC);
  if (input.online === false) return { verdict: 'offline', range };
  return { verdict: range, range };
}
