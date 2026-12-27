import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { changeBalance, getWallet, transferBank } from "../src/lib/casino-storage.js";
import { bankMessage, parseMoneyAmount } from "../src/lib/economy.js";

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

  it("parses shorthand Rupiah amounts", () => {
    assert.equal(parseMoneyAmount("100000"), 100_000);
    assert.equal(parseMoneyAmount("100.000"), 100_000);
    assert.equal(parseMoneyAmount("100K"), 100_000);
    assert.equal(parseMoneyAmount("100rb"), 100_000);
    assert.equal(parseMoneyAmount("100 ribu"), 100_000);
    assert.equal(parseMoneyAmount("1,5jt"), 1_500_000);
    assert.equal(parseMoneyAmount("2juta"), 2_000_000);
    assert.equal(parseMoneyAmount("2,5 miliar"), 2_500_000_000);
    assert.equal(parseMoneyAmount("2M"), 2_000_000_000);
    assert.equal(parseMoneyAmount("3 triliun"), 3_000_000_000_000);
    assert.equal(parseMoneyAmount("100x"), null);
    assert.equal(parseMoneyAmount("1,5"), null);
    assert.equal(parseMoneyAmount("1.5jt"), null);
    assert.equal(parseMoneyAmount("K"), null);
    assert.equal(parseMoneyAmount("99999999999999999999T"), null);
  });

  it("deposits and withdraws the whole balance with semua", () => {
    const balance = getWallet("all-in")?.balance ?? 0;
    assert.ok(balance >= 1_000);

    const deposit = bankMessage("all-in", "deposit semua", ".");
    assert.match(deposit, /Berhasil disetor ke bank Rp100\.000/);
    assert.equal(getWallet("all-in")?.balance, 0);
    assert.equal(getWallet("all-in")?.bankBalance, balance);
    assert.match(bankMessage("all-in", "deposit semua", "."), /Saldo wallet kosong/);

    const withdraw = bankMessage("all-in", "tarik semua", ".");
    assert.match(withdraw, /Berhasil ditarik dari bank Rp100\.000/);
    assert.equal(getWallet("all-in")?.balance, balance);
    assert.equal(getWallet("all-in")?.bankBalance, 0);
    assert.match(bankMessage("all-in", "tarik semua", "."), /Saldo bank kosong/);
  });

  it("accepts all for whole-balance bank deposits and withdrawals", () => {
    const balance = getWallet("bank-all")?.balance ?? 0;
    assert.ok(balance >= 1_000);

    assert.match(bankMessage("bank-all", "tarik all", "."), /Saldo bank kosong/);
    const deposit = bankMessage("bank-all", "deposit ALL", ".");
    assert.match(deposit, /Berhasil disetor ke bank Rp100\.000/);
    assert.equal(getWallet("bank-all")?.balance, 0);
    assert.equal(getWallet("bank-all")?.bankBalance, balance);

    const withdraw = bankMessage("bank-all", "tarik all", ".");
    assert.match(withdraw, /Berhasil ditarik dari bank Rp100\.000/);
    assert.equal(getWallet("bank-all")?.balance, balance);
    assert.equal(getWallet("bank-all")?.bankBalance, 0);
    assert.match(bankMessage("bank-all", "tarik all", "."), /Saldo bank kosong/);
  });

  it("accepts shorthand amounts for bank transactions and rejects tiny balances", () => {
    assert.match(bankMessage("short", "deposit 50rb", "."), /Berhasil disetor ke bank Rp50\.000/);
    assert.equal(getWallet("short")?.balance, 50_000);
    assert.equal(getWallet("short")?.bankBalance, 50_000);

    changeBalance("dust", -99_500);
    assert.match(bankMessage("dust", "deposit semua", "."), /di bawah minimal transaksi Rp1\.000/);
  });
});
