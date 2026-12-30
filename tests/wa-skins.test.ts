import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import sharp from "sharp";
import { changeBalance, getWallet } from "../src/lib/casino-storage.js";
import { closeDatabase, getEquippedSkinId, initDatabase, ownsWaSkin } from "../src/lib/db.js";
import { findSkin, SKINS } from "../src/lib/skins.js";
import { shopCommand, skinCommand } from "../src/platform/whatsapp/commands/skin.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentContent {
  text?: string;
  image?: Buffer;
  caption?: string;
}

const originalFetch = globalThis.fetch;

function createMessage(
  sent: SentContent[],
  userId = "628222",
  sockExtra: Record<string, unknown> = {},
): IncomingMessage {
  return {
    sock: {
      user: {
        id: "628999:2@s.whatsapp.net",
        name: "YuuriBot",
        phoneNumber: "628999:2@s.whatsapp.net",
        lid: "555:2@lid",
      },
      sendMessage: async (_jid: string, content: SentContent) => {
        sent.push(content);
        return { key: { id: `bot-${sent.length}` } };
      },
      ...sockExtra,
    },
    chatId: "628222@s.whatsapp.net",
    isGroup: false,
    senderJid: "628222@s.whatsapp.net",
    senderAlt: null,
    userId,
    phone: userId,
    name: "Tester",
    text: "",
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
}

describe("WhatsApp skin shop and commands", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    closeDatabase();
  });

  it("lists all skins with prices in .shop skin", async () => {
    const sent: SentContent[] = [];
    await shopCommand.run({ message: createMessage(sent), args: "skin", role: "member" });
    const text = sent[0]?.text ?? "";
    for (const skin of SKINS) assert.match(text, new RegExp(skin.name.replace(/ /g, "\\s"), "i"));
    assert.match(text, /TERPASANG/);
    assert.match(text, /Rp10\.000\.000/);
  });

  it("buys a paid skin with wallet balance and equips it", async () => {
    const sent: SentContent[] = [];
    const message = createMessage(sent);
    changeBalance(message.userId, 2_000_000);
    await shopCommand.run({ message, args: "skin tokyo", role: "member" });
    assert.match(sent[0]?.text ?? "", /tokyo.*dibeli/i);
    assert.equal(ownsWaSkin(message.userId, "tokyo"), true);
    assert.equal(getEquippedSkinId(message.userId), "tokyo");
    assert.equal(getWallet(message.userId)?.balance, 600_000);
  });

  it("refuses a purchase when the wallet is short", async () => {
    const sent: SentContent[] = [];
    const message = createMessage(sent);
    changeBalance(message.userId, 100_000);
    await shopCommand.run({ message, args: "skin windows xp", role: "member" });
    assert.match(sent[0]?.text ?? "", /Saldo tidak cukup/);
    assert.equal(ownsWaSkin(message.userId, "windowsxp"), false);
  });

  it("refuses to equip a paid skin that is not owned", async () => {
    const sent: SentContent[] = [];
    await skinCommand.run({ message: createMessage(sent), args: "set cobalt", role: "member" });
    assert.match(sent[0]?.text ?? "", /belum dimiliki/);
    assert.equal(getEquippedSkinId("628222"), null);
  });

  it("equips a free skin and lists owned skins", async () => {
    const sent: SentContent[] = [];
    const message = createMessage(sent);
    await skinCommand.run({ message, args: "set default dark", role: "member" });
    assert.equal(getEquippedSkinId("628222"), "default-dark");
    await skinCommand.run({ message, args: "owned", role: "member" });
    assert.match(sent.at(-1)?.text ?? "", /default dark/i);
  });

  it("downloads the bot profile photo for a skin preview", async () => {
    const sent: SentContent[] = [];
    const lookedUp: string[] = [];
    let downloads = 0;
    const message = createMessage(sent, "628222", {
      profilePictureUrl: async (jid: string) => {
        lookedUp.push(jid);
        return "https://example.test/bot.png";
      },
    });
    const photo = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#3A6B8C" },
    }).png().toBuffer();
    globalThis.fetch = (async () => {
      downloads += 1;
      return new Response(photo, { status: 200 });
    }) as typeof fetch;

    await skinCommand.run({ message, args: "look terminal", role: "member" });

    assert.deepEqual(lookedUp, ["628999:2@s.whatsapp.net"]);
    assert.equal(downloads, 1);
    assert.equal(sent.length, 1);
    assert.ok(Buffer.isBuffer(sent[0]?.image));
    assert.equal(sent[0]?.caption, "Pratinjau skin terminal");
  });

  it("falls back to the bot LID photo instead of the sender photo", async () => {
    const sent: SentContent[] = [];
    const lookedUp: string[] = [];
    const message = createMessage(sent, "628222", {
      profilePictureUrl: async (jid: string) => {
        lookedUp.push(jid);
        return jid === "555:2@lid" ? "https://example.test/bot-lid.png" : undefined;
      },
    });
    const photo = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#3A6B8C" },
    }).png().toBuffer();
    globalThis.fetch = (async () => new Response(photo, { status: 200 })) as typeof fetch;

    await skinCommand.run({ message, args: "look tokyo", role: "member" });

    assert.deepEqual(lookedUp, ["628999:2@s.whatsapp.net", "555:2@lid"]);
    assert.ok(Buffer.isBuffer(sent[0]?.image));
  });

  it("renders the bot profile regardless of the requesting user", async () => {
    const photo = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#3A6B8C" },
    }).png().toBuffer();
    globalThis.fetch = (async () => new Response(photo, { status: 200 })) as typeof fetch;
    const profilePictureUrl = async () => "https://example.test/bot.png";

    const firstSent: SentContent[] = [];
    const first = createMessage(firstSent, "628222", { profilePictureUrl });
    const secondSent: SentContent[] = [];
    const second = createMessage(secondSent, "628333", { profilePictureUrl });
    second.name = "Orang Lain";
    second.phone = "628333";
    second.senderJid = "628333@s.whatsapp.net";
    second.senderAlt = "777@lid";

    await skinCommand.run({ message: first, args: "look terminal", role: "member" });
    await skinCommand.run({ message: second, args: "look terminal", role: "member" });
    assert.deepEqual(firstSent[0]?.image, secondSent[0]?.image);

    const otherBotSent: SentContent[] = [];
    const otherBot = createMessage(otherBotSent, "628222", {
      profilePictureUrl,
      user: {
        id: "628999:2@s.whatsapp.net",
        name: "Bot Lain",
        phoneNumber: "628999:2@s.whatsapp.net",
        lid: "555:2@lid",
      },
    });
    await skinCommand.run({ message: otherBot, args: "look terminal", role: "member" });
    assert.notDeepEqual(otherBotSent[0]?.image, firstSent[0]?.image);
  });

  it("finds skins by name and alias", () => {
    assert.equal(findSkin("Windows XP")?.id, "windowsxp");
    assert.equal(findSkin("default dark")?.id, "default-dark");
    assert.equal(findSkin("tidak-ada"), undefined);
  });
});
