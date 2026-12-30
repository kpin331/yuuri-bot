import { getCommandPrefix } from "../../../lib/config.js";
import { logCommandError } from "../../../lib/command-error.js";
import { equippedSkinFor } from "../../../lib/skins.js";
import { drinkMessage, eatMessage, getSurvival, restMessage, type SurvivalStats } from "../../../lib/survival.js";
import { escapeWhatsApp } from "../../../lib/text.js";
import { renderMeCard } from "../me-card.js";
import { replyTo, sendImage, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

function statsText(message: IncomingMessage, stats: SurvivalStats): string {
  const prefix = getCommandPrefix();
  return [
    "*Kondisi*",
    `Nama: ${escapeWhatsApp(message.name ?? "tidak diketahui")}`,
    `Rasa lapar: ${stats.hunger}%`,
    `Rasa haus: ${stats.thirst}%`,
    `Darah: ${stats.blood}%`,
    `Kewarasan: ${stats.sanity}%`,
    `Kecanduan judi: ${stats.addiction}%`,
    "",
    `Pulihkan lewat ${prefix}makan, ${prefix}minum, atau ${prefix}istirahat.`,
  ].join("\n");
}

export const meCommand: WaCommand = {
  name: "me",
  free: true,
  run: async ({ message }) => {
    const stats = getSurvival(message.userId);
    const detail = statsText(message, stats);
    const displayName = message.name?.trim() || "Tanpa nama";
    const target = replyTo(message);
    try {
      const card = await renderMeCard({ name: message.name, stats, skin: equippedSkinFor(message.userId) });
      await sendImage(target, card, `❤️ ${displayName}`, "kondisi.jpg");
      return;
    } catch (error) {
      logCommandError("whatsapp kartu kondisi me", error);
    }
    await sendText(target, detail);
  },
};

export const survivalCommands: WaCommand[] = [
  meCommand,
  {
    name: "makan",
    free: true,
    run: async ({ message }) => {
      await sendText(replyTo(message), eatMessage(message.userId));
    },
  },
  {
    name: "minum",
    free: true,
    run: async ({ message }) => {
      await sendText(replyTo(message), drinkMessage(message.userId));
    },
  },
  {
    name: "istirahat",
    free: true,
    run: async ({ message }) => {
      await sendText(replyTo(message), restMessage(message.userId));
    },
  },
];
