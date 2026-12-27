import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { resetRateLimits } from "../src/core/access.js";
import { addXp } from "../src/lib/xp-storage.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentContent {
  text?: string;
}

function createMessage(text: string, chatId = "group-a@g.us", isGroup = true) {
  const sent: SentContent[] = [];
  const sock = {
    user: { id: "628000@s.whatsapp.net" },
    groupMetadata: async () => ({
      id: chatId,
      subject: "Grup Uji",
      participants: [{ id: "628999@s.whatsapp.net", phoneNumber: "628999", admin: "admin" }],
    }),
    sendMessage: async (_jid: string, content: SentContent) => {
      sent.push(content);
      return {};
    },
  };
  const message = {
    sock,
    chatId,
    isGroup,
    senderJid: "628999@s.whatsapp.net",
    senderAlt: null,
    userId: "628999",
    phone: "628999",
    name: "Tester",
    text,
    message: { key: { id: `msg-${text}` }, messageTimestamp: Math.floor(Date.now() / 1000) },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

const previousEveryone = process.env.EVERYONE;
const previousOwner = process.env.OWNER_NUMBER;

describe("WhatsApp leaderboard command", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
    resetRateLimits();
    process.env.EVERYONE = "true";
    delete process.env.OWNER_NUMBER;
  });

  afterEach(() => {
    closeDatabase();
    if (previousEveryone === undefined) delete process.env.EVERYONE;
    else process.env.EVERYONE = previousEveryone;
    if (previousOwner === undefined) delete process.env.OWNER_NUMBER;
    else process.env.OWNER_NUMBER = previousOwner;
  });

  async function seedRows() {
    await addXp({ platform: "whatsapp", chatId: "group-a@g.us", userId: "u1", displayName: "Rani", amount: 10, at: 1 });
    await addXp({ platform: "whatsapp", chatId: "group-b@g.us", userId: "u1", displayName: "Rani Baru", amount: 15, at: 5 });
    await addXp({ platform: "whatsapp", chatId: "group-b@g.us", userId: "u2", displayName: "Dika", amount: 40, at: 3 });
    await addXp({ platform: "whatsapp", chatId: "628777@s.whatsapp.net", userId: "u2", displayName: "Dika", amount: 500, at: 6 });
  }

  it("sums group XP across groups with global level and ignores private chats", async () => {
    await seedRows();
    const { message, sent } = createMessage(".leaderboard GLOBAL");
    await handleIncoming(message);

    const output = sent[0]?.text ?? "";
    assert.match(output, /^🌍 Peringkat XP Global/);
    assert.match(output, /🥇 Dika - Tingkat [0-9]+ \(40 XP\)/);
    assert.match(output, /🥈 Rani Baru - Tingkat [0-9]+ \(25 XP\)/);
    assert.equal(output.includes("u1"), false);
    assert.equal(output.includes("500 XP"), false);
  });

  it("keeps the default leaderboard scoped to the current group", async () => {
    await seedRows();
    const { message, sent } = createMessage(".leaderboard");
    await handleIncoming(message);

    const output = sent[0]?.text ?? "";
    assert.match(output, /^🏆 Peringkat XP/);
    assert.match(output, /🥇 Rani - Tingkat [0-9]+ \(10 XP\)/);
    assert.equal(output.includes("Dika"), false);
  });

  it("explains the available forms for an unknown argument", async () => {
    const { message, sent } = createMessage(".leaderboard semua");
    await handleIncoming(message);
    assert.equal(sent[0]?.text, "Format: .leaderboard atau .leaderboard global.");
  });

  it("handles an empty global leaderboard", async () => {
    const { message, sent } = createMessage(".leaderboard global");
    await handleIncoming(message);
    assert.match(sent[0]?.text ?? "", /^Belum ada XP di grup mana pun\./);
  });
});
