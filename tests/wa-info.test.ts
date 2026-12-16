import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { formatCommandHelp } from "../src/lib/command-help.js";
import {
  closeDatabase,
  getDb,
  getWaBotStats,
  initDatabase,
  recordWaGroup,
  recordWaIncoming,
} from "../src/lib/db.js";
import { allCommands, findCommand } from "../src/platform/whatsapp/commands/index.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("whatsapp .info statistics", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("counts active users, groups, and total command uses", () => {
    const now = Date.UTC(2026, 11, 16);
    recordWaIncoming({ userId: "active-1", command: "calc", at: now - 1000 });
    recordWaIncoming({ userId: "active-1", command: "play", at: now });
    recordWaIncoming({ userId: "active-1", command: "play", at: now });
    recordWaIncoming({ userId: "old-1", command: "play", at: now - 31 * DAY_MS });

    recordWaGroup("111@g.us", now - 5000);
    recordWaGroup("111@g.us", now);
    recordWaGroup("222@g.us", now);
    recordWaGroup("6281@s.whatsapp.net", now);

    assert.deepEqual(getWaBotStats(now), {
      activeUsers: 1,
      totalGroups: 2,
      totalCommandUses: 4,
    });

    const row = getDb()
      ?.prepare("SELECT first_seen, last_seen FROM wa_groups WHERE group_id = '111@g.us'")
      .get();
    assert.equal(Number(row?.first_seen), now - 5000);
    assert.equal(Number(row?.last_seen), now);
  });

  it("returns zeros when the database is not ready", () => {
    closeDatabase();
    assert.deepEqual(getWaBotStats(), { activeUsers: 0, totalGroups: 0, totalCommandUses: 0 });
    assert.doesNotThrow(() => recordWaGroup("111@g.us"));
  });

  it("backfills groups from existing xp rows when reopening the database", () => {
    const dir = mkdtempSync(join(tmpdir(), "yuuri-info-"));
    const path = join(dir, "bot.db");
    try {
      closeDatabase();
      initDatabase(path);
      const db = getDb();
      db?.prepare(
        "INSERT INTO xp(platform, chat_id, user_id, display_name, xp, updated_at) VALUES(?, ?, ?, ?, ?, ?)",
      ).run("whatsapp", "777@g.us", "u1", "Alice", 10, 1000);
      db?.prepare(
        "INSERT INTO xp(platform, chat_id, user_id, display_name, xp, updated_at) VALUES(?, ?, ?, ?, ?, ?)",
      ).run("whatsapp", "6281@s.whatsapp.net", "u1", "Alice", 10, 2000);
      closeDatabase();

      initDatabase(path);
      assert.equal(getWaBotStats().totalGroups, 1);
      const row = getDb()
        ?.prepare("SELECT first_seen, last_seen FROM wa_groups WHERE group_id = '777@g.us'")
        .get();
      assert.equal(Number(row?.first_seen), 1000);
      assert.equal(Number(row?.last_seen), 1000);
    } finally {
      closeDatabase();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("registers .info as a free command without XP and renders stats", async () => {
    const command = findCommand("info");
    assert.equal(command?.name, "info");
    assert.equal(command?.free, true);
    assert.equal(command?.awardXp, false);

    const now = Date.now();
    recordWaIncoming({ userId: "u1", command: "calc", at: now });
    recordWaIncoming({ userId: "u1", command: "calc", at: now });
    recordWaIncoming({ userId: "old", command: "play", at: now - 31 * DAY_MS });
    recordWaGroup("111@g.us", now);
    recordWaGroup("222@g.us", now);

    const sent: Array<{ text?: string }> = [];
    const message = {
      sock: {
        sendMessage: async (_jid: string, content: { text?: string }) => {
          sent.push(content);
          return { key: { id: "reply" } };
        },
      },
      chatId: "u1@s.whatsapp.net",
      isGroup: false,
      senderJid: "u1@s.whatsapp.net",
      senderAlt: null,
      userId: "u1",
      phone: "u1",
      name: "Tester",
      text: ".info",
      message: { key: { id: "incoming" } },
      quoted: null,
    } as unknown as IncomingMessage;

    await command!.run({ message, args: "", role: "member" });
    assert.equal(
      sent[0]?.text,
      [
        "*Yuuri Bot V1.2.0*",
        "Yuuri WhatsApp bot",
        "GitHub: https://github.com/kpin331/yuuri-bot",
        "",
        "Pengguna aktif (30 hari): 1",
        "Total grup digabung: 2",
        "Total command dipakai: 3",
        `Total command di bot: ${allCommands().length.toLocaleString("id-ID")}`,
      ].join("\n"),
    );
    assert.match(formatCommandHelp("info", "whatsapp"), /Command: info/);
  });

  it("records group chats when the router handles group messages", async () => {
    const previous = {
      everyone: process.env.EVERYONE,
      owner: process.env.OWNER_NUMBER,
      registerOnly: process.env.REGISTER_ONLY,
    };
    process.env.EVERYONE = "true";
    delete process.env.OWNER_NUMBER;
    delete process.env.REGISTER_ONLY;
    try {
      const sent: Array<{ text?: string }> = [];
      const sock = {
        user: { id: "bot@s.whatsapp.net" },
        profilePictureUrl: async () => undefined,
        groupMetadata: async () => ({ participants: [] }),
        sendMessage: async (_jid: string, content: { text?: string }) => {
          sent.push(content);
          return { key: { id: `sent-${sent.length}` } };
        },
      };
      const message = {
        sock,
        chatId: "999@g.us",
        isGroup: true,
        senderJid: "628111@s.whatsapp.net",
        senderAlt: null,
        userId: "628111",
        phone: "628111",
        name: "Tester",
        text: ".info",
        message: { key: { id: "info-group-1" } },
        quoted: null,
      } as unknown as IncomingMessage;

      await handleIncoming(message);
      assert.equal(getWaBotStats().totalGroups, 1);
      assert.match(sent[0]?.text ?? "", /Total grup digabung: 1/);
    } finally {
      for (const [key, value] of Object.entries({
        EVERYONE: previous.everyone,
        OWNER_NUMBER: previous.owner,
        REGISTER_ONLY: previous.registerOnly,
      })) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
