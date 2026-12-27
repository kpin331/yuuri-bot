import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getWallet } from "../src/lib/casino-storage.js";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  DRINK_COST,
  FOOD_COST,
  REST_COOLDOWN_MS,
  SURVIVAL_DEFAULTS,
  applySurvivalDelta,
  drinkMessage,
  eatMessage,
  getSurvival,
  restMessage,
} from "../src/lib/survival.js";

describe("survival state and recovery", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("starts with full physical stats and no gambling addiction", () => {
    assert.deepEqual(SURVIVAL_DEFAULTS, {
      hunger: 100,
      thirst: 100,
      blood: 100,
      sanity: 100,
      addiction: 0,
    });
    assert.deepEqual(getSurvival("fresh"), SURVIVAL_DEFAULTS);
  });

  it("clamps applied survival changes between zero and one hundred", () => {
    assert.deepEqual(
      applySurvivalDelta("u1", { hunger: -30, thirst: 20, blood: -120, sanity: 150, addiction: 40 }),
      { hunger: 70, thirst: 100, blood: 0, sanity: 100, addiction: 40 },
    );
    assert.deepEqual(
      applySurvivalDelta("u1", { hunger: 500, addiction: -100 }),
      { hunger: 100, thirst: 100, blood: 0, sanity: 100, addiction: 0 },
    );
  });

  it("charges makan and minum, caps recovery at 100, and skips the charge when full", () => {
    getWallet("u1");
    applySurvivalDelta("u1", { hunger: -10, thirst: -40 });

    const eat = eatMessage("u1");
    assert.match(eat, /Rasa lapar naik 10% menjadi 100%/);
    assert.match(eat, /Biaya Rp3\.000/);
    assert.match(eat, /Saldo wallet: Rp97\.000/);
    assert.equal(getSurvival("u1").hunger, 100);
    assert.equal(getWallet("u1")?.balance, 100_000 - FOOD_COST);

    const fullEat = eatMessage("u1");
    assert.match(fullEat, /penuh \(100%\)/);
    assert.equal(getWallet("u1")?.balance, 100_000 - FOOD_COST);

    const drink = drinkMessage("u1");
    assert.match(drink, /Rasa haus naik 30% menjadi 90%/);
    assert.match(drink, /Biaya Rp2\.000/);
    assert.equal(getSurvival("u1").thirst, 90);
    assert.equal(getWallet("u1")?.balance, 100_000 - FOOD_COST - DRINK_COST);

    const cappedDrink = drinkMessage("u1");
    assert.match(cappedDrink, /Rasa haus naik 10% menjadi 100%/);
    assert.equal(getWallet("u1")?.balance, 100_000 - FOOD_COST - DRINK_COST * 2);
  });

  it("rejects recovery with an insufficient or frozen wallet without changing stats", () => {
    getWallet("poor");
    getDb()!.prepare("UPDATE casino_wallets SET balance = 1000 WHERE user_id = ?").run("poor");
    applySurvivalDelta("poor", { hunger: -50, thirst: -50 });
    const eat = eatMessage("poor");
    assert.match(eat, /Saldo wallet tidak cukup/);
    assert.match(eat, /Rp3\.000/);
    assert.match(eat, /Rp1\.000/);
    assert.equal(getSurvival("poor").hunger, 50);
    assert.equal(getWallet("poor")?.balance, 1000);

    getWallet("frozen");
    getDb()!.prepare("UPDATE casino_wallets SET balance_frozen = 1 WHERE user_id = ?").run("frozen");
    applySurvivalDelta("frozen", { hunger: -50, thirst: -50 });
    const drink = drinkMessage("frozen");
    assert.match(drink, /dibekukan/);
    assert.equal(getSurvival("frozen").thirst, 50);
    assert.equal(getWallet("frozen")?.balance, 100_000);
  });

  it("restores blood and sanity with a thirty minute cooldown", () => {
    const start = 1_700_000_000_000;
    applySurvivalDelta("rest", { blood: -50, sanity: -40 }, start);

    const first = restMessage("rest", start);
    assert.match(first, /Darah naik 10% menjadi 60%/);
    assert.match(first, /kewarasan naik 15% menjadi 75%/);
    assert.equal(getSurvival("rest").blood, 60);
    assert.equal(getSurvival("rest").sanity, 75);

    const tooSoon = restMessage("rest", start + 60_000);
    assert.match(tooSoon, /baru saja istirahat/);
    assert.match(tooSoon, /29 menit 0 detik/);
    assert.equal(getSurvival("rest").blood, 60);

    const afterCooldown = restMessage("rest", start + REST_COOLDOWN_MS);
    assert.match(afterCooldown, /Darah naik 10% menjadi 70%/);
    assert.match(afterCooldown, /kewarasan naik 15% menjadi 90%/);
  });

  it("caps rest recovery, reports unchanged stats, and skips cooldown when full", () => {
    const start = 1_700_000_000_000;
    applySurvivalDelta("cap", { blood: -5, sanity: -10 });
    const capped = restMessage("cap", start);
    assert.match(capped, /Darah naik 5% menjadi 100%/);
    assert.match(capped, /kewarasan naik 10% menjadi 100%/);

    applySurvivalDelta("mixed", { sanity: -20 });
    const mixed = restMessage("mixed", start);
    assert.match(mixed, /Darah tetap 100%/);
    assert.match(mixed, /kewarasan naik 15% menjadi 95%/);

    assert.match(restMessage("well", start), /masih penuh/);
  });
});
