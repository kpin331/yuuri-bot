import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  isNsfwEnabled,
  setNsfwEnabled,
} from "../src/lib/nsfw-setting.js";
import { isPixivNsfwEnabled, setPixivNsfw } from "../src/lib/pixiv-settings.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { pixivCommand } from "../src/platform/whatsapp/commands/pixiv.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
  registerOnly: process.env.REGISTER_ONLY,
  pixivToken: process.env.PIXIV_REFRESH_TOKEN,
};

function makeMessage(text: string, phone: string) {
  const sent: Array<{ text?: string; mentions?: string[] }> = [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    profilePictureUrl: async () => undefined,
    groupMetadata: async () => ({ participants: [] }),
    sendMessage: async (_jid: string, content: { text?: string; mentions?: string[] }) => {
      sent.push(content);
      return { key: { id: `sent-${sent.length}` } };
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
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  process.env.EVERYONE = "true";
  process.env.OWNER_NUMBER = "628111";
  delete process.env.ADMIN_NUMBERS;
  delete process.env.REGISTER_ONLY;
  delete process.env.PIXIV_REFRESH_TOKEN;
});

afterEach(() => {
  closeDatabase();
  for (const [key, value] of Object.entries({
    EVERYONE: previous.everyone,
    OWNER_NUMBER: previous.owner,
    ADMIN_NUMBERS: previous.admins,
    REGISTER_ONLY: previous.registerOnly,
    PIXIV_REFRESH_TOKEN: previous.pixivToken,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("global NSFW setting", () => {
  it("defaults to off and stores nsfw_enabled in bot_settings", () => {
    assert.equal(isNsfwEnabled(), false);
    assert.equal(setNsfwEnabled(true), true);
    assert.equal(isNsfwEnabled(), true);
    const row = getDb()?.prepare("SELECT value FROM bot_settings WHERE name = 'nsfw_enabled'").get();
    assert.equal(row?.value, "true");

    assert.equal(setNsfwEnabled(false), true);
    assert.equal(isNsfwEnabled(), false);
  });

  it("falls back to the legacy pixiv_nsfw key and lets the new key win", () => {
    getDb()?.prepare("INSERT INTO bot_settings(name, value) VALUES('pixiv_nsfw', 'true')").run();
    assert.equal(isNsfwEnabled(), true);

    setNsfwEnabled(false);
    assert.equal(isNsfwEnabled(), false);
  });

  it("keeps the old pixiv-settings exports wired to the global setting", () => {
    assert.equal(isPixivNsfwEnabled(), false);
    assert.equal(setPixivNsfw(true), true);
    assert.equal(isPixivNsfwEnabled(), true);
    assert.equal(isNsfwEnabled(), true);
  });

  it("registers $nsfw as an owner-only command and toggles the setting", async () => {
    assert.equal(findCommand("nsfw")?.ownerOnly, true);

    const owner = makeMessage("$nsfw on", "628111");
    await handleIncoming(owner.message);
    assert.match(owner.sent[0]?.text ?? "", /Mode NSFW global aktif/);
    assert.equal(isNsfwEnabled(), true);

    const member = makeMessage("$nsfw off", "628999");
    await handleIncoming(member.message);
    assert.match(member.sent[0]?.text ?? "", /hanya dapat digunakan pemilik bot/);
    assert.equal(isNsfwEnabled(), true);

    const invalid = makeMessage("$nsfw maybe", "628111");
    await handleIncoming(invalid.message);
    assert.match(invalid.sent[0]?.text ?? "", /Cara pakai: \$nsfw on\|off\|true\|false/);
    assert.equal(isNsfwEnabled(), true);
  });

  it("no longer toggles NSFW from .pixiv", async () => {
    const { message, sent } = makeMessage(".pixiv nsfw true", "628111");
    await pixivCommand.run({ message, args: "nsfw true", role: "owner" });
    assert.match(sent[0]?.text ?? "", /Pixiv belum dikonfigurasi/);
    assert.equal(isNsfwEnabled(), false);
  });
});
