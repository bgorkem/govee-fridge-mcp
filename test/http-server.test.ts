import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/config.js';
import type { GoveeApi } from '../src/govee.js';
import { ReadingHistory } from '../src/history.js';
import { LOOPBACK_HOST, startHttpServer } from '../src/http.js';
import { FridgeService } from '../src/service.js';

function post(port: number, headers: Record<string, string>, body = '{}'): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: LOOPBACK_HOST,
        port,
        path: '/mcp',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

describe('loopback HTTP server', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('binds to loopback and refuses a cross-site write', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'govee-http-'));
    dirs.push(dataDir);
    const config: AppConfig = {
      apiKey: 'test-api-key-value',
      temperatureUnit: 'fahrenheit',
      fridgeMinC: 0,
      fridgeMaxC: 5,
      pollIntervalMs: 600_000,
      dataDir,
      httpPort: 0,
    };
    const api: GoveeApi = {
      async listDevices() {
        return [];
      },
      async getState() {
        return { online: true, temperatureRaw: null, humidity: null };
      },
    };
    const history = new ReadingHistory(dataDir);
    const server = startHttpServer(new FridgeService(config, api, history), 0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('expected a TCP address');
    expect(address.address).toBe(LOOPBACK_HOST);

    const refused = await post(address.port, { host: '127.0.0.1', 'sec-fetch-site': 'cross-site' });
    expect(refused.status).toBe(403);
    expect(refused.text).not.toContain(config.apiKey);

    const rebound = await post(address.port, { host: 'evil.example' });
    expect(rebound.status).toBe(403);

    server.close();
    history.close();
  });
});