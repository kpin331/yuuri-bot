import { logCommandError } from "../../../lib/command-error.js";
import { getOwnerNumbers } from "../../../lib/config.js";
import { replyTo, sendContacts, sendImage } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

const OWNER_NAME = "Owner Yuuri Bot";

export const ORIGINAL_OWNER = {
  name: "K'pin",
  number: "6285297384286",
  note: "Pemilik asli Yuuri Bot",
} as const;

interface OwnerEntry {
  number: string;
  name: string;
  note?: string;
}

function ownerEntries(numbers: string[]): OwnerEntry[] {
  const entries: OwnerEntry[] = numbers
    .filter((number) => number !== ORIGINAL_OWNER.number)
    .map((number) => ({ number, name: OWNER_NAME }));
  entries.push({ number: ORIGINAL_OWNER.number, name: ORIGINAL_OWNER.name, note: ORIGINAL_OWNER.note });
  return entries;
}

function ownerVcard(entry: OwnerEntry): string {
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${entry.name}`,
    `TEL;type=CELL;type=VOICE;waid=${entry.number}:+${entry.number}`,
  ];
  if (entry.note) lines.push(`NOTE:${entry.note}`);
  lines.push("END:VCARD");
  return lines.join("\n");
}

async function sendOriginalOwnerPhoto(message: IncomingMessage): Promise<void> {
  try {
    const jid = `${ORIGINAL_OWNER.number}@s.whatsapp.net`;
    const url = await message.sock.profilePictureUrl(jid, "image");
    if (!url) return;
    const response = await fetch(url);
    if (!response.ok) return;
    await sendImage(replyTo(message), Buffer.from(await response.arrayBuffer()), ORIGINAL_OWNER.note);
  } catch (error) {
    logCommandError("whatsapp .owner", error);
  }
}

export const ownerCommand: WaCommand = {
  name: "owner",
  free: true,
  awardXp: false,
  run: async ({ message }) => {
    const entries = ownerEntries(getOwnerNumbers());
    await sendOriginalOwnerPhoto(message);
    await sendContacts(replyTo(message), OWNER_NAME, entries.map((entry) => ({ vcard: ownerVcard(entry) })));
  },
};
