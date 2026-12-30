import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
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

function createMessage(sent: SentContent[], userId = "628222"): IncomingMessage {
  return {
    sock: {
      sendMessage: async (_jid: string, content: SentContent) => {
        sent.push(content);
        return { key: { id: `bot-${sent.length}` } };
      },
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

  afterEach(() => closeDatabase());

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

  it("finds skins by name and alias", () => {
    assert.equal(findSkin("Windows XP")?.id, "windowsxp");
    assert.equal(findSkin("default dark")?.id, "default-dark");
    assert.equal(findSkin("tidak-ada"), undefined);
  });
});
