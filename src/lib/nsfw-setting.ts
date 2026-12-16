import { getDb } from "./db.js";

const NSFW_SETTING_KEY = "nsfw_enabled";
const LEGACY_PIXIV_NSFW_KEY = "pixiv_nsfw";

function parseStoredBoolean(value: unknown): boolean | null {
  if (value === undefined || value === null) return null;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "y", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "n", "off"].includes(normalized)) return false;
  return null;
}

export function isNsfwEnabled(): boolean {
  const db = getDb();
  if (!db) return false;
  const row = db.prepare("SELECT value FROM bot_settings WHERE name = ?").get(NSFW_SETTING_KEY);
  const stored = parseStoredBoolean(row?.value);
  if (stored !== null) return stored;

  const legacy = db.prepare("SELECT value FROM bot_settings WHERE name = ?").get(LEGACY_PIXIV_NSFW_KEY);
  return parseStoredBoolean(legacy?.value) === true;
}

export function setNsfwEnabled(enabled: boolean): boolean {
  const db = getDb();
  if (!db) return false;
  db.prepare(
    "INSERT INTO bot_settings(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
  ).run(NSFW_SETTING_KEY, String(enabled));
  return true;
}
