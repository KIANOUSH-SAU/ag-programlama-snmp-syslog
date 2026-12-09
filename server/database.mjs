import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDatabase(filename) {
  if (filename !== ':memory:') {
    mkdirSync(dirname(filename), { recursive: true });
  }

  const database = new DatabaseSync(filename);
  try {
    database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      BEGIN;

      CREATE TABLE IF NOT EXISTS devices (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        snmp_port INTEGER NOT NULL CHECK (snmp_port BETWEEN 1 AND 65535),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (host, snmp_port)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS snmp_samples (
        id INTEGER PRIMARY KEY,
        device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        sampled_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        status TEXT NOT NULL CHECK (status IN ('ok', 'timeout', 'error')),
        sys_name TEXT,
        sys_uptime_ticks INTEGER CHECK (sys_uptime_ticks BETWEEN 0 AND 4294967295),
        error_message TEXT
      ) STRICT;

      CREATE INDEX IF NOT EXISTS snmp_samples_device_time
        ON snmp_samples (device_id, sampled_at);

      CREATE TABLE IF NOT EXISTS syslog_events (
        id INTEGER PRIMARY KEY,
        source_address TEXT NOT NULL,
        received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        severity INTEGER CHECK (severity BETWEEN 0 AND 7),
        raw_message TEXT NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS syslog_events_received_at
        ON syslog_events (received_at);

      COMMIT;
    `);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
