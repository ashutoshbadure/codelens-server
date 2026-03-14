import Database from "better-sqlite3";
import path from "path";

const DB_PATH = path.join(__dirname, "../../data/codelens.db");

// Ensure data directory exists
import fs from "fs";
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// Enable WAL mode for better performance
db.pragma("journal_mode = WAL");

// Create tables
db.exec(`
  CREATE TABLE IF NOT EXISTS reviews (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    owner         TEXT    NOT NULL,
    repo          TEXT    NOT NULL,
    pr_number     INTEGER NOT NULL,
    pr_title      TEXT    NOT NULL,
    score         INTEGER NOT NULL,
    summary       TEXT    NOT NULL,
    comments      TEXT    NOT NULL,
    triggered_by  TEXT    NOT NULL DEFAULT 'manual',
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS webhooks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    owner      TEXT NOT NULL,
    repo       TEXT NOT NULL,
    hook_id    INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_reviews_repo
    ON reviews(owner, repo, pr_number);
`);

export default db;
