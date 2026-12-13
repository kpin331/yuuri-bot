import { getOwnerNumbers } from "../../../lib/config.js";
import { replyTo, sendContacts, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

const OWNER_NAME = "Owner Yuuri Bot";

function ownerVcard(number: string): string {
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${OWNER_NAME}`,
    `TEL;type=CELL;type=VOICE;waid=${number}:+${number}`,
    "END:VCARD",
  ].join("\n");
}

export const ownerCommand: WaCommand = {
  name: "owner",
  free: true,
  awardXp: false,
  run: async ({ message }) => {
    const reply = replyTo(message);
    const numbers = getOwnerNumbers();
    if (numbers.length === 0) {
      await sendText(reply, "Nomor pemilik belum diatur. Isi OWNER_NUMBER di .env lalu coba lagi.");
      return;
    }
    await sendContacts(reply, OWNER_NAME, numbers.map((number) => ({ vcard: ownerVcard(number) })));
  },
};
