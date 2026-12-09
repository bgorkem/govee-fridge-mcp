import { describe, expect, it } from 'vitest';
import { fridgeVerdict, roundTo, toCelsiusAndFahrenheit } from '../src/fridge.js';

describe('temperature conversion', () => {
  it('converts a published H5179 Fahrenheit reading to Celsius', () => {
    expect(toCelsiusAndFahrenheit(55.04, 'fahrenheit')).toEqual({ temperatureC: 12.8, temperatureF: 55.04 });
  });

  it('keeps a Celsius reading when that unit is configured', () => {
    expect(toCelsiusAndFahrenheit(4.5, 'celsius')).toEqual({ temperatureC: 4.5, temperatureF: 40.1 });
  });

  it('rounds half-tenths without drifting', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
  });
});

describe('fridge verdict', () => {
  const band = { minC: 0, maxC: 5 };

  it('accepts the edges of the band', () => {
    expect(fridgeVerdict({ temperatureC: 0, online: true, ...band })).toEqual({ verdict: 'ok', range: 'ok' });
    expect(fridgeVerdict({ temperatureC: 5, online: true, ...band })).toEqual({ verdict: 'ok', range: 'ok' });
  });

  it('marks a warmer or colder fridge', () => {
    expect(fridgeVerdict({ temperatureC: 5.01, online: true, ...band }).verdict).toBe('warm');
    expect(fridgeVerdict({ temperatureC: -0.01, online: true, ...band }).verdict).toBe('cold');
  });

  it('keeps an offline cached temperature visible and says the device is offline', () => {
    expect(fridgeVerdict({ temperatureC: 3, online: false, ...band })).toEqual({ verdict: 'offline', range: 'ok' });
  });

  it('says unavailable when Govee sends no number', () => {
    expect(fridgeVerdict({ temperatureC: null, online: false, ...band })).toEqual({
      verdict: 'unavailable',
      range: null,
    });
  });
});
