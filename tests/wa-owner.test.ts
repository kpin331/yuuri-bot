import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { ownerCommand } from "../src/platform/whatsapp/commands/owner.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface ContactsContent {
  contacts?: {
    displayName?: string;
    contacts: Array<{ vcard?: string }>;
  };
  text?: string;
}

const originalOwnerNumber = process.env.OWNER_NUMBER;
const originalOwnerNumbers = process.env.OWNER_NUMBERS;

afterEach(() => {
  if (originalOwnerNumber === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = originalOwnerNumber;
  if (originalOwnerNumbers === undefined) delete process.env.OWNER_NUMBERS;
  else process.env.OWNER_NUMBERS = originalOwnerNumbers;
});

function makeMessage(sent: ContactsContent[]): IncomingMessage {
  return {
    sock: {
      sendMessage: async (_jid: string, content: ContactsContent) => {
        sent.push(content);
        return { key: { id: "owner" } };
      },
    },
    chatId: "111@s.whatsapp.net",
    isGroup: false,
    senderJid: "222@s.whatsapp.net",
    senderAlt: null,
    userId: "222",
    phone: "222",
    name: "Tester",
    text: ".owner",
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
}

describe("WhatsApp .owner", () => {
  it("sends every owner as a WhatsApp contact card", async () => {
    process.env.OWNER_NUMBER = "6281234567890";
    process.env.OWNER_NUMBERS = "6289876543210";
    const sent: ContactsContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    assert.equal(sent.length, 1);
    const contacts = sent[0]?.contacts?.contacts ?? [];
    assert.equal(contacts.length, 2);
    assert.match(contacts[0]?.vcard ?? "", /BEGIN:VCARD[\s\S]*FN:Owner Yuuri Bot[\s\S]*waid=6281234567890:\+6281234567890[\s\S]*END:VCARD/);
    assert.match(contacts[1]?.vcard ?? "", /waid=6289876543210/);
  });

  it("explains how to set the owner number when it is missing", async () => {
    delete process.env.OWNER_NUMBER;
    delete process.env.OWNER_NUMBERS;
    const sent: ContactsContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    assert.equal(sent[0]?.contacts, undefined);
    assert.match(sent[0]?.text ?? "", /OWNER_NUMBER/);
  });

  it("is registered as a free command without XP", () => {
    assert.equal(findCommand("owner")?.name, "owner");
    assert.equal(findCommand("owner")?.free, true);
    assert.equal(findCommand("owner")?.awardXp, false);
  });
});
