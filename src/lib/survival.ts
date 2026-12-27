import { formatWait } from "../core/time.js";
import { getWallet, isBalanceFrozen, type Wallet } from "./casino-storage.js";
import { getDb } from "./db.js";

export interface SurvivalStats {
  hunger: number;
  thirst: number;
  blood: number;
  sanity: number;
  addiction: number;
}

export const SURVIVAL_DEFAULTS: Readonly<SurvivalStats> = Object.freeze({
  hunger: 100,
  thirst: 100,
  blood: 100,
  sanity: 100,
  addiction: 0,
});

export const FOOD_COST = 3_000;
export const DRINK_COST = 2_000;
export const HUNGER_GAIN = 25;
export const THIRST_GAIN = 30;
export const BLOOD_GAIN = 10;
export const SANITY_GAIN = 15;
export const REST_COOLDOWN_MS = 30 * 60 * 1000;
const MAX_STAT = 100;

export type SurvivalRecoveryResult =
  | {
      ok: true;
      stats: SurvivalStats;
      gains: Partial<SurvivalStats>;
      cost: number;
      wallet: Wallet | null;
    }
  | { ok: false; reason: "not-ready" }
  | { ok: false; reason: "full"; stats: SurvivalStats }
  | { ok: false; reason: "frozen"; wallet: Wallet }
  | { ok: false; reason: "insufficient"; wallet: Wallet; cost: number }
  | { ok: false; reason: "cooldown"; stats: SurvivalStats; retryAfterSeconds: number };

function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_STAT, Math.round(value)));
}

function normalizeDelta(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.trunc(value);
}

function money(amount: number): string {
  return `Rp${amount.toLocaleString("id-ID")}`;
}

function readStats(userId: string): SurvivalStats {
  const db = getDb();
  if (!db) return { ...SURVIVAL_DEFAULTS };
  const row = db
    .prepare("SELECT hunger, thirst, blood, sanity, addiction FROM wa_survival WHERE user_id = ?")
    .get(userId);
  if (!row) return { ...SURVIVAL_DEFAULTS };
  const record = row as Record<string, unknown>;
  const stat = (key: keyof SurvivalStats): number =>
    clampStat(Number(record[key] ?? SURVIVAL_DEFAULTS[key]));
  return {
    hunger: stat("hunger"),
    thirst: stat("thirst"),
    blood: stat("blood"),
    sanity: stat("sanity"),
    addiction: stat("addiction"),
  };
}

export function getSurvival(userId: string): SurvivalStats {
  return readStats(userId);
}

export function applySurvivalDelta(
  userId: string,
  delta: Partial<SurvivalStats>,
  at: number = Date.now(),
): SurvivalStats | null {
  const db = getDb();
  if (!db) return null;
  const change = {
    hunger: normalizeDelta(delta.hunger),
    thirst: normalizeDelta(delta.thirst),
    blood: normalizeDelta(delta.blood),
    sanity: normalizeDelta(delta.sanity),
    addiction: normalizeDelta(delta.addiction),
  };
  db.prepare(
    `INSERT INTO wa_survival (user_id, hunger, thirst, blood, sanity, addiction, last_rest_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       hunger    = MAX(0, MIN(100, wa_survival.hunger + ?)),
       thirst    = MAX(0, MIN(100, wa_survival.thirst + ?)),
       blood     = MAX(0, MIN(100, wa_survival.blood + ?)),
       sanity    = MAX(0, MIN(100, wa_survival.sanity + ?)),
       addiction = MAX(0, MIN(100, wa_survival.addiction + ?)),
       updated_at = excluded.updated_at`,
  ).run(
    userId,
    clampStat(SURVIVAL_DEFAULTS.hunger + change.hunger),
    clampStat(SURVIVAL_DEFAULTS.thirst + change.thirst),
    clampStat(SURVIVAL_DEFAULTS.blood + change.blood),
    clampStat(SURVIVAL_DEFAULTS.sanity + change.sanity),
    clampStat(SURVIVAL_DEFAULTS.addiction + change.addiction),
    at,
    change.hunger,
    change.thirst,
    change.blood,
    change.sanity,
    change.addiction,
  );
  return readStats(userId);
}

