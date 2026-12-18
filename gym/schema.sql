-- One table holds every record (workouts, plans, exercises, body weights, photo metadata, settings).
CREATE TABLE IF NOT EXISTS records (
  id        TEXT PRIMARY KEY,
  kind      TEXT NOT NULL,
  u         INTEGER NOT NULL,   -- last change time on the device (ms)
  del       INTEGER NOT NULL DEFAULT 0,
  d         TEXT NOT NULL,      -- JSON
  server_u  INTEGER NOT NULL    -- when the server stored it (ms), for incremental pulls
);
CREATE INDEX IF NOT EXISTS records_server_u ON records (server_u);
CREATE INDEX IF NOT EXISTS records_kind ON records (kind);
