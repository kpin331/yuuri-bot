import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

let db: DatabaseSync | null = null;

export function getDbPath(): string {
  const override = process.env.BOT_DB_PATH?.trim();
  return override && override.length > 0 ? override : join(process.cwd(), "data", "bot.db");
}

export function isDatabaseReady(): boolean {
  return db !== null;
}

// Raw handle for shared storage reads and writes. Callers must check
// isDatabaseReady() first; this never opens a connection itself.
export function getDb(): DatabaseSync | null {
  return db;
}

export function initDatabase(path: string = getDbPath()): void {
  if (db) return;

  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }

  const database = new DatabaseSync(path);
  database.exec("PRAGMA journal_mode = WAL;");
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(`
    CREATE TABLE IF NOT EXISTS rpg_characters (
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      state TEXT NOT NULL,
      PRIMARY KEY (platform, user_id)
    );
    CREATE TABLE IF NOT EXISTS rpg_purchases (
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      response TEXT NOT NULL,
      PRIMARY KEY (platform, user_id, message_id)
    );
    CREATE TABLE IF NOT EXISTS rpg_receipts (
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      response TEXT NOT NULL,
      PRIMARY KEY (platform, user_id, message_id)
    );
    CREATE TABLE IF NOT EXISTS bot_settings (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS command_states (
      command     TEXT PRIMARY KEY,
      enabled     INTEGER NOT NULL DEFAULT 1,
      updated_at  INTEGER NOT NULL,
      updated_by  INTEGER
    );

    CREATE TABLE IF NOT EXISTS platform_quota (
      platform     TEXT NOT NULL,
      user_id      TEXT NOT NULL,
      quota_left   INTEGER NOT NULL,
      quota_bonus_daily INTEGER NOT NULL DEFAULT 0,
      quota_bonus_permanent INTEGER NOT NULL DEFAULT 0,
      last_reset   TEXT NOT NULL,
      display_name TEXT,
      first_seen   INTEGER NOT NULL,
      last_seen    INTEGER NOT NULL,
      PRIMARY KEY (platform, user_id)
    );

    CREATE TABLE IF NOT EXISTS wa_users (
      user_id      TEXT PRIMARY KEY,
      display_name TEXT,
      first_seen   INTEGER NOT NULL,
      last_seen    INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_contact_names (
      identity     TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      priority     INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_user_aliases (
      alias_id   TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wa_user_aliases_user ON wa_user_aliases(user_id);

    CREATE TABLE IF NOT EXISTS wa_registrations (
      user_id      TEXT PRIMARY KEY,
      display_name TEXT,
      age          INTEGER NOT NULL CHECK(age >= 1 AND age <= 120),
      gender       TEXT NOT NULL,
      created_at   INTEGER NOT NULL,
      updated_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_survival (
      user_id      TEXT PRIMARY KEY,
      hunger       INTEGER NOT NULL DEFAULT 100 CHECK(hunger BETWEEN 0 AND 100),
      thirst       INTEGER NOT NULL DEFAULT 100 CHECK(thirst BETWEEN 0 AND 100),
      blood        INTEGER NOT NULL DEFAULT 100 CHECK(blood BETWEEN 0 AND 100),
      sanity       INTEGER NOT NULL DEFAULT 100 CHECK(sanity BETWEEN 0 AND 100),
      addiction    INTEGER NOT NULL DEFAULT 0 CHECK(addiction BETWEEN 0 AND 100),
      last_rest_at INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_jobs (
      user_id      TEXT PRIMARY KEY,
      job_id       TEXT NOT NULL,
      chat_id      TEXT NOT NULL,
      started_at   INTEGER NOT NULL,
      ends_at      INTEGER NOT NULL,
      salary       INTEGER NOT NULL CHECK(salary > 0),
      hunger_drain INTEGER NOT NULL DEFAULT 0 CHECK(hunger_drain >= 0),
      thirst_drain INTEGER NOT NULL DEFAULT 0 CHECK(thirst_drain >= 0),
      blood_drain  INTEGER NOT NULL DEFAULT 0 CHECK(blood_drain >= 0),
      sanity_drain INTEGER NOT NULL DEFAULT 0 CHECK(sanity_drain >= 0)
    );
    CREATE INDEX IF NOT EXISTS idx_wa_jobs_ends_at ON wa_jobs(ends_at);

    CREATE TABLE IF NOT EXISTS wa_addiction (
      user_id         TEXT PRIMARY KEY,
      streak          INTEGER NOT NULL DEFAULT 0 CHECK(streak >= 0),
      last_settled_at INTEGER NOT NULL DEFAULT 0,
      plays           INTEGER NOT NULL DEFAULT 0,
      updated_at      INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_achievements (
      user_id        TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      earned_at      INTEGER NOT NULL,
      PRIMARY KEY (user_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS wa_skins (
      user_id   TEXT NOT NULL,
      skin_id   TEXT NOT NULL,
      bought_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, skin_id)
    );

    CREATE TABLE IF NOT EXISTS wa_skin_equipped (
      user_id    TEXT PRIMARY KEY,
      skin_id    TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_groups (
      group_id   TEXT PRIMARY KEY,
      first_seen INTEGER NOT NULL,
      last_seen  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wa_activity (
      user_id   TEXT NOT NULL,
      day       TEXT NOT NULL,
      messages  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );

    CREATE TABLE IF NOT EXISTS wa_command_activity (
      user_id    TEXT NOT NULL,
      command    TEXT NOT NULL,
      uses       INTEGER NOT NULL DEFAULT 0,
      last_used  INTEGER NOT NULL,
      PRIMARY KEY (user_id, command)
    );

    CREATE TABLE IF NOT EXISTS wa_bans (
      user_id     TEXT PRIMARY KEY,
      banned_by   TEXT,
      created_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL,
      reason      TEXT
    );

    CREATE TABLE IF NOT EXISTS xp (
      platform     TEXT NOT NULL,
      chat_id      TEXT NOT NULL,
      user_id      TEXT NOT NULL,
      display_name TEXT,
      xp           INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL,
      PRIMARY KEY (platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS casino_wallets (
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL DEFAULT 100000 CHECK(balance >= 0),
      balance_frozen INTEGER NOT NULL DEFAULT 0 CHECK(balance_frozen IN (0, 1)),
      points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
      bank_balance INTEGER NOT NULL DEFAULT 0 CHECK(bank_balance >= 0),
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS casino_blackjack (
      user_id TEXT PRIMARY KEY,
      bet INTEGER NOT NULL CHECK(bet > 0),
      hand TEXT NOT NULL,
      dealer TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS casino_loans (
      loan_id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      principal INTEGER NOT NULL CHECK(principal > 0),
      remaining INTEGER NOT NULL CHECK(remaining >= 0),
      created_at INTEGER NOT NULL,
      due_at INTEGER NOT NULL,
      warned_at INTEGER,
      settled_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_casino_loans_due ON casino_loans(settled_at, due_at, warned_at);
    CREATE INDEX IF NOT EXISTS idx_casino_loans_user ON casino_loans(platform, user_id, settled_at);

    CREATE TABLE IF NOT EXISTS level_points (
      platform TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      awarded_level INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS wordle_sessions (
      platform TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      solution TEXT NOT NULL,
      guesses TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS wordle_stats (
      platform TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      games INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS wordle_xp_claims (
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY(platform, user_id, day)
    );

    CREATE TABLE IF NOT EXISTS ulartangga_sessions (
      platform TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      player_pos INTEGER NOT NULL DEFAULT 0,
      bot_pos INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS ulartangga_stats (
      platform TEXT NOT NULL,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      games INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(platform, chat_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS ulartangga_xp_claims (
      platform TEXT NOT NULL,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY(platform, user_id, day)
    );

    CREATE TABLE IF NOT EXISTS sticker_catalog (
      platform TEXT NOT NULL CHECK(platform = 'whatsapp'),
      sticker_id TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      description TEXT NOT NULL,
      sticker_data BLOB,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(platform, sticker_id),
      UNIQUE(platform, name)
    );
    CREATE TABLE IF NOT EXISTS user_investments (
      user_id      TEXT NOT NULL,
      broker       TEXT NOT NULL,
      amount       INTEGER NOT NULL CHECK(amount > 0),
      percent      INTEGER NOT NULL CHECK(percent > 0),
      started_at   INTEGER NOT NULL,
      due_at       INTEGER NOT NULL,
      PRIMARY KEY (user_id, started_at)
    );
  `);

  const walletColumns = database.prepare("PRAGMA table_info(casino_wallets)").all() as Array<{ name: string }>;
  if (!walletColumns.some((column) => column.name === "balance_frozen")) {
    database.exec("ALTER TABLE casino_wallets ADD COLUMN balance_frozen INTEGER NOT NULL DEFAULT 0 CHECK(balance_frozen IN (0, 1))");
  }
  if (!walletColumns.some((column) => column.name === "bank_balance")) {
    database.exec("ALTER TABLE casino_wallets ADD COLUMN bank_balance INTEGER NOT NULL DEFAULT 0 CHECK(bank_balance >= 0)");
  }

  const addictionColumns = database.prepare("PRAGMA table_info(wa_addiction)").all() as Array<{ name: string }>;
  if (!addictionColumns.some((column) => column.name === "plays")) {
    database.exec("ALTER TABLE wa_addiction ADD COLUMN plays INTEGER NOT NULL DEFAULT 0");
  }

  const quotaColumns = database.prepare("PRAGMA table_info(platform_quota)").all() as Array<{ name: string }>;
  if (!quotaColumns.some((column) => column.name === "quota_bonus_daily")) {
    database.exec("ALTER TABLE platform_quota ADD COLUMN quota_bonus_daily INTEGER NOT NULL DEFAULT 0");
  }
  if (!quotaColumns.some((column) => column.name === "quota_bonus_permanent")) {
    database.exec("ALTER TABLE platform_quota ADD COLUMN quota_bonus_permanent INTEGER NOT NULL DEFAULT 0");
  }

  database.exec(`
    INSERT OR IGNORE INTO wa_groups (group_id, first_seen, last_seen)
    SELECT chat_id, MIN(updated_at), MAX(updated_at)
    FROM xp
    WHERE platform = 'whatsapp' AND chat_id LIKE '%@g.us'
    GROUP BY chat_id
  `);

  db = database;
}

