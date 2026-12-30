import { getDb } from "./db.js";

export interface AchievementRecord {
  achievementId: string;
  earnedAt: number;
}

export interface AchievementDef {
  id: string;
  label: string;
}

export const ACHIEVEMENTS = {
  sundays: { id: "sunda-pro-max", label: "SUNDA PRO MAX🤑🤑🤑" },
  borong: { id: "borong-truss", label: "borong truss" },
  dot: { id: "titik", label: "???" },
  sultan: { id: "sultan", label: "si paling sultan" },
} as const satisfies Record<string, AchievementDef>;

function normalizeId(achievementId: string): string {
  return achievementId.trim();
}

export function listAchievements(userId: string): AchievementRecord[] {
  const db = getDb();
  if (!db) return [];
  const rows = db
    .prepare("SELECT achievement_id, earned_at FROM wa_achievements WHERE user_id = ? ORDER BY earned_at ASC, achievement_id ASC")
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    achievementId: String(row.achievement_id),
    earnedAt: Math.max(0, Math.trunc(Number(row.earned_at))),
  }));
}

export function hasAchievement(userId: string, achievementId: string): boolean {
  const id = normalizeId(achievementId);
  if (!id) return false;
  const db = getDb();
  if (!db) return false;
  return db
    .prepare("SELECT 1 FROM wa_achievements WHERE user_id = ? AND achievement_id = ?")
    .get(userId, id) !== undefined;
}

// Returns true only when the achievement is new for this user, so callers can
// send one notification per achievement.
export function awardAchievement(userId: string, achievementId: string, at: number = Date.now()): boolean {
  const id = normalizeId(achievementId);
  if (!id) return false;
  const db = getDb();
  if (!db) return false;
  const result = db
    .prepare("INSERT OR IGNORE INTO wa_achievements (user_id, achievement_id, earned_at) VALUES (?, ?, ?)")
    .run(userId, id, Math.trunc(at));
  return Number(result.changes) > 0;
}