function recoverWithWallet(
  userId: string,
  field: "hunger" | "thirst",
  gain: number,
  cost: number,
  at: number,
): SurvivalRecoveryResult {
  const db = getDb();
  if (!db) return { ok: false, reason: "not-ready" };
  db.exec("BEGIN IMMEDIATE");
  try {
    const wallet = getWallet(userId);
    if (!wallet) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "not-ready" };
    }
    const stats = readStats(userId);
    if (stats[field] >= MAX_STAT) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "full", stats };
    }
    if (isBalanceFrozen(userId)) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "frozen", wallet };
    }
    if (wallet.balance < cost) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "insufficient", wallet, cost };
    }

    db.prepare("UPDATE casino_wallets SET balance = balance - ?, updated_at = ? WHERE user_id = ? AND balance >= ?")
      .run(cost, at, userId, cost);
    const updated = applySurvivalDelta(userId, field === "hunger" ? { hunger: gain } : { thirst: gain }, at);
    const updatedWallet = getWallet(userId);
    if (!updated || !updatedWallet) throw new Error("Data kondisi tidak tersedia setelah pemulihan.");
    db.exec("COMMIT");
    return {
      ok: true,
      stats: updated,
      gains: { [field]: updated[field] - stats[field] },
      cost,
      wallet: updatedWallet,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function eat(userId: string, at: number = Date.now()): SurvivalRecoveryResult {
  return recoverWithWallet(userId, "hunger", HUNGER_GAIN, FOOD_COST, at);
}

export function drink(userId: string, at: number = Date.now()): SurvivalRecoveryResult {
  return recoverWithWallet(userId, "thirst", THIRST_GAIN, DRINK_COST, at);
}

export function rest(userId: string, at: number = Date.now()): SurvivalRecoveryResult {
  const db = getDb();
  if (!db) return { ok: false, reason: "not-ready" };
  db.exec("BEGIN IMMEDIATE");
  try {
    const stats = readStats(userId);
    if (stats.blood >= MAX_STAT && stats.sanity >= MAX_STAT) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "full", stats };
    }
    const row = db.prepare("SELECT last_rest_at FROM wa_survival WHERE user_id = ?").get(userId);
    const lastRestAt = row ? Number(row.last_rest_at) : 0;
    const remainingMs = lastRestAt + REST_COOLDOWN_MS - at;
    if (remainingMs > 0) {
      db.exec("ROLLBACK");
      return {
        ok: false,
        reason: "cooldown",
        stats,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
      };
    }

    const blood = clampStat(stats.blood + BLOOD_GAIN);
    const sanity = clampStat(stats.sanity + SANITY_GAIN);
    db.prepare(
      `INSERT INTO wa_survival (user_id, hunger, thirst, blood, sanity, addiction, last_rest_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         blood        = excluded.blood,
         sanity       = excluded.sanity,
         last_rest_at = excluded.last_rest_at,
         updated_at   = excluded.updated_at`,
    ).run(userId, stats.hunger, stats.thirst, blood, sanity, stats.addiction, at, at);
    const updated = readStats(userId);
    db.exec("COMMIT");
    return {
      ok: true,
      stats: updated,
      gains: { blood: updated.blood - stats.blood, sanity: updated.sanity - stats.sanity },
      cost: 0,
      wallet: null,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function eatMessage(userId: string, at: number = Date.now()): string {
  const result = eat(userId, at);
  if (!result.ok) {
    if (result.reason === "full") return `Rasa lapar masih penuh (${result.stats.hunger}%). Belum perlu makan.`;
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.";
    if (result.reason === "insufficient") {
      return `Saldo wallet tidak cukup. Harga makan ${money(FOOD_COST)}, saldo kamu ${money(result.wallet.balance)}.`;
    }
    return "Penyimpanan belum siap.";
  }
  const balance = result.wallet ? ` Saldo wallet: ${money(result.wallet.balance)}.` : "";
  return `Kamu makan. Rasa lapar naik ${result.gains.hunger ?? 0}% menjadi ${result.stats.hunger}%. Biaya ${money(result.cost)}.${balance}`;
}

export function drinkMessage(userId: string, at: number = Date.now()): string {
  const result = drink(userId, at);
  if (!result.ok) {
    if (result.reason === "full") return `Rasa haus masih penuh (${result.stats.thirst}%). Belum perlu minum.`;
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.";
    if (result.reason === "insufficient") {
      return `Saldo wallet tidak cukup. Harga minum ${money(DRINK_COST)}, saldo kamu ${money(result.wallet.balance)}.`;
    }
    return "Penyimpanan belum siap.";
  }
  const balance = result.wallet ? ` Saldo wallet: ${money(result.wallet.balance)}.` : "";
  return `Kamu minum. Rasa haus naik ${result.gains.thirst ?? 0}% menjadi ${result.stats.thirst}%. Biaya ${money(result.cost)}.${balance}`;
}

export function restMessage(userId: string, at: number = Date.now()): string {
  const result = rest(userId, at);
  if (!result.ok) {
    if (result.reason === "full") return "Darah dan kewarasan masih penuh. Belum perlu istirahat.";
    if (result.reason === "cooldown") {
      return `Kamu baru saja istirahat. Coba lagi dalam ${formatWait(result.retryAfterSeconds)}.`;
    }
    return "Penyimpanan belum siap.";
  }
  const blood = (result.gains.blood ?? 0) > 0
    ? `Darah naik ${result.gains.blood}% menjadi ${result.stats.blood}%`
    : `Darah tetap ${result.stats.blood}%`;
  const sanity = (result.gains.sanity ?? 0) > 0
    ? `kewarasan naik ${result.gains.sanity}% menjadi ${result.stats.sanity}%`
    : `kewarasan tetap ${result.stats.sanity}%`;
  return `Kamu istirahat. ${blood}, ${sanity}. Istirahat berikutnya tersedia 30 menit lagi.`;
}
