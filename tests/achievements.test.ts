import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  awardAchievement,
  hasAchievement,
  listAchievements,
} from "../src/lib/achievements.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";

describe("achievement storage", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("awards each achievement once per user and lists it", () => {
    assert.equal(hasAchievement("u1", "first-win"), false);
    assert.deepEqual(listAchievements("u1"), []);

    assert.equal(awardAchievement("u1", "first-win", 1_500), true);
    assert.equal(awardAchievement("u1", "first-win", 2_500), false);
    assert.equal(hasAchievement("u1", "first-win"), true);
    assert.deepEqual(listAchievements("u1"), [{ achievementId: "first-win", earnedAt: 1_500 }]);

    assert.equal(awardAchievement("u2", "first-win", 1_000), true);
    assert.equal(awardAchievement("u1", "big-spender", 3_000), true);
    assert.deepEqual(listAchievements("u1"), [
      { achievementId: "first-win", earnedAt: 1_500 },
      { achievementId: "big-spender", earnedAt: 3_000 },
    ]);
  });

  it("trims ids and rejects empty ids", () => {
    assert.equal(awardAchievement("u1", "  ", 1_000), false);
    assert.equal(awardAchievement("u1", "  night-owl  ", 1_000), true);
    assert.equal(hasAchievement("u1", "night-owl"), true);
    assert.equal(hasAchievement("u1", ""), false);
  });

  it("returns safe defaults when storage is not ready", () => {
    closeDatabase();
    assert.equal(awardAchievement("u1", "first-win"), false);
    assert.equal(hasAchievement("u1", "first-win"), false);
    assert.deepEqual(listAchievements("u1"), []);
  });
});
