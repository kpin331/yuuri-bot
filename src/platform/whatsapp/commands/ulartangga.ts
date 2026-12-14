import { getCommandPrefix } from "../../../lib/config.js";
import { isDatabaseReady } from "../../../lib/db.js";
import { formatUlartanggaMove, ULARTANGGA_FINISH } from "../../../lib/ulartangga.js";
import {
  awardUlartanggaWin,
  getUlartanggaSession,
  playUlartanggaTurn,
  startUlartanggaSession,
  surrenderUlartanggaSession,
  type UlartanggaSession,
  type UlartanggaStats,
} from "../../../lib/ulartangga-storage.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

function statsSummary(stats: UlartanggaStats): string {
  const rate = stats.games === 0 ? 0 : Math.round((stats.wins / stats.games) * 100);
  return `Statistik: ${stats.games} permainan, ${stats.wins} menang (${rate}%).`;
}

function positions(session: UlartanggaSession): string {
  return `Kamu ${session.playerPos}/${ULARTANGGA_FINISH}, bot ${session.botPos}/${ULARTANGGA_FINISH}.`;
}

function helpText(prefix: string): string {
  return [
    "Ular Tangga (Alpha): lawan bot di papan 1 sampai 100.",
    `- ${prefix}ular: mulai atau lihat posisi`,
    `- ${prefix}ular lempar: lempar dadu, lalu bot ikut melempar`,
    `- ${prefix}ular nyerah: akhiri permainan`,
    "Dadu harus pas 100. Tangga menaikkan pion, ular menurunkannya. Menang memberi 20 XP sekali sehari.",
  ].join("\n");
}

export const ulartanggaCommand: WaCommand = {
  name: "ulartangga",
  aliases: ["ular"],
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const prefix = getCommandPrefix();
    const action = args.trim().toLowerCase();

    if (action === "bantuan" || action === "help") {
      await sendText(reply, helpText(prefix));
      return;
    }

    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan Ular Tangga sedang tidak tersedia.");
      return;
    }

    const { chatId, userId } = message;

    if (action === "nyerah" || action === "surrender") {
      const result = surrenderUlartanggaSession("whatsapp", chatId, userId);
      if (!result) {
        await sendText(reply, `Belum ada permainan. Mulai dengan ${prefix}ular.`);
        return;
      }
      await sendText(reply, [
        "Kamu menyerah.",
        positions(result.session),
        statsSummary(result.stats),
      ].join("\n"));
      return;
    }

    if (!action || action === "mulai" || action === "start") {
      const active = getUlartanggaSession("whatsapp", chatId, userId);
      if (active) {
        await sendText(reply, [
          "Ular Tangga (Alpha) sedang berjalan.",
          positions(active),
          `Ketik ${prefix}ular lempar.`,
        ].join("\n"));
        return;
      }

      startUlartanggaSession("whatsapp", chatId, userId);
      await sendText(reply, [
        "Ular Tangga (Alpha) dimulai. Pion mulai dari 0, kamu jalan duluan.",
        `Ketik ${prefix}ular lempar. Bot ikut melempar setelahmu.`,
        "Menang memberi 20 XP sekali sehari.",
      ].join("\n"));
      return;
    }

    if (action === "lempar" || action === "roll") {
      const result = playUlartanggaTurn("whatsapp", chatId, userId);
      if (!result) {
        await sendText(reply, `Belum ada permainan. Mulai dengan ${prefix}ular.`);
        return;
      }

      const lines = [formatUlartanggaMove("kamu", result.player)];
      if (result.bot) lines.push(formatUlartanggaMove("bot", result.bot));
      lines.push(positions(result.session));

      if (!result.finished) {
        lines.push(`Ketik ${prefix}ular lempar.`);
      } else if (result.won) {
        const awarded = await awardUlartanggaWin({
          platform: "whatsapp",
          chatId,
          userId,
          displayName: message.name,
        });
        lines.push("Kamu menang!", awarded ? "Hadiah: 20 XP." : "Hadiah XP hari ini sudah kamu dapat.");
        if (result.stats) lines.push(statsSummary(result.stats));
      } else {
        lines.push("Bot menang. Mulai ronde baru kapan saja.");
        if (result.stats) lines.push(statsSummary(result.stats));
      }

      await sendText(reply, lines.join("\n"));
      return;
    }

    await sendText(reply, `Pilihan tidak dikenal. Ketik ${prefix}ular bantuan.`);
  },
};
