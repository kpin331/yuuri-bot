import { getCommandPrefix } from "../../../lib/config.js";
import { getCasinoWinChance, setCasinoWinChance } from "../../../lib/casino-settings.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

const CHANCE = /^(?:100|[1-9]?\d)$/;

export const chanceCommand: WaCommand = {
  name: "chance",
  ownerOnly: true,
  free: true,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const raw = args.trim();
    if (!raw) {
      await sendText(reply, `Chance judi saat ini: ${getCasinoWinChance()}%.`);
      return;
    }
    if (!CHANCE.test(raw)) {
      await sendText(reply, `Cara pakai: ${getCommandPrefix()}chance <0-100>`);
      return;
    }
    const percent = Number(raw);
    if (!setCasinoWinChance(percent)) {
      await sendText(reply, "Penyimpanan belum siap. Chance judi belum diubah.");
      return;
    }
    await sendText(reply, `Chance judi diubah ke ${percent}%.`);
  },
};
