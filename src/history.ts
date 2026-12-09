import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface StoredReading {
  deviceId: string;
  sku: string;
  deviceName: string;
  temperatureC: number;
  temperatureF: number;
  humidityPercent: number | null;
  online: boolean | null;
  verdict: string;
  fetchedAt: string;
}

export class ReadingHistory {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    chmodSync(dataDir, 0o700);
    const file = path.join(dataDir, 'readings.sqlite');
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY,
        device_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        device_name TEXT NOT NULL,
        temperature_c REAL NOT NULL,
        temperature_f REAL NOT NULL,
        humidity REAL,
        online INTEGER,
        verdict TEXT NOT NULL,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS readings_device_time ON readings (device_id, fetched_at);
    `);
    chmodSync(file, 0o600);
  }

  insert(reading: StoredReading): void {
    this.db
      .prepare(
        `INSERT INTO readings (
          device_id, sku, device_name, temperature_c, temperature_f, humidity, online, verdict, fetched_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reading.deviceId,
        reading.sku,
        reading.deviceName,
        reading.temperatureC,
        reading.temperatureF,
        reading.humidityPercent,
        reading.online === null ? null : reading.online ? 1 : 0,
        reading.verdict,
        reading.fetchedAt,
      );
  }

  recent(deviceId: string, sinceIso: string, limit: number): StoredReading[] {
    const rows = this.db
      .prepare(
        `SELECT device_id, sku, device_name, temperature_c, temperature_f, humidity, online, verdict, fetched_at
         FROM readings
         WHERE device_id = ? AND fetched_at >= ?
         ORDER BY fetched_at DESC
         LIMIT ?`,
      )
      .all(deviceId, sinceIso, limit) as Record<string, unknown>[];
    return rows.map(rowToReading);
  }

  latest(deviceId: string): StoredReading | null {
    const row = this.db
      .prepare(
        `SELECT device_id, sku, device_name, temperature_c, temperature_f, humidity, online, verdict, fetched_at
         FROM readings
         WHERE device_id = ?
         ORDER BY fetched_at DESC
         LIMIT 1`,
      )
      .get(deviceId) as Record<string, unknown> | undefined;
    return row ? rowToReading(row) : null;
  }

  close(): void {
    this.db.close();
  }
}

function rowToReading(row: Record<string, unknown>): StoredReading {
  return {
    deviceId: String(row.device_id),
    sku: String(row.sku),
    deviceName: String(row.device_name),
    temperatureC: Number(row.temperature_c),
    temperatureF: Number(row.temperature_f),
    humidityPercent: row.humidity === null || row.humidity === undefined ? null : Number(row.humidity),
    online: row.online === null || row.online === undefined ? null : Number(row.online) === 1,
    verdict: String(row.verdict),
    fetchedAt: String(row.fetched_at),
  };
}
