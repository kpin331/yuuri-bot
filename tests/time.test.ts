import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatWait, secondsUntilNextMidnight, tzDateKey, tzTimestampKey } from "../src/core/time.js";

describe("time helpers", () => {
  it("keys a date in the given timezone", () => {
    assert.equal(tzDateKey(Date.UTC(2026, 0, 1, 12, 0, 0), "UTC"), "2026-01-01");
    // 20:00 UTC on Dec 31 is already Jan 1 in Jakarta (+7).
    assert.equal(tzDateKey(Date.UTC(2025, 11, 31, 20, 0, 0), "Asia/Jakarta"), "2026-01-01");
  });

  it("keys a local timestamp for backup filenames", () => {
    assert.equal(
      tzTimestampKey(Date.UTC(2026, 11, 6, 17, 15, 32), "Asia/Jakarta"),
      "2026-12-07_00-15-32",
    );
    assert.equal(tzTimestampKey(Date.UTC(2026, 0, 1, 12, 5, 9), "UTC"), "2026-01-01_12-05-09");
  });

  it("computes seconds until the next midnight", () => {
    assert.equal(secondsUntilNextMidnight(Date.UTC(2026, 0, 1, 23, 0, 0), "UTC"), 3600);
    assert.equal(secondsUntilNextMidnight(Date.UTC(2026, 0, 1, 0, 0, 0), "UTC"), 86_400);
  });

  it("renders human-friendly wait times", () => {
    assert.equal(formatWait(3661), "1 jam 1 menit");
    assert.equal(formatWait(90), "1 menit 30 detik");
    assert.equal(formatWait(30), "30 detik");
    assert.equal(formatWait(0), "0 detik");
  });
});
