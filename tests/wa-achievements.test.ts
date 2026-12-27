import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  awardAchievement,
  listAchievements,
} from "../src/lib/achievements.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import {
  achievementText,
  notifyAchievement,
} from "../src/platform/whatsapp/achievements.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentContent {
  text?: string;
  mentions?: string[];
}

function createMessage(senderJid = "628222@s.whatsapp.net", userId = "628222") {
  const sent: Array<{ jid: string; content: SentContent }> = [];
  const sock = {
    sendMessage: async (jid: string, content: SentContent) => {
      sent.push({ jid, content });
      return { key: { id: `bot-${sent.length}` } };
    },
  };
  const message = {
    sock,
    chatId: "group@g.us",
    isGroup: true,
    senderJid,
    senderAlt: null,
    userId,
    phone: userId.startsWith("lid:") ? null : userId,
    name: "Tester",
    text: "",
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

describe("WhatsApp achievement notification", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("formats the notification with the mention token", () => {
    assert.equal(achievementText("628222", "Juara Kasino"), "🏆 prestasi baru untuk @628222: Juara Kasino");
  });

  it("notifies the user once with a mention when the achievement is earned", async () => {
    const { message, sent } = createMessage();
    assert.equal(await notifyAchievement(message, "first-win", "Kemenangan pertama", 4_000), true);

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.jid, "group@g.us");
    assert.equal(sent[0]?.content.text, "🏆 prestasi baru untuk @628222: Kemenangan pertama");
    assert.deepEqual(sent[0]?.content.mentions, ["628222@s.whatsapp.net"]);
    assert.deepEqual(listAchievements("628222"), [{ achievementId: "first-win", earnedAt: 4_000 }]);

    assert.equal(await notifyAchievement(message, "first-win", "Kemenangan pertama", 5_000), false);
    assert.equal(sent.length, 1);
  });

  it("mentions LID senders with their LID jid", async () => {
    const { message, sent } = createMessage("123456789012345@lid", "lid:123456789012345");
    assert.equal(await notifyAchievement(message, "night-owl", "Rajin begadang"), true);
    assert.equal(sent[0]?.content.text, "🏆 prestasi baru untuk @123456789012345: Rajin begadang");
    assert.deepEqual(sent[0]?.content.mentions, ["123456789012345@lid"]);
  });

  it("stays silent when the achievement is already stored", async () => {
    const { message, sent } = createMessage();
    assert.equal(awardAchievement("628222", "first-win", 1_000), true);
    assert.equal(await notifyAchievement(message, "first-win", "Kemenangan pertama", 2_000), false);
    assert.equal(sent.length, 0);
  });

  it("sends nothing when storage is not ready", async () => {
    const { message, sent } = createMessage();
    closeDatabase();
    assert.equal(await notifyAchievement(message, "first-win", "Kemenangan pertama"), false);
    assert.equal(sent.length, 0);
  });
});
