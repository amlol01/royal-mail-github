import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL DEFAULT 'fan',            -- 'fan' or 'admin'
      username TEXT UNIQUE COLLATE NOCASE,          -- null for Discord/X-only accounts
      password_hash TEXT,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      bio TEXT NOT NULL DEFAULT '',

      fansly_username TEXT,
      fansly_tier TEXT,                             -- set by the admin after checking Fansly
      fansly_tier_set_at INTEGER,

      discord_id TEXT UNIQUE,
      discord_username TEXT,
      discord_in_server INTEGER,                    -- 1 / 0 / null (unknown)
      discord_roles TEXT,                           -- JSON array of role ids
      discord_checked_at INTEGER,

      x_id TEXT UNIQUE,
      x_username TEXT,
      x_follows INTEGER,                            -- 1 / 0 / null (unknown)
      x_checked_at INTEGER,

      points INTEGER NOT NULL DEFAULT 0,
      tasks_done INTEGER NOT NULL DEFAULT 0,
      melt_min INTEGER NOT NULL DEFAULT 0,
      streak INTEGER NOT NULL DEFAULT 0,
      last_day TEXT,
      fx_started_at INTEGER,
      fx_mode TEXT,
      last_task_at INTEGER,

      consent_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      last_seen INTEGER
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      verifier TEXT NOT NULL,
      mode TEXT NOT NULL,                           -- 'signup' | 'login' | 'link'
      user_id INTEGER,
      created INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS devotion_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      text TEXT NOT NULL,
      points INTEGER NOT NULL
    );

    -- Budgets and tributes are PRIVATE to each fan: no admin endpoint reads them.
    CREATE TABLE IF NOT EXISTS budgets (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      monthly REAL,
      pending_amount REAL,
      pending_at INTEGER,
      pause_until INTEGER
    );

    CREATE TABLE IF NOT EXISTS tributes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      month TEXT NOT NULL,
      amount REAL NOT NULL,
      note TEXT NOT NULL
    );

    -- Points claimed for liking / reposting one of the Princess's X posts
    CREATE TABLE IF NOT EXISTS x_claims (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tweet_id TEXT NOT NULL,
      action TEXT NOT NULL,                         -- 'like' | 'repost'
      ts INTEGER NOT NULL,
      PRIMARY KEY (user_id, tweet_id, action)
    );

    -- Gifts received through the Throne webhook (the Princess's own Throne sales data)
    CREATE TABLE IF NOT EXISTS throne_gifts (
      event_id TEXT PRIMARY KEY,                    -- Throne's unique delivery id (dedup)
      event_type TEXT NOT NULL,                     -- gift_purchased | contribution_purchased | gift_crowdfunded
      gifter TEXT,                                  -- Throne username, or 'Anonymous'
      message TEXT,
      item_name TEXT,
      item_thumb TEXT,
      amount_minor INTEGER,                         -- price/amount in cents
      currency TEXT,
      is_surprise INTEGER,
      received_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gifts_time ON throne_gifts(received_at);

    -- Decrees that need the Princess's approval (e.g. writing): the fan sends text, she accepts or rejects
    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_text TEXT NOT NULL,                      -- copied at send time (the task list can change)
      points INTEGER NOT NULL,                      -- points offered by the task at send time
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',       -- pending | accepted | rejected
      note TEXT,                                    -- the Princess's reply
      awarded INTEGER,
      created_at INTEGER NOT NULL,
      reviewed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_sub_status ON submissions(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_sub_user ON submissions(user_id, created_at);

    -- Penalty decrees the fan ACCEPTED: done before the deadline = points, not done = penalty (points only, never money)
    CREATE TABLE IF NOT EXISTS pledges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'decree',          -- decree | punishment (a punishment has no penalty of its own)
      task_text TEXT NOT NULL,
      points INTEGER NOT NULL,                      -- points if done
      verify INTEGER NOT NULL DEFAULT 0,            -- 1 = must be written & sent to the Princess
      pen_name TEXT, pen_points INTEGER NOT NULL DEFAULT 0, pen_text TEXT,
      deadline INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',        -- active | done | failed | cancelled
      created_at INTEGER NOT NULL,
      closed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_pledge_user ON pledges(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_pledge_deadline ON pledges(status, deadline);

    CREATE INDEX IF NOT EXISTS idx_log_user ON devotion_log(user_id, ts);
    CREATE INDEX IF NOT EXISTS idx_trib_user ON tributes(user_id, ts);
  `);

  // Upgrades for databases created by older versions
  const cols = new Set(db.prepare("PRAGMA table_info(users)").all().map(c => c.name));
  if (!cols.has("tier_award_month")) db.exec("ALTER TABLE users ADD COLUMN tier_award_month TEXT");
  if (!cols.has("last_visit_day")) db.exec("ALTER TABLE users ADD COLUMN last_visit_day TEXT");
  if (!cols.has("coin_day")) db.exec("ALTER TABLE users ADD COLUMN coin_day TEXT");
  if (!cols.has("coin_used")) db.exec("ALTER TABLE users ADD COLUMN coin_used INTEGER NOT NULL DEFAULT 0");
  if (!cols.has("throne_username")) db.exec("ALTER TABLE users ADD COLUMN throne_username TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_throne_user ON users(throne_username COLLATE NOCASE)");
  // usernames the fan types in their profile (without logging in through X / Discord)
  if (!cols.has("x_name")) db.exec("ALTER TABLE users ADD COLUMN x_name TEXT");
  if (!cols.has("discord_name")) db.exec("ALTER TABLE users ADD COLUMN discord_name TEXT");
  if (!cols.has("penalty_opt")) db.exec("ALTER TABLE users ADD COLUMN penalty_opt INTEGER NOT NULL DEFAULT 0");   // fan allows penalty decrees
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_x_name ON users(x_name COLLATE NOCASE)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_discord_name ON users(discord_name COLLATE NOCASE)");
  if (!cols.has("coin_spent_total")) {
    db.exec("ALTER TABLE users ADD COLUMN coin_spent_total INTEGER NOT NULL DEFAULT 0");
    db.exec("UPDATE users SET coin_spent_total=MAX(coin_used, (SELECT COUNT(*) FROM devotion_log WHERE user_id=users.id AND text LIKE 'Coin drop · %'))");
  }
  if (!cols.has("tribute_rewards_migrated")) {
    db.exec("ALTER TABLE users ADD COLUMN tribute_rewards_migrated INTEGER NOT NULL DEFAULT 1");
    db.exec("UPDATE users SET tribute_rewards_migrated=0");
  }
  return db;
}
