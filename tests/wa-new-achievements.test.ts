import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getGamblingPlays, recordGamblingOutcome } from "../src/lib/addiction.js";
import { listAchievements } from "../src/lib/achievements.js";
import { changeBalance } from "../src/lib/casino-storage.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { handleRpg } from "../src/lib/rpg-storage.js";
import { casinoCommands } from "../src/platform/whatsapp/commands/casino.js";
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
    chatId: "628222@g.us",
    isGroup: true,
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

describe("new achievements", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("tracks gambling play count", () => {
    recordGamblingOutcome("628222", false, 1_700_000_000_000);
    recordGamblingOutcome("628222", true, 1_700_000_060_000);
    assert.equal(getGamblingPlays("628222"), 2);
  });

  it("grants SUNDA PRO MAX on the hundredth casino round once", async () => {
    for (let i = 0; i < 99; i += 1) recordGamblingOutcome("628222", false, 1_700_000_000_000 + i * 1_000);
    changeBalance("628222", 100_000);
    const coin = casinoCommands.find((command) => command.name === "coin")!;
    const { message, sent } = createMessage();
    await coin.run({ message, args: "100 cara", role: "member" });
    assert.match(sent.join("\n"), /SUNDA PRO MAX/);
    assert.deepEqual(listAchievements("628222").map((a) => a.achievementId), ["sunda-pro-max"]);
    await coin.run({ message, args: "100 cara", role: "member" });
    assert.equal(sent.filter((t) => t.includes("SUNDA PRO MAX")).length, 1);
  });

  it("does not grant the casino achievement outside a completed round", async () => {
    for (let i = 0; i < 100; i += 1) recordGamblingOutcome("628222", false, 1_700_000_000_000 + i * 1_000);
    const coin = casinoCommands.find((command) => command.name === "coin")!;
    const { message, sent } = createMessage();
    await coin.run({ message, args: "tidak valid", role: "member" });
    assert.equal(sent.some((text) => text.includes("SUNDA PRO MAX")), false);
    assert.equal(listAchievements("628222").length, 0);
  });

  it("grants borong truss when ten potions are bought at once", () => {
    handleRpg("whatsapp", "628222", "buat warrior", ".", "m1");
    changeBalance("628222", 100_000);
    const calls: number[] = [];
    const text = handleRpg("whatsapp", "628222", "beli potion 10", ".", "m2", (quantity) => calls.push(quantity));
    assert.match(text, /Potion 10 botol/);
    assert.deepEqual(calls, [10]);
  });
});
