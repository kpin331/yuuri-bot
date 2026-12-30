import { getDb } from "./db.js";
import { applySurvivalDelta, type SurvivalStats } from "./survival.js";

export const GAMBLING_WIN_ADDICTION = 10;
export const GAMBLING_THIRD_PLAY_ADDICTION = 20;
export const GAMBLING_STREAK_LENGTH = 3;
export const GAMBLING_STREAK_GAP_MS = 15 * 60 * 1000;

export interface AddictionState {
  streak: number;
  lastSettledAt: number;
}

export interface GamblingOutcome {
  stats: SurvivalStats;
  won: boolean;
  thirdPlay: boolean;
  addictionGain: number;
  streak: number;
  lastSettledAt: number;
}

export function getAddictionState(userId: string): AddictionState {
  const db = getDb();
  if (!db) return { streak: 0, lastSettledAt: 0 };
  const row = db.prepare("SELECT streak, last_settled_at FROM wa_addiction WHERE user_id = ?").get(userId);
  if (!row) return { streak: 0, lastSettledAt: 0 };
  return {
    streak: Math.max(0, Math.trunc(Number(row.streak))),
    lastSettledAt: Math.max(0, Math.trunc(Number(row.last_settled_at))),
  };
}

export function getGamblingPlays(userId: string): number {
  const db = getDb();
  if (!db) return 0;
  const row = db.prepare("SELECT plays FROM wa_addiction WHERE user_id = ?").get(userId);
  return row ? Math.max(0, Math.trunc(Number(row.plays))) : 0;
}

export function recordGamblingOutcome(
  userId: string,
  won: boolean,
  at: number = Date.now(),
): GamblingOutcome | null {
  const db = getDb();
  if (!db) return null;
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT streak, last_settled_at, plays FROM wa_addiction WHERE user_id = ?").get(userId);
    const storedStreak = row ? Math.max(0, Math.trunc(Number(row.streak))) : 0;
    const lastSettledAt = row ? Math.max(0, Math.trunc(Number(row.last_settled_at))) : 0;
    const playsBefore = row ? Math.max(0, Math.trunc(Number(row.plays))) : 0;
    const streakBefore = row && at - lastSettledAt >= GAMBLING_STREAK_GAP_MS ? 0 : storedStreak;
    const count = streakBefore + 1;
    const thirdPlay = count >= GAMBLING_STREAK_LENGTH;
    const streak = thirdPlay ? 0 : count;
    const addictionGain = (won ? GAMBLING_WIN_ADDICTION : 0) + (thirdPlay ? GAMBLING_THIRD_PLAY_ADDICTION : 0);
    const stats = applySurvivalDelta(userId, { addiction: addictionGain }, at);
    if (!stats) throw new Error("Kondisi tidak tersedia setelah putaran judi.");
    db.prepare(
      `INSERT INTO wa_addiction (user_id, streak, last_settled_at, plays, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         streak = excluded.streak,
         last_settled_at = excluded.last_settled_at,
         plays = excluded.plays,
         updated_at = excluded.updated_at`,
    ).run(userId, streak, at, playsBefore + 1, at);
    db.exec("COMMIT");
    return { stats, won, thirdPlay, addictionGain, streak, lastSettledAt: at };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
