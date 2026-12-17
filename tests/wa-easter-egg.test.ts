import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getTimezone } from "../src/lib/config.js";
import { tzDateKey } from "../src/core/time.js";
import { closeDatabase, initDatabase, recordWaIncoming, setQuotaRow } from "../src/lib/db.js";
import { changeBalance } from "../src/lib/casino-storage.js";
import { EASTER_EGG_AMOUNT, isEasterEggAmount } from "../src/platform/whatsapp/easter-egg.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const SENDER = "628100";
const TARGET = "628200";

interface Sent {
  text?: string;
  video?: Buffer;
  caption?: string;
}

async function run(commandName: string, args: string, role: "member" | "admin" | "owner" = "member"): Promise<Sent[]> {
  const sent: Sent[] = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: Sent) => {
        sent.push(content);
        return { key: { id: `sent-${sent.length}` } };
      },
    },
    chatId: "group@g.us",
    isGroup: true,
    senderJid: `${SENDER}@s.whatsapp.net`,
    senderAlt: null,
    userId: SENDER,
    phone: SENDER,
    name: "Pengirim",
    text: `.${commandName} ${args}`,
    message: { key: { id: "incoming-1" } },
    quoted: null,
  } as unknown as IncomingMessage;
  const command = findCommand(commandName);
  assert.ok(command, `command ${commandName} should exist`);
  await command.run({ message, args, role });
  return sent;
}

function assertHasVideo(sent: Sent[]): void {
  assert.equal(sent.length, 2);
  assert.ok(sent[0]?.text);
  assert.ok(Buffer.isBuffer(sent[1]?.video));
  assert.ok((sent[1]?.video?.length ?? 0) > 0);
  assert.equal(sent[1]?.caption, undefined);
}

function assertNoVideo(sent: Sent[]): void {
  assert.ok(sent.length >= 1);
  assert.equal(sent.some((item) => item.video !== undefined), false);
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  recordWaIncoming({ userId: SENDER, displayName: "Pengirim" });
  recordWaIncoming({ userId: TARGET, displayName: "Target" });
  changeBalance(SENDER, 1_000_000);
});

afterEach(() => {
  closeDatabase();
});

describe("WhatsApp 5000 easter egg", () => {
  it("matches only the 5000 nominal", () => {
    assert.equal(EASTER_EGG_AMOUNT, 5_000);
    assert.equal(isEasterEggAmount(5_000), true);
    assert.equal(isEasterEggAmount(4_999), false);
    assert.equal(isEasterEggAmount(5_001), false);
    assert.equal(isEasterEggAmount(undefined), false);
  });

  it("sends the video after a normal transfer or addmoney of 5000", async () => {
    const sent = await run("tf", `${TARGET} 5000`);
    assertHasVideo(sent);
    assert.match(sent[0]?.text ?? "", /Transfer Rp5\.000 berhasil/);

    const added = await run("addmoney", `${TARGET} 5000`, "owner");
    assertHasVideo(added);
    assert.match(added[0]?.text ?? "", /Berhasil menambahkan Rp5\.000/);
  });

  it("does not send the video for other amounts or failed transfers", async () => {
    assertNoVideo(await run("tf", `${TARGET} 5001`));
    assertNoVideo(await run("tf", `tidak-dikenal 5000`));
    assertNoVideo(await run("bank", "deposit 6000"));
  });

  it("sends the video for casino bets of 5000", async () => {
    for (const [command, args] of [["slot", "5000"], ["coin", "5000 cara"], ["roulette", "5000 merah"]] as const) {
      const sent = await run(command, args);
      assertHasVideo(sent);
      assert.match(sent[0]?.text ?? "", /Saldo:/);
    }
    assertNoVideo(await run("slot", "10000"));
  });

  it("sends the video for bank, loan and quota transactions of 5000", async () => {
    const bank = await run("bank", "deposit 5000");
    assertHasVideo(bank);
    assert.match(bank[0]?.text ?? "", /Berhasil disetor ke bank Rp5\.000/);

    const loan = await run("pinjam", "5000");
    assertHasVideo(loan);
    assert.match(loan[0]?.text ?? "", /Pinjaman Rp5\.000 berhasil/);

    const payment = await run("pinjam", "bayar 5000");
    assertHasVideo(payment);
    assert.match(payment[0]?.text ?? "", /Pembayaran Rp5\.000 berhasil/);

    setQuotaRow({
      platform: "whatsapp",
      userId: SENDER,
      quotaLeft: 0,
      lastReset: tzDateKey(Date.now(), getTimezone()),
      displayName: "Pengirim",
      at: Date.now(),
    });
    const quota = await run("quota", "max");
    assertHasVideo(quota);
    assert.match(quota[0]?.text ?? "", /seharga Rp5\.000/);
  });
});
