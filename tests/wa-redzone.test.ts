import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { changeBalance, getWallet } from "../src/lib/casino-storage.js";
import {
  addWaBan,
  closeDatabase,
  getDb,
  getEquippedSkinId,
  getWaStats,
  grantWaSkin,
  initDatabase,
  ownsWaSkin,
  recordWaIncoming,
} from "../src/lib/db.js";
import {
  forgetUserCommand,
  resetAllCommand,
  resetMoneyCommand,
} from "../src/platform/whatsapp/commands/redzone.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function createMessage(text = ""): { message: IncomingMessage; sent: string[] } {
  const sent: string[] = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        sent.push(content.text ?? "");
        return { key: { id: `bot-${sent.length}` } };
      },
    },
    chatId: "628222@s.whatsapp.net",
    isGroup: false,
    senderJid: "628222@s.whatsapp.net",
    senderAlt: null,
    userId: "628222",
    phone: "628222",
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

describe("RED ZONE owner commands", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("requires the confirm word", async () => {
    const { message, sent } = createMessage();
    await resetAllCommand.run({ message, args: "", role: "owner" });
    assert.match(sent[0] ?? "", /confirm/);
    changeBalance("628222", 500_000);
    await resetMoneyCommand.run({ message, args: "", role: "owner" });
    assert.equal(getWallet("628222")?.balance, 600_000);
  });

  it(".resetmoney zeroes every wallet", async () => {
    const { message, sent } = createMessage();
    changeBalance("628222", 500_000);
    changeBalance("628333", 250_000);
    await resetMoneyCommand.run({ message, args: "confirm", role: "owner" });
    assert.equal(getWallet("628222")?.balance, 0);
    assert.equal(getWallet("628333")?.balance, 0);
    assert.match(sent[0] ?? "", /dihapus/);
  });

  it(".resetall clears user data but keeps bot settings and command toggles", async () => {
    const { message } = createMessage();
    recordWaIncoming({ userId: "628222", displayName: "Tester", command: "menu" });
    grantWaSkin("628222", "tokyo");
    addWaBan({ userId: "628444", bannedBy: "628222", createdAt: 1, expiresAt: Date.now() + 60_000 });
    await resetAllCommand.run({ message, args: "confirm", role: "owner" });
    assert.equal(getWaStats("628222"), null);
    assert.equal(ownsWaSkin("628222", "tokyo"), false);
    assert.equal(getEquippedSkinId("628222"), null);
    assert.equal(getDb()?.prepare("SELECT COUNT(*) AS n FROM casino_wallets").get()?.n, 0);
  });

  it(".forgetuser removes one user's data only", async () => {
    const { message, sent } = createMessage();
    grantWaSkin("628222", "tokyo");
    grantWaSkin("628333", "cobalt");
    await forgetUserCommand.run({ message, args: "628222 confirm", role: "owner" });
    assert.equal(ownsWaSkin("628222", "tokyo"), false);
    assert.equal(ownsWaSkin("628333", "cobalt"), true);
    assert.match(sent[0] ?? "", /628222/);
  });
});
