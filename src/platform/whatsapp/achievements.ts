import { ACHIEVEMENTS, awardAchievement, type AchievementDef } from "../../lib/achievements.js";
import { mentionFor } from "./mentions.js";
import { replyTo, sendText } from "./reply.js";
import type { IncomingMessage } from "./types.js";

export function achievementText(token: string, label: string): string {
  return `🏆 prestasi baru untuk @${token}: ${label}`;
}

// Grants the achievement and mentions the user once. Later calls for the same
// achievement stay silent.
export async function notifyAchievement(
  message: IncomingMessage,
  achievementId: string,
  label: string,
  at: number = Date.now(),
): Promise<boolean> {
  if (!awardAchievement(message.userId, achievementId, at)) return false;
  const mention = mentionFor(message);
  await sendText(replyTo(message), achievementText(mention.token, label), { mentions: [mention.jid] });
  return true;
}

export async function notifyAchievementDef(
  message: IncomingMessage,
  def: AchievementDef,
  at: number = Date.now(),
): Promise<boolean> {
  return notifyAchievement(message, def.id, def.label, at);
}

export async function notifyAchievementKey(
  message: IncomingMessage,
  key: keyof typeof ACHIEVEMENTS,
  at: number = Date.now(),
): Promise<boolean> {
  return notifyAchievementDef(message, ACHIEVEMENTS[key], at);
}
