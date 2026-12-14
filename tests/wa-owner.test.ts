import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { ORIGINAL_OWNER, ownerCommand } from "../src/platform/whatsapp/commands/owner.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface OwnerContent {
  contacts?: {
    displayName?: string;
    contacts: Array<{ vcard?: string }>;
  };
  image?: Buffer;
  caption?: string;
  text?: string;
}

const originalFetch = globalThis.fetch;
const originalOwnerNumber = process.env.OWNER_NUMBER;
const originalOwnerNumbers = process.env.OWNER_NUMBERS;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalOwnerNumber === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = originalOwnerNumber;
  if (originalOwnerNumbers === undefined) delete process.env.OWNER_NUMBERS;
  else process.env.OWNER_NUMBERS = originalOwnerNumbers;
});

function makeMessage(sent: OwnerContent[], photo: "ok" | "missing" = "missing"): IncomingMessage {
  return {
    sock: {
      sendMessage: async (_jid: string, content: OwnerContent) => {
        sent.push(content);
        return { key: { id: "owner" } };
      },
      profilePictureUrl: async () => (photo === "ok" ? "https://example.test/kpin.jpg" : undefined),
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

function contactsOf(content: OwnerContent | undefined): Array<{ vcard?: string }> {
  return content?.contacts?.contacts ?? [];
}

describe("WhatsApp .owner", () => {
  it("sends the configured owners and the original owner as contact cards", async () => {
    process.env.OWNER_NUMBER = "6281234567890";
    process.env.OWNER_NUMBERS = "6289876543210";
    const sent: OwnerContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    assert.equal(sent.length, 1);
    const contacts = contactsOf(sent[0]);
    assert.equal(contacts.length, 3);
    assert.match(contacts[0]?.vcard ?? "", /BEGIN:VCARD[\s\S]*FN:Owner Yuuri Bot[\s\S]*waid=6281234567890:\+6281234567890[\s\S]*END:VCARD/);
    assert.match(contacts[1]?.vcard ?? "", /waid=6289876543210/);
    assert.match(
      contacts[2]?.vcard ?? "",
      new RegExp(
        `BEGIN:VCARD[\\s\\S]*FN:${ORIGINAL_OWNER.name}[\\s\\S]*waid=${ORIGINAL_OWNER.number}:\\+${ORIGINAL_OWNER.number}[\\s\\S]*NOTE:${ORIGINAL_OWNER.note}[\\s\\S]*END:VCARD`,
      ),
    );
  });

  it("does not list the original owner twice", async () => {
    process.env.OWNER_NUMBER = ORIGINAL_OWNER.number;
    delete process.env.OWNER_NUMBERS;
    const sent: OwnerContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    const contacts = contactsOf(sent[0]);
    assert.equal(contacts.length, 1);
    assert.match(contacts[0]?.vcard ?? "", new RegExp(`FN:${ORIGINAL_OWNER.name}`));
  });

  it("sends the original owner profile photo as the header", async () => {
    process.env.OWNER_NUMBER = "6281234567890";
    const photo = Buffer.from([1, 2, 3]);
    globalThis.fetch = (async () => new Response(photo, { status: 200 })) as unknown as typeof fetch;
    const sent: OwnerContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent, "ok"), args: "", role: "member" });

    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0]?.image, photo);
    assert.equal(sent[0]?.caption, ORIGINAL_OWNER.note);
    assert.equal(contactsOf(sent[1]).length, 2);
  });

  it("still sends the contact cards when the profile photo is unavailable", async () => {
    process.env.OWNER_NUMBER = "6281234567890";
    const sent: OwnerContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(contactsOf(sent[0]).length, 2);
  });

  it("sends the original owner when no owner is configured", async () => {
    delete process.env.OWNER_NUMBER;
    delete process.env.OWNER_NUMBERS;
    const sent: OwnerContent[] = [];

    await ownerCommand.run({ message: makeMessage(sent), args: "", role: "member" });

    assert.equal(sent[0]?.text, undefined);
    const contacts = contactsOf(sent[0]);
    assert.equal(contacts.length, 1);
    assert.match(contacts[0]?.vcard ?? "", new RegExp(`FN:${ORIGINAL_OWNER.name}`));
  });

  it("is registered as a free command without XP", () => {
    assert.equal(findCommand("owner")?.name, "owner");
    assert.equal(findCommand("owner")?.free, true);
    assert.equal(findCommand("owner")?.awardXp, false);
  });
});
