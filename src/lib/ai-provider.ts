import { getDb } from "./db.js";

export type AiProvider = "gemini" | "openrouter";

const AI_PROVIDER_SETTING_KEY = "ai_provider";
const DEFAULT_AI_PROVIDER: AiProvider = "openrouter";

export function isAiProvider(value: unknown): value is AiProvider {
  return value === "gemini" || value === "openrouter";
}

function normalizeProvider(value: unknown): AiProvider | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return isAiProvider(normalized) ? normalized : null;
}

export function getAiProvider(): AiProvider {
  const db = getDb();
  if (db) {
    const row = db.prepare("SELECT value FROM bot_settings WHERE name = ?").get(AI_PROVIDER_SETTING_KEY);
    const stored = normalizeProvider(row?.value);
    if (stored) return stored;
  }
  return normalizeProvider(process.env.AI_PROVIDER) ?? DEFAULT_AI_PROVIDER;
}

export function setAiProvider(provider: AiProvider): boolean {
  const db = getDb();
  if (!db) return false;
  db.prepare(
    "INSERT INTO bot_settings(name, value) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
  ).run(AI_PROVIDER_SETTING_KEY, provider);
  return true;
}
