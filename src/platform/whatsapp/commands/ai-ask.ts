import { isCommandEnabled } from "../../../lib/db.js";
import { getCommandPrefix } from "../../../lib/config.js";
import { runWhatsAppAiReply } from "../ai-reply.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export const aiAskCommand: WaCommand = {
  name: "aiask",
  aliases: ["ask"],
  free: true,
  awardXp: false,
  run: async ({ message, args, role }) => {
    const prompt = args.trim();
    if (!prompt) {
      await sendText(replyTo(message), `Format: ${getCommandPrefix()}aiask <pertanyaan>. Contoh: ${getCommandPrefix()}aiask apa itu JavaScript?`);
      return;
    }
    if (!isCommandEnabled("ai")) {
      await sendText(replyTo(message), "Fitur AI sedang dinonaktifkan oleh admin.");
      return;
    }
    await runWhatsAppAiReply(message, role, prompt, { skipRateLimit: true, skipStickerContext: true });
  },
};
