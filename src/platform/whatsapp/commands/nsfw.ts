import { setNsfwEnabled } from "../../../lib/nsfw-setting.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export const nsfwCommand: WaCommand = {
  name: "nsfw",
  ownerOnly: true,
  free: true,
  awardXp: false,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    const value = args.trim().toLowerCase();
    const enabled = value === "on" || value === "true" ? true : value === "off" || value === "false" ? false : null;
    if (enabled === null) {
      await sendText(reply, "Cara pakai: $nsfw on|off|true|false");
      return;
    }
    if (!setNsfwEnabled(enabled)) {
      await sendText(reply, "Penyimpanan belum siap. Pengaturan NSFW belum diubah.");
      return;
    }
    await sendText(reply, `Mode NSFW global ${enabled ? "aktif" : "nonaktif (hanya rating aman)"}.`);
  },
};