export function closeDatabase(): void {
  if (!db) return;
  db.close();
  db = null;
}

function dateKeyUTC(at: number = Date.now()): string {
  return new Date(at).toISOString().slice(0, 10);
}

function normalizeCommand(command: string | null | undefined): string | null {
  if (!command) return null;
  const trimmed = command.trim().replace(/^[/$]/, "");
  const withoutMention = trimmed.split("@")[0] ?? trimmed;
  const name = withoutMention.trim().toLowerCase();
  return name.length > 0 ? name : null;
}

// === Command enable/disable state ===

export function isCommandEnabled(command: string): boolean {
  if (!db) return true;
  const row = db
    .prepare("SELECT enabled FROM command_states WHERE command = ?")
    .get(command.trim().toLowerCase());
  if (!row) return true;
  return Number(row.enabled) !== 0;
}

export function setCommandState(
  command: string,
  enabled: boolean,
  updatedBy: number | null,
  at: number = Date.now(),
): void {
  if (!db) throw new Error("Penyimpanan tidak tersedia.");
  db.prepare(
    `INSERT INTO command_states (command, enabled, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(command) DO UPDATE SET
       enabled = excluded.enabled,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).run(command.trim().toLowerCase(), enabled ? 1 : 0, at, updatedBy);
}

// === Cross-platform quota (survives restarts) ===

export interface QuotaRow {
  platform: string;
  userId: string;
  quotaLeft: number;
  dailyBonus: number;
  permanentBonus: number;
  lastReset: string;
  displayName: string | null;
  firstSeen: number;
  lastSeen: number;
}

function toQuota(row: Record<string, unknown>): QuotaRow {
  return {
    platform: String(row.platform),
    userId: String(row.user_id),
    quotaLeft: Number(row.quota_left),
    dailyBonus: Number(row.quota_bonus_daily ?? 0),
    permanentBonus: Number(row.quota_bonus_permanent ?? 0),
    lastReset: String(row.last_reset),
    displayName: (row.display_name as string | null) ?? null,
    firstSeen: Number(row.first_seen),
    lastSeen: Number(row.last_seen),
  };
}

export function getQuotaRow(platform: string, userId: string): QuotaRow | null {
  if (!db) return null;
  const row = db
    .prepare("SELECT * FROM platform_quota WHERE platform = ? AND user_id = ?")
    .get(platform, userId);
  return row ? toQuota(row as Record<string, unknown>) : null;
}

// Returns every stored quota row across all platforms.
export function listQuotaRows(): QuotaRow[] {
  if (!db) return [];
  const rows = db.prepare("SELECT * FROM platform_quota").all();
  return rows.map((row) => toQuota(row as Record<string, unknown>));
}

// Inserts or updates a user's quota. first_seen is preserved on updates, while
// display_name/last_seen are refreshed whenever we see the user again.
export function setQuotaRow(input: {
  platform: string;
  userId: string;
  quotaLeft: number;
  dailyBonus?: number;
  permanentBonus?: number;
  lastReset: string;
  displayName: string | null;
  at: number;
}): void {
  if (!db) return;
  db.prepare(
    `INSERT INTO platform_quota (platform, user_id, quota_left, quota_bonus_daily, quota_bonus_permanent, last_reset, display_name, first_seen, last_seen)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(platform, user_id) DO UPDATE SET
       quota_left   = excluded.quota_left,
       quota_bonus_daily = excluded.quota_bonus_daily,
       quota_bonus_permanent = MAX(platform_quota.quota_bonus_permanent, excluded.quota_bonus_permanent),
       last_reset   = excluded.last_reset,
       display_name = COALESCE(excluded.display_name, platform_quota.display_name),
       last_seen    = excluded.last_seen`,
  ).run(
    input.platform,
    input.userId,
    input.quotaLeft,
    input.dailyBonus ?? 0,
    input.permanentBonus ?? 0,
    input.lastReset,
    input.displayName,
    input.at,
    input.at,
  );
}

// === WhatsApp statistics and bans ===
// WhatsApp users are keyed by phone-number digits (or a LID) as TEXT, so they
// need their own tables, separate from user tables.

export interface WaUserRecord {
  userId: string;
  displayName: string | null;
  firstSeen: number;
  lastSeen: number;
}

export interface WaUserStats extends WaUserRecord {
  messages: number;
  activeDays: number;
  commandCount: number;
  topCommand: string | null;
}

export interface WaBanRecord {
  userId: string;
  bannedBy: string | null;
  createdAt: number;
  expiresAt: number;
  reason: string | null;
}

export interface WaIncomingActivity {
  userId: string;
  displayName?: string | null;
  command?: string | null;
  at?: number;
}

function toWaRecord(row: Record<string, unknown>): WaUserRecord {
  return {
    userId: String(row.user_id),
    displayName: (row.display_name as string | null) ?? null,
    firstSeen: Number(row.first_seen),
    lastSeen: Number(row.last_seen),
  };
}

export function recordWaIncoming(activity: WaIncomingActivity): void {
  if (!db) return;

  const at = activity.at ?? Date.now();
  const day = dateKeyUTC(at);
  const command = normalizeCommand(activity.command);
  const displayName = activity.displayName?.trim() || null;

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO wa_users (user_id, display_name, first_seen, last_seen)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = COALESCE(excluded.display_name, wa_users.display_name),
         last_seen    = excluded.last_seen`,
    ).run(activity.userId, displayName, at, at);

    db.prepare(
      `INSERT INTO wa_activity (user_id, day, messages)
       VALUES (?, ?, 1)
       ON CONFLICT(user_id, day) DO UPDATE SET messages = messages + 1`,
    ).run(activity.userId, day);

    if (command) {
      db.prepare(
        `INSERT INTO wa_command_activity (user_id, command, uses, last_used)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(user_id, command) DO UPDATE SET
           uses = uses + 1,
           last_used = excluded.last_used`,
      ).run(activity.userId, command, at);
    }

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function normalizeWaName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function findWaUsersByName(name: string): string[] {
  if (!db) return [];
  const target = normalizeWaName(name);
  if (!target) return [];

  const matches = new Set<string>();
  const collect = (rows: unknown[]): void => {
    for (const raw of rows) {
      const row = raw as Record<string, unknown>;
      if (normalizeWaName(typeof row.display_name === "string" ? row.display_name : null) !== target) continue;
      matches.add(String(row.user_id));
    }
  };
  collect(db.prepare("SELECT user_id, display_name FROM wa_users").all());
  collect(db.prepare("SELECT user_id, display_name FROM wa_registrations").all());

  const resolved = new Set<string>();
  for (const userId of matches) resolved.add(resolveWaUserId(userId));
  return [...resolved].slice(0, 10);
}

export function hasWaUser(userId: string): boolean {
  return db?.prepare("SELECT 1 AS found FROM wa_users WHERE user_id=?").get(userId) !== undefined;
}

export function getWaDisplayName(userId: string): string | null {
  if (!db) return null;
  const user = db.prepare("SELECT display_name FROM wa_users WHERE user_id = ?").get(userId);
  if (typeof user?.display_name === "string" && user.display_name.trim()) return user.display_name.trim();
  const registration = db.prepare("SELECT display_name FROM wa_registrations WHERE user_id = ?").get(userId);
  if (typeof registration?.display_name === "string" && registration.display_name.trim()) {
    return registration.display_name.trim();
  }
  return null;
}

export function recordWaContactName(
  identities: string[],
  displayName: string | null | undefined,
  priority = 0,
  at: number = Date.now(),
): void {
  if (!db) return;
  const name = displayName?.trim();
  if (!name) return;
  const unique = new Set(identities.map((identity) => identity.trim()).filter(Boolean));
  const statement = db.prepare(
    `INSERT INTO wa_contact_names (identity, display_name, priority, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(identity) DO UPDATE SET
       display_name = CASE WHEN excluded.priority >= wa_contact_names.priority THEN excluded.display_name ELSE wa_contact_names.display_name END,
       priority = MAX(wa_contact_names.priority, excluded.priority),
       updated_at = CASE WHEN excluded.priority >= wa_contact_names.priority THEN excluded.updated_at ELSE wa_contact_names.updated_at END`,
  );
  for (const identity of unique) {
    statement.run(identity, name, priority, at);
  }
}

export function getWaContactName(identities: string[]): string | null {
  if (!db) return null;
  const statement = db.prepare(
    "SELECT display_name, priority, updated_at FROM wa_contact_names WHERE identity = ?",
  );
  let best: { name: string; priority: number; updatedAt: number } | null = null;
  for (const raw of identities) {
    const identity = raw.trim();
    if (!identity) continue;
    const row = statement.get(identity);
    if (typeof row?.display_name !== "string" || !row.display_name.trim()) continue;
    const candidate = {
      name: row.display_name.trim(),
      priority: Number(row.priority ?? 0),
      updatedAt: Number(row.updated_at ?? 0),
    };
    if (
      !best ||
      candidate.priority > best.priority ||
      (candidate.priority === best.priority && candidate.updatedAt > best.updatedAt)
    ) {
      best = candidate;
    }
  }
  return best?.name ?? null;
}

export function recordWaAlias(aliasId: string, userId: string, at: number = Date.now()): void {
  if (!db) return;
  const alias = aliasId.trim();
  const user = userId.trim();
  if (!alias || !user || alias === user) return;
  db.prepare(
    `INSERT INTO wa_user_aliases (alias_id, user_id, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(alias_id) DO UPDATE SET
       user_id = excluded.user_id,
       updated_at = excluded.updated_at`,
  ).run(alias, user, at);
}

export function recordWaAliases(
  userId: string,
  aliases: Array<string | null | undefined>,
  at: number = Date.now(),
): void {
  for (const alias of aliases) {
    if (typeof alias === "string" && alias.trim()) recordWaAlias(alias, userId, at);
  }
}

export function resolveWaUserId(userId: string): string {
  if (!db) return userId;
  let current = userId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const row = db.prepare("SELECT user_id FROM wa_user_aliases WHERE alias_id = ?").get(current);
    if (!row || typeof row.user_id !== "string" || row.user_id === current) break;
    current = row.user_id;
  }
  return current;
}

