import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { DEFAULT_CASINO_WIN_CHANCE, getCasinoWinChance, setCasinoWinChance } from "../src/lib/casino-settings.js";
import { rollCasinoWin } from "../src/lib/casino.js";

describe("casino win chance setting", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("defaults to 50 percent", () => {
    assert.equal(DEFAULT_CASINO_WIN_CHANCE, 50);
    assert.equal(getCasinoWinChance(), 50);
  });

  it("persists a value between 0 and 100", () => {
    assert.equal(setCasinoWinChance(37), true);
    assert.equal(getCasinoWinChance(), 37);
    assert.equal(setCasinoWinChance(0), true);
    assert.equal(getCasinoWinChance(), 0);
    assert.equal(setCasinoWinChance(100), true);
    assert.equal(getCasinoWinChance(), 100);
  });

  it("rejects values outside 0 to 100", () => {
    for (const value of [-1, 101, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(setCasinoWinChance(value), false);
      assert.equal(getCasinoWinChance(), 50);
    }
  });

  it("makes every roll win at 100 and lose at 0", () => {
    setCasinoWinChance(100);
    for (let index = 0; index < 20; index += 1) assert.equal(rollCasinoWin(), true);
    setCasinoWinChance(0);
    for (let index = 0; index < 20; index += 1) assert.equal(rollCasinoWin(), false);
  });

  it("falls back to 50 when storage is not ready", () => {
    closeDatabase();
    assert.equal(getCasinoWinChance(), 50);
    assert.equal(setCasinoWinChance(25), false);
  });
});
