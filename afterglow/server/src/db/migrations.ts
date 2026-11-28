/**
 * Migrations are embedded so the server bundle needs no loose SQL files.
 * Append new entries; never edit one that has shipped.
 */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: "init",
    sql: `
CREATE TABLE households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,               -- sha256 of the cookie token
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  home_household_id TEXT,            -- where to return to after leaving the demonstration
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);

CREATE TABLE api_tokens (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                -- 'ingest' may only upload; 'api' may read and act
  token_hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  contributor TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  birth_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE recipients (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  addressee TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT '',
  address_json TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  frequency TEXT NOT NULL DEFAULT 'weekly',
  tone TEXT NOT NULL DEFAULT 'warm',
  status TEXT NOT NULL DEFAULT 'active',
  format TEXT NOT NULL DEFAULT 'auto',
  digital_email TEXT,
  signoff TEXT,
  greeting TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',
  error TEXT,
  sha256 TEXT NOT NULL,
  phash TEXT,
  original_key TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  master_key TEXT,                   -- full-resolution upright JPEG used for print (null = original is usable)
  display_key TEXT,                  -- ≤1800 px JPEG for screens
  thumb_key TEXT,                    -- ≤640 px JPEG for grids and AI
  live_video_key TEXT,
  captured_at TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  source TEXT NOT NULL,
  source_ref TEXT,
  contributor TEXT,
  sharing TEXT NOT NULL DEFAULT 'private',
  held_reason TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  duplicate_of TEXT,
  metrics_json TEXT,
  exif_json TEXT,
  deleted_at TEXT,
  UNIQUE (household_id, sha256)
);
CREATE INDEX media_by_time ON media (household_id, captured_at);
CREATE INDEX media_by_sharing ON media (household_id, sharing, captured_at);

CREATE TABLE media_analysis (
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  cache_key TEXT NOT NULL,           -- provider + model + prompt version: never pay twice for the same look
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  result_json TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (media_id, cache_key)
);

CREATE TABLE media_blocks (
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, recipient_id)
);

CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  media_id TEXT REFERENCES media(id) ON DELETE SET NULL,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'user',
  confirmed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE editions (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  week_key TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'collecting',
  week_note TEXT,
  curation_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (household_id, week_key)
);

CREATE TABLE postcards (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  edition_id TEXT NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  status TEXT NOT NULL DEFAULT 'draft',
  design_json TEXT NOT NULL,
  spec_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  estimate_json TEXT,
  message_source TEXT NOT NULL DEFAULT 'template',
  warnings_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  approved_at TEXT,
  approved_by TEXT,
  front_key TEXT,                    -- archived print render of the approved design
  back_key TEXT,
  pdf_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (edition_id, recipient_id)
);

CREATE TABLE postcard_media (
  postcard_id TEXT NOT NULL REFERENCES postcards(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,
  PRIMARY KEY (postcard_id, slot)
);
CREATE INDEX postcard_media_by_media ON postcard_media (media_id);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  postcard_id TEXT NOT NULL REFERENCES postcards(id),
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  -- one physical card per recipient per edition, however many times a job retries
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  provider_order_id TEXT,
  print_cents INTEGER NOT NULL DEFAULT 0,
  postage_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  submitted_at TEXT,
  expected_delivery TEXT,
  events_json TEXT NOT NULL DEFAULT '[]',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX orders_by_household ON orders (household_id, created_at);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  household_id TEXT REFERENCES households(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued',
  dedupe_key TEXT UNIQUE,            -- a second enqueue with the same key is a no-op
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  run_at TEXT NOT NULL,
  locked_until TEXT,
  last_error TEXT,
  events_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX jobs_ready ON jobs (status, run_at);

CREATE TABLE cost_events (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  category TEXT NOT NULL,            -- ai | print | postage
  amount_micros INTEGER NOT NULL,    -- millionths of the currency unit
  currency TEXT NOT NULL,
  simulated INTEGER NOT NULL DEFAULT 0,
  ref_type TEXT,
  ref_id TEXT,
  detail TEXT
);
CREATE INDEX cost_by_time ON cost_events (household_id, at);

CREATE TABLE notices (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX notices_dedupe ON notices (household_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
`,
  },
  {
    id: 2,
    name: "live-photo-clip-hash",
    // The moving half of a Live Photo is stored on its still. Remember its hash too, so a
    // second device (or a companion that lost its state) is told "already here".
    sql: `
ALTER TABLE media ADD COLUMN live_sha256 TEXT;
CREATE INDEX media_by_live_hash ON media (household_id, live_sha256) WHERE live_sha256 IS NOT NULL;
`,
  },
  {
    id: 3,
    name: "postcard-edited-marker",
    // Set whenever a parent changes a card (photograph, layout, words). A re-run of the
    // week leaves such a card alone unless they asked to start over.
    sql: `ALTER TABLE postcards ADD COLUMN edited_at TEXT;`,
  },
];