export interface WaRegistration {
  userId: string;
  displayName: string | null;
  age: number;
  gender: string;
  createdAt: number;
  updatedAt: number;
}

export interface WaRegistrationInput {
  userId: string;
  displayName?: string | null;
  age: number;
  gender: string;
  at?: number;
}

function toWaRegistration(row: Record<string, unknown>): WaRegistration {
  return {
    userId: String(row.user_id),
    displayName: typeof row.display_name === "string" ? row.display_name : null,
    age: Number(row.age),
    gender: String(row.gender),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function registrationForId(userId: string): WaRegistration | null {
  if (!db) return null;
  const row = db.prepare("SELECT * FROM wa_registrations WHERE user_id = ?").get(userId);
  return row ? toWaRegistration(row as Record<string, unknown>) : null;
}

export function getWaRegistration(userId: string): WaRegistration | null {
  const direct = registrationForId(userId);
  if (direct) return direct;
  if (!db) return null;
  const aliases = db.prepare("SELECT alias_id FROM wa_user_aliases WHERE user_id = ? ORDER BY updated_at DESC")
    .all(userId);
  for (const row of aliases) {
    const registration = registrationForId(String(row.alias_id));
    if (registration) return registration;
  }
  return null;
}

export function isWaRegistered(userId: string): boolean {
  return getWaRegistration(userId) !== null;
}

export function upsertWaRegistration(input: WaRegistrationInput): WaRegistration | null {
  if (!db) return null;
  const at = input.at ?? Date.now();
  const displayName = input.displayName?.trim() || null;
  db.prepare(
    `INSERT INTO wa_registrations (user_id, display_name, age, gender, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       display_name = excluded.display_name,
       age = excluded.age,
       gender = excluded.gender,
       updated_at = excluded.updated_at`,
  ).run(input.userId, displayName, input.age, input.gender, at, at);
  return registrationForId(input.userId);
}

export const WA_ACTIVE_WINDOW_DAYS = 30;

export interface WaBotStats {
  activeUsers: number;
  totalGroups: number;
  totalCommandUses: number;
}

export function recordWaGroup(groupId: string, at: number = Date.now()): void {
  if (!db) return;
  const group = groupId.trim();
  if (!group.endsWith("@g.us")) return;
  db.prepare(
    `INSERT INTO wa_groups (group_id, first_seen, last_seen)
     VALUES (?, ?, ?)
     ON CONFLICT(group_id) DO UPDATE SET last_seen = excluded.last_seen`,
  ).run(group, at, at);
}

export function getWaBotStats(
  now: number = Date.now(),
  activeDays: number = WA_ACTIVE_WINDOW_DAYS,
): WaBotStats {
  if (!db) return { activeUsers: 0, totalGroups: 0, totalCommandUses: 0 };
  const cutoff = now - activeDays * 24 * 60 * 60 * 1000;
  const active = db.prepare("SELECT COUNT(*) AS count FROM wa_users WHERE last_seen >= ?").get(cutoff);
  const groups = db.prepare("SELECT COUNT(*) AS count FROM wa_groups").get();
  const commands = db.prepare("SELECT COALESCE(SUM(uses), 0) AS total FROM wa_command_activity").get();
  return {
    activeUsers: Number(active?.count ?? 0),
    totalGroups: Number(groups?.count ?? 0),
    totalCommandUses: Number(commands?.total ?? 0),
  };
}

export function getWaStats(userId: string): WaUserStats | null {
  if (!db) return null;

  const userRow = db.prepare("SELECT * FROM wa_users WHERE user_id = ?").get(userId);
  if (!userRow) return null;

  const activity = db
    .prepare(
      "SELECT COALESCE(SUM(messages), 0) AS messages, COUNT(*) AS days FROM wa_activity WHERE user_id = ?",
    )
    .get(userId);
  const commands = db
    .prepare("SELECT COALESCE(SUM(uses), 0) AS uses FROM wa_command_activity WHERE user_id = ?")
    .get(userId);
  const topRow = db
    .prepare(
      "SELECT command FROM wa_command_activity WHERE user_id = ? ORDER BY uses DESC, last_used DESC LIMIT 1",
    )
    .get(userId);

  return {
    ...toWaRecord(userRow as Record<string, unknown>),
    messages: Number(activity?.messages ?? 0),
    activeDays: Number(activity?.days ?? 0),
    commandCount: Number(commands?.uses ?? 0),
    topCommand: typeof topRow?.command === "string" ? topRow.command : null,
  };
}

function toWaBan(row: Record<string, unknown>): WaBanRecord {
  return {
    userId: String(row.user_id),
    bannedBy: row.banned_by === null || row.banned_by === undefined ? null : String(row.banned_by),
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    reason: (row.reason as string | null) ?? null,
  };
}

// Returns the active ban for a WhatsApp user, or null. Expired bans are removed
// lazily so they stop blocking even after a restart.
export function getWaBan(userId: string, at: number = Date.now()): WaBanRecord | null {
  if (!db) return null;
  const row = db.prepare("SELECT * FROM wa_bans WHERE user_id = ?").get(userId);
  if (!row) return null;

  const ban = toWaBan(row as Record<string, unknown>);
  if (ban.expiresAt <= at) {
    db.prepare("DELETE FROM wa_bans WHERE user_id = ?").run(userId);
    return null;
  }
  return ban;
}

export function isWaBanned(userId: string, at: number = Date.now()): boolean {
  return getWaBan(userId, at) !== null;
}

export function addWaBan(record: Omit<WaBanRecord, "reason"> & { reason?: string | null }): void {
  if (!db) throw new Error("Penyimpanan tidak tersedia.");
  const reason = record.reason ?? null;
  db.prepare(
    `INSERT INTO wa_bans (user_id, banned_by, created_at, expires_at, reason)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       banned_by = excluded.banned_by,
       created_at = excluded.created_at,
       expires_at = excluded.expires_at,
       reason = excluded.reason`,
  ).run(record.userId, record.bannedBy, record.createdAt, record.expiresAt, reason);
}

export function removeWaBan(userId: string): boolean {
  if (!db) return false;
  const result = db.prepare("DELETE FROM wa_bans WHERE user_id = ?").run(userId);
  return Number(result.changes) > 0;
}

export interface StickerCatalogEntry {
  platform: "whatsapp";
  stickerId: string;
  name: string;
  description: string;
  stickerData: Uint8Array | null;
}

export function saveStickerCatalogEntry(entry: StickerCatalogEntry): boolean {
  if (!db) return false;
  try {
    db.prepare(
      `INSERT INTO sticker_catalog
       (platform, sticker_id, name, description, sticker_data, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, sticker_id) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         sticker_data = excluded.sticker_data,
         updated_at = excluded.updated_at`,
    ).run(
      entry.platform,
      entry.stickerId,
      entry.name.trim(),
      entry.description.trim(),
      entry.stickerData,
      Date.now(),
    );
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed: sticker_catalog.platform, sticker_catalog.name")) {
      return false;
    }
    throw error;
  }
}

export function getStickerCatalogEntry(
  platform: "whatsapp",
  stickerId: string,
): StickerCatalogEntry | null {
  if (!db) return null;
  const row = db.prepare(
    "SELECT platform, sticker_id, name, description, sticker_data FROM sticker_catalog WHERE platform = ? AND sticker_id = ?",
  ).get(platform, stickerId);
  if (!row) return null;
  const data = row.sticker_data;
  return {
    platform: row.platform as StickerCatalogEntry["platform"],
    stickerId: String(row.sticker_id),
    name: String(row.name),
    description: String(row.description),
    stickerData: data instanceof Uint8Array ? new Uint8Array(data) : null,
  };
}

export function listStickerCatalog(platform: "whatsapp"): StickerCatalogEntry[] {
  if (!db) return [];
  return db.prepare(
    "SELECT platform, sticker_id, name, description, sticker_data FROM sticker_catalog WHERE platform = ? ORDER BY name LIMIT 100",
  ).all(platform).map((row) => {
    const data = row.sticker_data;
    return {
      platform: row.platform as StickerCatalogEntry["platform"],
      stickerId: String(row.sticker_id),
      name: String(row.name),
      description: String(row.description),
      stickerData: data instanceof Uint8Array ? new Uint8Array(data) : null,
    };
  });
}

export function removeStickerCatalogEntry(name: string): number {
  if (!db) return 0;
  const result = db.prepare("DELETE FROM sticker_catalog WHERE name = ? COLLATE NOCASE").run(name.trim());
  return Number(result.changes);
}

export function listOwnedSkins(userId: string): string[] {
  if (!db) return [];
  return db
    .prepare("SELECT skin_id FROM wa_skins WHERE user_id = ? ORDER BY bought_at ASC, skin_id ASC")
    .all(userId)
    .map((row) => String(row.skin_id));
}

export function ownsWaSkin(userId: string, skinId: string): boolean {
  if (!db) return false;
  return db.prepare("SELECT 1 FROM wa_skins WHERE user_id = ? AND skin_id = ?").get(userId, skinId) !== undefined;
}

export function grantWaSkin(userId: string, skinId: string, at: number = Date.now()): boolean {
  if (!db) return false;
  const result = db
    .prepare("INSERT OR IGNORE INTO wa_skins (user_id, skin_id, bought_at) VALUES (?, ?, ?)")
    .run(userId, skinId, Math.trunc(at));
  return Number(result.changes) > 0;
}

export function getEquippedSkinId(userId: string): string | null {
  if (!db) return null;
  const row = db.prepare("SELECT skin_id FROM wa_skin_equipped WHERE user_id = ?").get(userId);
  return row ? String(row.skin_id) : null;
}

export function setEquippedSkinId(userId: string, skinId: string, at: number = Date.now()): void {
  if (!db) throw new Error("Penyimpanan belum siap.");
  db.prepare(
    `INSERT INTO wa_skin_equipped (user_id, skin_id, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET skin_id = excluded.skin_id, updated_at = excluded.updated_at`,
  ).run(userId, skinId, Math.trunc(at));
}

// Tables wiped by the RED ZONE reset commands. bot_settings and command_states
// stay so the bot keeps its configuration and command toggles.
const USER_DATA_TABLES = [
  "rpg_characters",
  "rpg_purchases",
  "rpg_receipts",
  "platform_quota",
  "wa_users",
  "wa_contact_names",
  "wa_user_aliases",
  "wa_registrations",
  "wa_survival",
  "wa_jobs",
  "wa_addiction",
  "wa_achievements",
  "wa_groups",
  "wa_activity",
  "wa_command_activity",
  "wa_bans",
  "xp",
  "casino_wallets",
  "casino_blackjack",
  "casino_loans",
  "level_points",
  "wordle_sessions",
  "wordle_stats",
  "wordle_xp_claims",
  "ulartangga_sessions",
  "ulartangga_stats",
  "ulartangga_xp_claims",
  "user_investments",
  "wa_skins",
  "wa_skin_equipped",
  "sticker_catalog",
] as const;

const USER_ID_TABLES = [
  "rpg_characters",
  "rpg_purchases",
  "rpg_receipts",
  "platform_quota",
  "wa_users",
  "wa_user_aliases",
  "wa_registrations",
  "wa_survival",
  "wa_jobs",
  "wa_addiction",
  "wa_achievements",
  "wa_activity",
  "wa_command_activity",
  "wa_bans",
  "xp",
  "casino_wallets",
  "casino_blackjack",
  "casino_loans",
  "level_points",
  "wordle_sessions",
  "wordle_stats",
  "wordle_xp_claims",
  "ulartangga_sessions",
  "ulartangga_stats",
  "ulartangga_xp_claims",
  "user_investments",
  "wa_skins",
  "wa_skin_equipped",
] as const;

export function resetAllData(): void {
  if (!db) throw new Error("Penyimpanan belum siap.");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const table of USER_DATA_TABLES) db.exec(`DELETE FROM ${table}`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function resetAllMoney(): void {
  if (!db) throw new Error("Penyimpanan belum siap.");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE casino_wallets SET balance = 0, points = 0, bank_balance = 0, balance_frozen = 0, updated_at = ?")
      .run(Date.now());
    db.exec("DELETE FROM casino_blackjack");
    db.exec("DELETE FROM casino_loans");
    db.exec("DELETE FROM user_investments");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function forgetWaUser(userId: string): void {
  if (!db) throw new Error("Penyimpanan belum siap.");
  const database = db;
  const identities = new Set<string>([resolveWaUserId(userId)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const identity of [...identities]) {
      const parent = database
        .prepare("SELECT user_id FROM wa_user_aliases WHERE alias_id = ?")
        .get(identity);
      const parentId = typeof parent?.user_id === "string" ? parent.user_id : null;
      if (parentId && !identities.has(parentId)) {
        identities.add(parentId);
        changed = true;
      }
      const children = database
        .prepare("SELECT alias_id FROM wa_user_aliases WHERE user_id = ?")
        .all(identity);
      for (const child of children) {
        const aliasId = String(child.alias_id);
        if (!identities.has(aliasId)) {
          identities.add(aliasId);
          changed = true;
        }
      }
    }
  }
  const ids = [...identities];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const table of USER_ID_TABLES) {
      const statement = db.prepare(`DELETE FROM ${table} WHERE user_id = ?`);
      for (const id of ids) statement.run(id);
    }
    const deleteContact = db.prepare("DELETE FROM wa_contact_names WHERE identity = ?");
    const deleteAlias = db.prepare("DELETE FROM wa_user_aliases WHERE alias_id = ?");
    for (const id of ids) {
      deleteContact.run(id);
      deleteAlias.run(id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
