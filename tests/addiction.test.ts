import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  GAMBLING_STREAK_GAP_MS,
  getAddictionState,
  recordGamblingOutcome,
} from "../src/lib/addiction.js";
import { clearBlackjack, getBlackjack, getWallet } from "../src/lib/casino-storage.js";
import { playCasinoResult } from "../src/lib/casino.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { applySurvivalDelta, getSurvival } from "../src/lib/survival.js";

describe("gambling addiction", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("adds 10 percent on wins, leaves losses unchanged, and adds 20 on every third play", () => {
    const base = 1_700_000_000_000;
    assert.deepEqual(getAddictionState("g"), { streak: 0, lastSettledAt: 0 });
    assert.equal(getSurvival("g").addiction, 0);

    const first = recordGamblingOutcome("g", true, base);
    assert.ok(first);
    assert.equal(first.addictionGain, 10);
    assert.equal(first.thirdPlay, false);
    assert.equal(first.streak, 1);
    assert.equal(first.stats.addiction, 10);
    assert.deepEqual(getAddictionState("g"), { streak: 1, lastSettledAt: base });

    const second = recordGamblingOutcome("g", false, base + 60_000);
    assert.equal(second?.addictionGain, 0);
    assert.equal(second?.thirdPlay, false);
    assert.equal(second?.streak, 2);
    assert.equal(getSurvival("g").addiction, 10);

    const third = recordGamblingOutcome("g", false, base + 120_000);
    assert.equal(third?.thirdPlay, true);
    assert.equal(third?.addictionGain, 20);
    assert.equal(third?.streak, 0);
    assert.equal(getSurvival("g").addiction, 30);
    assert.deepEqual(getAddictionState("g"), { streak: 0, lastSettledAt: base + 120_000 });

    const fourth = recordGamblingOutcome("g", true, base + 180_000);
    assert.equal(fourth?.addictionGain, 10);
    assert.equal(fourth?.streak, 1);
    assert.equal(getSurvival("g").addiction, 40);
  });

  it("adds both the win bonus and the third-play bonus when the third play wins", () => {
    const base = 1_700_000_000_000;
    recordGamblingOutcome("winner", false, base);
    recordGamblingOutcome("winner", false, base + 60_000);
    const third = recordGamblingOutcome("winner", true, base + 120_000);
    assert.equal(third?.thirdPlay, true);
    assert.equal(third?.addictionGain, 30);
    assert.equal(third?.streak, 0);
    assert.equal(getSurvival("winner").addiction, 30);
  });

  it("resets the consecutive play count after a fifteen minute gap", () => {
    const base = 1_700_000_000_000;
    recordGamblingOutcome("gap", false, base);
    recordGamblingOutcome("gap", false, base + 60_000);

    const afterGap = recordGamblingOutcome("gap", false, base + 60_000 + GAMBLING_STREAK_GAP_MS);
    assert.equal(afterGap?.thirdPlay, false);
    assert.equal(afterGap?.addictionGain, 0);
    assert.equal(afterGap?.streak, 1);
    assert.equal(getSurvival("gap").addiction, 0);

    recordGamblingOutcome("gap", false, base + 60_000 + GAMBLING_STREAK_GAP_MS + 60_000);
    const third = recordGamblingOutcome("gap", true, base + 60_000 + GAMBLING_STREAK_GAP_MS + 120_000);
    assert.equal(third?.thirdPlay, true);
    assert.equal(third?.addictionGain, 30);
    assert.equal(getSurvival("gap").addiction, 30);
  });

  it("clamps addiction at one hundred and returns null when storage is not ready", () => {
    const base = 1_700_000_000_000;
    applySurvivalDelta("cap", { addiction: 95 });
    recordGamblingOutcome("cap", false, base);
    recordGamblingOutcome("cap", false, base + 1_000);
    const capped = recordGamblingOutcome("cap", true, base + 2_000);
    assert.equal(capped?.addictionGain, 30);
    assert.equal(getSurvival("cap").addiction, 100);

    closeDatabase();
    assert.equal(recordGamblingOutcome("none", true), null);
    assert.deepEqual(getAddictionState("none"), { streak: 0, lastSettledAt: 0 });
  });

  it("records settled slot, coin, roulette, and blackjack rounds once each", () => {
    const originalRandom = Math.random;
    const originalNow = Date.now;
    try {
      let now = 1_800_000_000_000;
      Date.now = () => now;

      Math.random = () => 0.1;
      const coinWin = playCasinoResult("coin", "100 cara", "coin-addict");
      assert.match(coinWin.message, /Menang/);
      assert.equal(getSurvival("coin-addict").addiction, 10);
      assert.deepEqual(getAddictionState("coin-addict"), { streak: 1, lastSettledAt: now });

      now += 60_000;
      Math.random = () => 0.9;
      const slotLoss = playCasinoResult("slot", "100", "coin-addict");
      assert.match(slotLoss.message, /Belum menang/);
      assert.equal(getSurvival("coin-addict").addiction, 10);
      assert.equal(getAddictionState("coin-addict").streak, 2);

      now += 60_000;
      const rouletteLoss = playCasinoResult("roulette", "100 merah", "coin-addict");
      assert.match(rouletteLoss.message, /Taruhan kalah/);
      assert.equal(getSurvival("coin-addict").addiction, 30);
      assert.equal(getAddictionState("coin-addict").streak, 0);

      now += 60_000;
      Math.random = () => 0.1;
      const slotWin = playCasinoResult("slot", "100", "coin-addict");
      assert.match(slotWin.message, /Menang/);
      assert.equal(getSurvival("coin-addict").addiction, 40);

      now += 60_000;
      Math.random = () => 0.1;
      const blackjackStart = playCasinoResult("blackjack", "100", "bj-addict");
      assert.match(blackjackStart.message, /Kartu kamu/);
      assert.ok(getBlackjack("bj-addict"));
      assert.equal(getSurvival("bj-addict").addiction, 0);
      assert.equal(getAddictionState("bj-addict").streak, 0);

      now += 60_000;
      Math.random = () => 0.9;
      const blackjackLoss = playCasinoResult("blackjack", "stand", "bj-addict");
      assert.match(blackjackLoss.message, /Taruhan kalah/);
      assert.equal(getBlackjack("bj-addict"), null);
      assert.equal(getSurvival("bj-addict").addiction, 0);
      assert.equal(getAddictionState("bj-addict").streak, 1);

      now += 60_000;
      const values = [0, 0.75, 0.4, 0.4, 0.49];
      Math.random = () => values.shift() ?? 0.99;
      const natural = playCasinoResult("blackjack", "100", "bj-addict");
      assert.match(natural.message, /Kamu menang/);
      assert.equal(getSurvival("bj-addict").addiction, 10);
      assert.equal(getAddictionState("bj-addict").streak, 2);
      assert.equal(getWallet("bj-addict")?.balance, 100_050);
    } finally {
      Math.random = originalRandom;
      Date.now = originalNow;
      clearBlackjack("bj-addict");
    }
  });
});
