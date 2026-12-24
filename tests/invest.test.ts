import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  createInvestment,
  formatInvestmentSummary,
  getActiveInvestment,
  getBrokerByCode,
  listBrokersPrompt,
  listInvestments,
  settleMaturedInvestments,
} from "../src/lib/invest.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("investment", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("resolves brokers by number and case-insensitive name", () => {
    assert.equal(getBrokerByCode("1")?.name, "AmanPay");
    assert.equal(getBrokerByCode("2")?.name, "AmanPro");
    assert.equal(getBrokerByCode("3")?.name, "MazMax");
    assert.equal(getBrokerByCode("amanpro")?.name, "AmanPro");
    assert.equal(getBrokerByCode("99"), undefined);
    assert.equal(getBrokerByCode("unknown"), undefined);
  });

  it("lists every broker with its percentage in the prompt", () => {
    const prompt = listBrokersPrompt();
    assert.match(prompt, /AmanPay - 5%/);
    assert.match(prompt, /AmanPro - 10%/);
    assert.match(prompt, /MazMax - 20%/);
  });

  it("creates an active investment and settles it with profit at maturity", () => {
    const broker = getBrokerByCode("1")!;
    const now = 1_700_000_000_000;
    assert.equal(createInvestment("u1", broker, 10_000, now), true);

    const active = getActiveInvestment("u1");
    assert.equal(active?.broker, "AmanPay");
    assert.equal(active?.percent, 5);
    assert.equal(active?.dueAt, now + DAY_MS);

    assert.equal(settleMaturedInvestments("u1", now + 1_000).length, 0);
    assert.equal(listInvestments("u1").length, 1);

    const settled = settleMaturedInvestments("u1", now + DAY_MS);
    assert.equal(settled.length, 1);
    assert.equal(settled[0]?.profit, 500);
    assert.equal(settled[0]?.total, 10_500);
    assert.equal(listInvestments("u1").length, 0);
    assert.equal(getActiveInvestment("u1"), null);

    const row = getDb()?.prepare("SELECT balance FROM casino_wallets WHERE user_id = ?").get("u1");
    assert.equal(Number(row?.balance), 100_000 + 10_500);
  });

  it("formats a summary that names the broker and shows active status", () => {
    const broker = getBrokerByCode("2")!;
    const now = 1_700_000_000_000;
    createInvestment("u2", broker, 50_000, now);
    const summary = formatInvestmentSummary(listInvestments("u2"), now + 5_000);
    assert.match(summary, /AmanPro/);
    assert.match(summary, /Aktif/);
    assert.match(summary, /Rp5\.000/);
  });
});