import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import {
  addXp,
  getGlobalLeaderboard,
  getLeaderboard,
  getXp,
  isXpStorageReady,
} from "../src/lib/xp-storage.js";

describe("SQLite XP storage", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("stores XP separately for each platform, chat, and user", async () => {
    assert.equal(isXpStorageReady(), true);
    assert.equal(
      await addXp({
        platform: "telegram",
        chatId: "group-1",
        userId: "user-1",
        displayName: "Rani",
        amount: 12,
        at: 1,
      }),
      12,
    );
    assert.equal(
      await addXp({
        platform: "telegram",
        chatId: "group-1",
        userId: "user-1",
        displayName: null,
        amount: 8,
        at: 2,
      }),
      20,
    );
    assert.equal(await getXp("telegram", "group-1", "user-1"), 20);
    assert.equal(await getXp("telegram", "group-2", "user-1"), 0);
    assert.equal(await getXp("whatsapp", "group-1", "user-1"), 0);
  });

  it("orders and limits a chat leaderboard", async () => {
    await addXp({
      platform: "telegram",
      chatId: "group-1",
      userId: "user-1",
      displayName: "Rani",
      amount: 10,
      at: 1,
    });
    await addXp({
      platform: "telegram",
      chatId: "group-1",
      userId: "user-2",
      displayName: "Dika",
      amount: 25,
      at: 2,
    });
    await addXp({
      platform: "telegram",
      chatId: "group-2",
      userId: "user-3",
      displayName: "Ayu",
      amount: 100,
      at: 3,
    });

    assert.deepEqual(await getLeaderboard("telegram", "group-1", 1), [
      { platform: "telegram", chatId: "group-1", userId: "user-2", displayName: "Dika", xp: 25 },
    ]);
  });

  it("aggregates group XP globally, keeps the latest name, and ignores private chats", async () => {
    const rows = [
      { platform: "whatsapp", chatId: "g1@g.us", userId: "u1", displayName: "Rani Lama", amount: 10, at: 1 },
      { platform: "whatsapp", chatId: "g2@g.us", userId: "u1", displayName: "Rani Baru", amount: 15, at: 5 },
      { platform: "whatsapp", chatId: "g2@g.us", userId: "u1", displayName: null, amount: 5, at: 8 },
      { platform: "whatsapp", chatId: "g1@g.us", userId: "u2", displayName: "Dika", amount: 40, at: 3 },
      { platform: "whatsapp", chatId: "g3@g.us", userId: "u3", displayName: "Ayu", amount: 5, at: 6 },
      { platform: "whatsapp", chatId: "628000@s.whatsapp.net", userId: "u2", displayName: "Dika", amount: 900, at: 9 },
      { platform: "telegram", chatId: "g1", userId: "u4", displayName: "Lain", amount: 950, at: 10 },
    ];
    for (const row of rows) {
      await addXp({
        platform: row.platform,
        chatId: row.chatId,
        userId: row.userId,
        displayName: row.displayName,
        amount: row.amount,
        at: row.at,
      });
    }

    assert.deepEqual(await getGlobalLeaderboard("whatsapp", 10), [
      { platform: "whatsapp", userId: "u2", displayName: "Dika", xp: 40 },
      { platform: "whatsapp", userId: "u1", displayName: "Rani Baru", xp: 30 },
      { platform: "whatsapp", userId: "u3", displayName: "Ayu", xp: 5 },
    ]);
    assert.deepEqual(await getGlobalLeaderboard("whatsapp", 2), [
      { platform: "whatsapp", userId: "u2", displayName: "Dika", xp: 40 },
      { platform: "whatsapp", userId: "u1", displayName: "Rani Baru", xp: 30 },
    ]);
  });

  it("returns an empty global leaderboard when no group XP exists", async () => {
    await addXp({
      platform: "whatsapp",
      chatId: "628000@s.whatsapp.net",
      userId: "u1",
      displayName: "Rani",
      amount: 10,
      at: 1,
    });
    assert.deepEqual(await getGlobalLeaderboard("whatsapp", 10), []);
  });
});
