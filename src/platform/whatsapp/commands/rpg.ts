import { getCommandPrefix } from "../../../lib/config.js";
import { logCommandError } from "../../../lib/command-error.js";
import { ROLE_ICONS, snapshotRpg } from "../../../lib/rpg.js";
import { getRpgCharacter, handleRpg } from "../../../lib/rpg-storage.js";
import { replyTo, sendImage, sendText } from "../reply.js";
import { renderRpgCard } from "../rpg-card.js";
import type { WaCommand } from "../types.js";

export const rpgCommand: WaCommand = {
  name: "rpg",
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const id = message.message.key.id;
    if (!id) return;
    const prefix = getCommandPrefix();
    const target = replyTo(message);
    const text = handleRpg("whatsapp", message.userId, args, prefix, `${message.chatId}:${id}`);
    if (args.trim() === "") {
      try {
        const character = getRpgCharacter("whatsapp", message.userId);
        if (character && !character.adventure) {
          const card = await renderRpgCard({ name: message.name, prefix, snapshot: snapshotRpg(character) });
          const displayName = message.name?.trim() || "Tanpa nama";
          await sendImage(target, card, `${ROLE_ICONS[character.role]} ${displayName}`, "rpg.jpg");
          return;
        }
      } catch (error) {
        logCommandError("whatsapp kartu rpg", error);
      }
    }
    await sendText(target, text);
  },
};
