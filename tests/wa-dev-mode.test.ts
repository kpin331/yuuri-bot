import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { configureRuntime, runtimeOptions } from "../src/lib/runtime.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const originalRuntime = runtimeOptions();
const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
};

function createMessage(text: string, phone: string) {
  const sent: Array<{ text?: string; caption?: string }> = [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    profilePictureUrl: async () => undefined,
    sendMessage: async (_jid: string, content: { text?: string; caption?: string }) => {
      sent.push(content);
      return {};
    },
  };
  const message = {
    sock,
    chatId: `${phone}@s.whatsapp.net`,
    isGroup: false,
    senderJid: `${phone}@s.whatsapp.net`,
    senderAlt: null,
    userId: phone,
    phone,
    name: "Tester",
    text,
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

beforeEach(() => {
  process.env.EVERYONE = "true";
  process.env.OWNER_NUMBER = "628111";
  delete process.env.ADMIN_NUMBERS;
  configureRuntime({ ...originalRuntime, dev: false });
});

afterEach(() => {
  configureRuntime(originalRuntime);
  if (previous.everyone === undefined) delete process.env.EVERYONE;
  else process.env.EVERYONE = previous.everyone;
  if (previous.owner === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = previous.owner;
  if (previous.admins === undefined) delete process.env.ADMIN_NUMBERS;
  else process.env.ADMIN_NUMBERS = previous.admins;
});

describe("WhatsApp dev mode", () => {
  it("only answers the owner when the dev flag is on", async () => {
    configureRuntime({ ...originalRuntime, dev: true });
    process.env.ADMIN_NUMBERS = "628222";

    const member = createMessage(".menu", "628999");
    await handleIncoming(member.message);
    assert.equal(member.sent.length, 0);

    const admin = createMessage(".menu", "628222");
    await handleIncoming(admin.message);
    assert.equal(admin.sent.length, 0);

    const owner = createMessage(".menu", "628111");
    await handleIncoming(owner.message);
    assert.equal(owner.sent.length, 1);
    assert.match(owner.sent[0]?.text ?? "", /Daftar perintah/);
  });

  it("keeps answering members when the dev flag is off", async () => {
    const member = createMessage(".menu", "628999");
    await handleIncoming(member.message);
    assert.equal(member.sent.length, 1);
    assert.match(member.sent[0]?.text ?? "", /Daftar perintah/);
  });
});
