// SQLite storage. The server keeps public fields and sealed boxes; it holds no key that opens a box.

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;
    create table if not exists tasks (
      id text primary key, state text not null, requester text not null,
      bounty text not null, max_attempts integer not null, attempts_used integer not null default 0,
      deadline_hours integer not null, summary text not null, commitment text not null, requester_key text not null,
      box_arbiter text not null, box_requester text not null, box_worker text,
      worker text, worker_key text, deal_id text, lock_tx text, expiry integer, release_tx text, refund_tx text,
      created_at integer not null, updated_at integer not null);
    create index if not exists tasks_state on tasks(state);
    create index if not exists tasks_requester on tasks(requester);
    create table if not exists requests (
      task_id text not null references tasks(id), worker text not null, worker_key text not null, created_at integer not null,
      primary key (task_id, worker));
    create table if not exists attempts (
      task_id text not null references tasks(id), n integer not null, worker text not null, box_exploit text not null,
      outcome text, verdict text, box_details text, release_tx text, created_at integer not null,
      primary key (task_id, n));
    create table if not exists sessions (sid text primary key, address text not null, exp integer not null);
    create table if not exists nonces (nonce text primary key, exp integer not null);
    create table if not exists events (at integer not null, task_id text, kind text not null, actor text, detail text);
    create table if not exists meta (k text primary key, v text);
  `);
  // many hunters per task (manual payouts): each approved request holds its own sealed terms
  const cols = new Set(db.prepare("pragma table_info(requests)").all().map((c) => c.name));
  if (!cols.has("box_worker")) db.exec("alter table requests add column box_worker text");
  if (!cols.has("approved_at")) db.exec("alter table requests add column approved_at integer");
  return db;
}
