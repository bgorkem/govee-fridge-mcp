#!/usr/bin/env node
import { ConfigError, loadConfig } from './config.js';
import { GoveeClient } from './govee.js';
import { ReadingHistory } from './history.js';
import { FridgeService } from './service.js';
import type { FridgeStatus } from './service.js';

function format(status: FridgeStatus): string {
  const temperature =
    status.temperatureC === null || status.temperatureF === null
      ? 'no temperature'
      : `${status.temperatureC.toFixed(1)}°C (${status.temperatureF.toFixed(1)}°F)`;
  const humidity = status.humidityPercent === null ? 'humidity unknown' : `humidity ${status.humidityPercent}%`;
  const lines = [
    `${status.device.name} (${status.device.sku})`,
    `${temperature}, ${humidity}`,
    `Verdict: ${status.verdict}`,
    `Fetched: ${status.fetchedAtLondon}`,
  ];
  if (status.note) lines.push(status.note);
  return lines.join('\n');
}

async function main(): Promise<void> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Print one thermometer reading. Uses the only sensorTemperature device, or GOVEE_DEVICE_ID / GOVEE_DEVICE_NAME when there are several. Exits 0 when the verdict is ok, 1 otherwise, 2 on configuration or request failure.\n\nRequires GOVEE_API_KEY.');
    return;
  }
  const config = loadConfig(process.env);
  const history = new ReadingHistory(config.dataDir);
  try {
    const status = await new FridgeService(config, new GoveeClient(config.apiKey), history).getStatus();
    console.log(format(status));
    process.exitCode = status.verdict === 'ok' ? 0 : 1;
  } finally {
    history.close();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof ConfigError || error instanceof Error ? error.message : 'Fridge check failed.';
  console.error(message);
  process.exit(2);
});
