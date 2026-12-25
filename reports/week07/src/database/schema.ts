import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";

export type Db = Database.Database;

// Amounts are stored as decimal text. JavaScript numbers lose precision above 2^53, and
// keeping them as text means they go straight into BigInt. Times are ms since epoch.
const SCHEMA_V1 = `
CREATE TABLE api_requests (
  id               TEXT PRIMARY KEY,
  api_id           TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('CREATED','PAYMENT_REQUIRED','PAYMENT_PENDING','PAID',
                     'EXECUTING','COMPLETED','EXPIRED','PAYMENT_FAILED','EXECUTION_FAILED')),
  owner_hash       TEXT NOT NULL,
  idempotency_key  TEXT,
  payload          TEXT NOT NULL,
  payload_hash     TEXT NOT NULL,
  amount_shannons  TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX api_requests_idempotency ON api_requests (owner_hash, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX api_requests_created ON api_requests (created_at DESC);
CREATE INDEX api_requests_status ON api_requests (status);

CREATE TABLE invoices (
  payment_hash     TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL UNIQUE REFERENCES api_requests (id),
  invoice          TEXT NOT NULL UNIQUE,
  amount_shannons  TEXT NOT NULL,
  description      TEXT NOT NULL,
  node_status      TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL
) STRICT;

CREATE TABLE payments (
  payment_hash              TEXT PRIMARY KEY REFERENCES invoices (payment_hash),
  request_id                TEXT NOT NULL UNIQUE REFERENCES api_requests (id),
  source                    TEXT NOT NULL CHECK (source IN ('demo-payer','external')),
  status                    TEXT NOT NULL CHECK (status IN ('PENDING','SETTLED','FAILED')),
  sends                     INTEGER NOT NULL DEFAULT 0,
  submitted_at              INTEGER,
  settled_at                INTEGER,
  duration_ms               INTEGER,
  fee_shannons              TEXT,
  route                     TEXT,
  route_basis               TEXT,
  verified_amount_shannons  TEXT,
  verified_at               INTEGER,
  failure_code              TEXT,
  failure_reason            TEXT
) STRICT;

CREATE TABLE api_executions (
  request_id   TEXT PRIMARY KEY REFERENCES api_requests (id),
  status       TEXT NOT NULL CHECK (status IN ('RUNNING','SUCCEEDED','FAILED')),
  attempts     INTEGER NOT NULL,
  result       TEXT,
  error        TEXT,
  started_at   INTEGER NOT NULL,
  finished_at  INTEGER
) STRICT;

CREATE TABLE request_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id   TEXT NOT NULL REFERENCES api_requests (id),
  type         TEXT NOT NULL,
  from_status  TEXT,
  to_status    TEXT,
  detail       TEXT,
  created_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX request_events_request ON request_events (request_id, id);
`;

export function openDatabase(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version === 0) {
      db.exec(SCHEMA_V1);
      db.pragma("user_version = 1");
    } else if (version !== 1) {
      throw new Error(`Database ${path} has schema version ${version}, this build only knows version 1`);
    }
  }).immediate();
  return db;
}
