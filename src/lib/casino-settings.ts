import { getDb } from "./db.js";

export const DEFAULT_CASINO_WIN_CHANCE = 50;

export function getCasinoWinChance(): number {
  const row = getDb()?.prepare("SELECT value FROM bot_settings WHERE name = ?").get("casino_win_chance");
  if (!row) return DEFAULT_CASINO_WIN_CHANCE;
  const parsed = Number(row.value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : DEFAULT_CASINO_WIN_CHANCE;
}

export function setCasinoWinChance(percent: number): boolean {
  const db = getDb();
  if (!db || !Number.isFinite(percent) || percent < 0 || percent > 100) return false;
  db.prepare("INSERT INTO bot_settings(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value")
    .run("casino_win_chance", String(percent));
  return true;
}
