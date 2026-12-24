import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import { getWallet } from "../src/lib/casino-storage.js";
import { formatCommandHelp } from "../src/lib/command-help.js";
import { getActiveInvestment, listInvestments } from "../src/lib/invest.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import {
  investCommand,
  investStore,
  maybeHandleInvestReply,
  statusInvestCommand,
} from "../src/platform/whatsapp/commands/invest.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const USER = "628123";

function createMessage(text: string) {
  const sent: string[] = [];
  let counter = 0;
  const sock = {
    sendMessage: async (_jid: string, content: { text?: string }) => {
      counter += 1;
      if (content.text !== undefined) sent.push(content.text);
      return { key: { id: `sent-${counter}` } };
    },
  };
  const message = {
    sock,
    chatId: `${USER}@s.whatsapp.net`,
    isGroup: false,
    senderJid: `${USER}@s.whatsapp.net`,
    senderAlt: null,
    userId: USER,
    phone: USER,
    name: "Tester",
    text,
    message: { key: { id: `incoming-${counter}` } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  investStore.clear();
});

afterEach(() => {
  investStore.clear();
  closeDatabase();
});

describe("WhatsApp .inv and .status_invest", () => {
  it("registers inv with its alias, status_invest, and help entries", () => {
    assert.equal(findCommand("inv")?.name, "inv");
    assert.equal(findCommand("investasi")?.name, "inv");
    assert.equal(findCommand("status_invest")?.name, "status_invest");
    assert.match(formatCommandHelp("inv"), /Command: inv/);
    assert.match(formatCommandHelp("status_invest"), /Command: status_invest/);
  });

  it("walks through broker choice, amount, and settlement at maturity", async () => {
    const start = createMessage(".inv");
    await investCommand.run({ message: start.message, args: "", role: "member" });
    assert.match(start.sent[0] ?? "", /Daftar Broker Investasi/);
    assert.match(start.sent[0] ?? "", /AmanPay - 5%/);

    const pick = createMessage("1");
    assert.equal(await maybeHandleInvestReply(pick.message), true);
    assert.match(pick.sent[0] ?? "", /Broker dipilih: AmanPay/);

    const amount = createMessage("50000");
    assert.equal(await maybeHandleInvestReply(amount.message), true);
    assert.match(amount.sent[0] ?? "", /Investasi berhasil dibuat/);

    const active = getActiveInvestment(USER);
    assert.equal(active?.broker, "AmanPay");
    assert.equal(active?.amount, 50_000);
    assert.equal(getWallet(USER)?.balance, 50_000);

    const status = createMessage(".status_invest");
    await statusInvestCommand.run({ message: status.message, args: "", role: "member" });
    assert.match(status.sent[0] ?? "", /AmanPay/);
    assert.match(status.sent[0] ?? "", /Aktif/);

    getDb()
      ?.prepare("UPDATE user_investments SET due_at = ? WHERE user_id = ?")
      .run(Date.now() - 1, USER);
    const matured = createMessage(".status_invest");
    await statusInvestCommand.run({ message: matured.message, args: "", role: "member" });
    assert.match(matured.sent[0] ?? "", /Investasi jatuh tempo dikreditkan/);
    assert.match(matured.sent[0] ?? "", /laba Rp2\.500/);
    assert.equal(getWallet(USER)?.balance, 50_000 + 52_500);
    assert.equal(listInvestments(USER).length, 0);
  });
});
