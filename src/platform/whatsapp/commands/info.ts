import { getWaBotStats, WA_ACTIVE_WINDOW_DAYS } from "../../../lib/db.js";
import {
  BOT_DESCRIPTION,
  BOT_NAME,
  BOT_VERSION,
  REPOSITORY_URL,
} from "../../../lib/bot-info.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

const formatCount = (value: number): string => value.toLocaleString("id-ID");

export function createInfoCommand(getCommandCount: () => number): WaCommand {
  return {
    name: "info",
    free: true,
    awardXp: false,
    run: async ({ message }) => {
      const stats = getWaBotStats();
      const lines = [
        `*${BOT_NAME} V${BOT_VERSION}*`,
        BOT_DESCRIPTION,
        `GitHub: ${REPOSITORY_URL}`,
        "",
        `Pengguna aktif (${WA_ACTIVE_WINDOW_DAYS} hari): ${formatCount(stats.activeUsers)}`,
        `Total grup digabung: ${formatCount(stats.totalGroups)}`,
        `Total command dipakai: ${formatCount(stats.totalCommandUses)}`,
        `Total command di bot: ${formatCount(getCommandCount())}`,
      ];
      await sendText(replyTo(message), lines.join("\n"));
    },
  };
}
