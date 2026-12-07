import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { changeBalance, transferBank } from "../src/lib/casino-storage.js";
import { bankMessage } from "../src/lib/economy.js";

describe("virtual bank limits", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("accepts a deposit above the old maximum", () => {
    const seeded = changeBalance("saver", 1_000_000_000);
    assert.ok(seeded);
    const amount = seeded.balance;
    assert.ok(amount > 500_000_000);

    const deposit = transferBank("saver", "deposit", amount);
    assert.equal(deposit.ok, true);
    assert.equal(deposit.ok && deposit.wallet.balance, 0);
    assert.equal(deposit.ok && deposit.wallet.bankBalance, amount);

    const withdraw = transferBank("saver", "withdraw", amount);
    assert.equal(withdraw.ok, true);
    assert.equal(withdraw.ok && withdraw.wallet.balance, amount);
    assert.equal(withdraw.ok && withdraw.wallet.bankBalance, 0);
  });

  it("mentions only the minimum amount in the bank help", () => {
    const help = bankMessage("saver", "", ".");
    assert.match(help, /minimal Rp1\.000/i);
    assert.doesNotMatch(help, /maksimum Rp|500\.000\.000/);

    const invalid = bankMessage("saver", "deposit 500", ".");
    assert.match(invalid, /minimal Rp1\.000/i);
    assert.doesNotMatch(invalid, /500\.000\.000/);
  });
});
