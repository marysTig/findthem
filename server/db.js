import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const DB_PATH = process.env.DATABASE_PATH || join(import.meta.dir, '..', 'data', 'leadatlas.db')
mkdirSync(dirname(DB_PATH), { recursive: true })

export const db = new Database(DB_PATH, { create: true })
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  email             TEXT NOT NULL UNIQUE,
  password_hash     TEXT NOT NULL,
  full_name         TEXT NOT NULL,
  company           TEXT,
  country           TEXT,
  plan              TEXT NOT NULL DEFAULT 'starter',
  plan_status       TEXT NOT NULL DEFAULT 'trial',
  trial_ends_at     TEXT,
  credits_remaining INTEGER NOT NULL DEFAULT 100,
  reset_token_hash  TEXT,
  reset_expires_at  TEXT,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan               TEXT NOT NULL,
  status             TEXT NOT NULL,
  provider           TEXT,
  provider_ref       TEXT,
  current_period_end TEXT,
  created_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta      INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  search_id  INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS searches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  country       TEXT,
  region        TEXT,
  cities        TEXT,
  categories    TEXT,
  keyword       TEXT,
  filters       TEXT,
  provider      TEXT NOT NULL,
  mode          TEXT NOT NULL,
  results_count INTEGER NOT NULL DEFAULT 0,
  credits_spent INTEGER NOT NULL DEFAULT 0,
  notes         TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS businesses (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  source              TEXT NOT NULL,
  source_id           TEXT NOT NULL,
  name                TEXT NOT NULL,
  category_key        TEXT,
  category_label      TEXT,
  country             TEXT,
  region              TEXT,
  city                TEXT,
  address             TEXT,
  phone               TEXT,
  email               TEXT,
  website             TEXT,
  latitude            REAL,
  longitude           REAL,
  source_url          TEXT,
  quality_score       INTEGER NOT NULL DEFAULT 0,
  score_breakdown     TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  verification_note   TEXT,
  last_verified_at    TEXT,
  first_seen_at       TEXT NOT NULL,
  raw_json            TEXT,
  UNIQUE(source, source_id)
);

CREATE TABLE IF NOT EXISTS search_businesses (
  search_id   INTEGER NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  score       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (search_id, business_id)
);

CREATE TABLE IF NOT EXISTS saved_leads (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'new',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE(user_id, business_id)
);

CREATE TABLE IF NOT EXISTS lead_lists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lead_list_items (
  list_id      INTEGER NOT NULL REFERENCES lead_lists(id) ON DELETE CASCADE,
  saved_lead_id INTEGER NOT NULL REFERENCES saved_leads(id) ON DELETE CASCADE,
  PRIMARY KEY (list_id, saved_lead_id)
);

CREATE TABLE IF NOT EXISTS lead_notes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  saved_lead_id INTEGER NOT NULL REFERENCES saved_leads(id) ON DELETE CASCADE,
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  format      TEXT NOT NULL,
  scope       TEXT NOT NULL,
  scope_label TEXT,
  leads_count INTEGER NOT NULL,
  filename    TEXT NOT NULL,
  provider    TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id                        TEXT PRIMARY KEY,
  label                     TEXT NOT NULL,
  license                   TEXT,
  allows_commercial_export  INTEGER NOT NULL DEFAULT 0,
  enabled                   INTEGER NOT NULL DEFAULT 1,
  notes                     TEXT
);

CREATE TABLE IF NOT EXISTS geo_cache (
  key        TEXT PRIMARY KEY,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_businesses_city ON businesses(city);
CREATE INDEX IF NOT EXISTS idx_businesses_cat ON businesses(category_key);
CREATE INDEX IF NOT EXISTS idx_saved_user ON saved_leads(user_id);
CREATE INDEX IF NOT EXISTS idx_searches_user ON searches(user_id);
`)

db.exec(`
DELETE FROM providers WHERE id IN ('photon', 'overpass');

INSERT INTO providers (id, label, license, allows_commercial_export, enabled, notes) VALUES
  ('demo', 'FindThem demo dataset', 'FindThem-generated sample records', 1, 1,
   'Clearly labelled sample records used when no live provider answers. No phone, email, website or address is fabricated, and every exported row is marked DEMO SAMPLE.'),
  ('google_places', 'Google Places API', 'Google Maps Platform Terms of Service', 1, 1,
   'Official Google Places API (Text Search New). Used when GOOGLE_PLACES_API_KEY is set. Phone and website come from Google when the business publishes them.'),
  ('google_maps', 'Google Maps (browser)', 'Google Maps page content', 0, 1,
   'Fallback engine: a headless browser opens Google Maps and reads the visible results. Used when no Google Places API key is set. Scraping is not covered by the Google Maps Platform terms.')
ON CONFLICT(id) DO UPDATE SET
  label = excluded.label, license = excluded.license,
  allows_commercial_export = excluded.allows_commercial_export, notes = excluded.notes;
`)

export const now = () => new Date().toISOString()

export function all(sql, params = []) {
  return db.prepare(sql).all(...params)
}
export function get(sql, params = []) {
  return db.prepare(sql).get(...params) ?? null
}
export function run(sql, params = []) {
  return db.prepare(sql).run(...params)
}

export function publicUser(u) {
  if (!u) return null
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    company: u.company,
    country: u.country,
    plan: u.plan,
    planStatus: u.plan_status,
    trialEndsAt: u.trial_ends_at,
    creditsRemaining: u.credits_remaining,
    createdAt: u.created_at,
  }
}
