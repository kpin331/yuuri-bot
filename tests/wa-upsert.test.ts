import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APPEND_MAX_AGE_MS,
  createMessageDeduper,
  formatUpsertCounts,
  shouldHandleUpsert,
} from "../src/platform/whatsapp/upsert.js";

const NOW = 1_800_000_000_000;

describe("whatsapp messages.upsert filter", () => {
  it("accepts notify messages regardless of timestamp", () => {
    assert.equal(shouldHandleUpsert({}, "notify", NOW), true);
    assert.equal(shouldHandleUpsert({ messageTimestamp: 1 }, "notify", NOW), true);
  });

  it("accepts only recent append messages", () => {
    const recent = { messageTimestamp: NOW / 1000 - 30 };
    const boundary = { messageTimestamp: (NOW - APPEND_MAX_AGE_MS) / 1000 };
    const old = { messageTimestamp: NOW / 1000 - APPEND_MAX_AGE_MS / 1000 - 1 };
    const longLike = { messageTimestamp: { toString: () => String(NOW / 1000 - 60) } };

    assert.equal(shouldHandleUpsert(recent, "append", NOW), true);
    assert.equal(shouldHandleUpsert(boundary, "append", NOW), true);
    assert.equal(shouldHandleUpsert(longLike, "append", NOW), true);
    assert.equal(shouldHandleUpsert(old, "append", NOW), false);
    assert.equal(shouldHandleUpsert({}, "append", NOW), false);
    assert.equal(shouldHandleUpsert(recent, "history", NOW), false);
  });

  it("formats upsert diagnostics without message content", () => {
    const detail = formatUpsertCounts("append", {
      received: 120,
      accepted: 2,
      skippedOld: 115,
      skippedDuplicate: 1,
      skippedIgnored: 2,
    });

    assert.equal(
      detail,
      "type=append received=120 accepted=2 skipped_old=115 skipped_duplicate=1 skipped_ignored=2",
    );
  });

  it("dedupes messages per chat and keeps the cache bounded", () => {
    const dedupe = createMessageDeduper(2);
    const first = { key: { remoteJid: "111@s.whatsapp.net", id: "ABC" } };

    assert.equal(dedupe(first), true);
    assert.equal(dedupe({ ...first }), false);
    assert.equal(dedupe({ key: { remoteJid: "222@s.whatsapp.net", id: "ABC" } }), true);
    assert.equal(dedupe({ key: { remoteJid: "333@s.whatsapp.net", id: "DEF" } }), true);
    assert.equal(dedupe(first), true);
    assert.equal(dedupe({ key: { remoteJid: "333@s.whatsapp.net", id: "DEF" } }), false);
    assert.equal(dedupe({ key: { remoteJid: "222@s.whatsapp.net", id: "ABC" } }), true);
  });
});
