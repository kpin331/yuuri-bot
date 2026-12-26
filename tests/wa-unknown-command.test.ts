import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function createMessage(text: string, phone = "628123", isGroup = true) {
  const sent: Array<{ text?: string }> = [];
  const sock = {
    user: { id: "628000@s.whatsapp.net" },
    groupMetadata: async () => ({
      id: "123@g.us",
      subject: "Grup Uji",
      participants: [{ id: "628123@s.whatsapp.net", phoneNumber: "628123", admin: "admin" }],
    }),
    sendMessage: async (_jid: string, content: { text?: string }) => {
      sent.push(content);
      return {};
    },
  };
  const message = {
    sock,
    chatId: isGroup ? "123@g.us" : `${phone}@s.whatsapp.net`,
    isGroup,
    senderJid: `${phone}@s.whatsapp.net`,
    senderAlt: null,
    userId: phone,
    phone,
    name: "Tester",
    text,
    message: { key: { id: `msg-${text}` }, messageTimestamp: Math.floor(Date.now() / 1000) },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
};

beforeEach(() => {
  process.env.EVERYONE = "true";
  process.env.OWNER_NUMBER = "628111";
  delete process.env.ADMIN_NUMBERS;
});

afterEach(() => {
  for (const [key, value] of Object.entries({
    EVERYONE: previous.everyone,
    OWNER_NUMBER: previous.owner,
    ADMIN_NUMBERS: previous.admins,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("unknown WhatsApp commands", () => {
  it("does not reply to unknown normal or owner commands", async () => {
    const normal = createMessage(".tidakada");
    await handleIncoming(normal.message);
    assert.equal(normal.sent.length, 0);

    const owner = createMessage("$tidakada", "628111", false);
    await handleIncoming(owner.message);
    assert.equal(owner.sent.length, 0);
  });

  it("does not reply to unknown toggle targets", async () => {
    for (const text of ["!tidakada on", "!tidakada", "!tidakada on|off"]) {
      const admin = createMessage(text);
      await handleIncoming(admin.message);
      assert.equal(admin.sent.length, 0, `${text} must stay silent for an admin`);

      const member = createMessage(text, "628999");
      await handleIncoming(member.message);
      assert.equal(member.sent.length, 0, `${text} must stay silent for a member`);
    }
  });

  it("still answers usage mistakes for known toggle commands", async () => {
    const invalidState = createMessage("!ping maybe");
    await handleIncoming(invalidState.message);
    assert.match(invalidState.sent[0]?.text ?? "", /Status harus 'on' atau 'off'/);

    const missingState = createMessage("!menu");
    await handleIncoming(missingState.message);
    assert.match(missingState.sent[0]?.text ?? "", /Cara pakai: !<perintah> on\|off/);
  });
});
