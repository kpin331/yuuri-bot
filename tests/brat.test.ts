import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bratFontSize,
  justifyWordPositions,
  normalizeBratText,
  parseBratChoice,
  shouldJustifyBratLine,
  wrapBratText,
} from "../src/lib/brat.js";

describe("brat text layout", () => {
  it("wraps at fourteen characters and four lines", () => {
    assert.deepEqual(wrapBratText("pria berbaju hitam bread teto~"), [
      "pria berbaju",
      "hitam bread",
      "teto~",
    ]);
    assert.equal(wrapBratText("abcdefghijklmnop"), null);
    assert.equal(wrapBratText("kata yang sangat panjang sekali sampai lima baris pasti"), null);
  });

  it("normalizes text to lowercase and collapses spaces", () => {
    assert.equal(normalizeBratText("  Halo   DUNIA  "), "halo dunia");
    assert.equal(normalizeBratText("   "), null);
  });

  it("keeps the first word at the margin and the last flush with the right edge", () => {
    const widths = [100, 200];
    const margin = 26;
    const contentWidth = 588;
    const positions = justifyWordPositions(widths, margin, contentWidth);
    assert.equal(positions[0], margin);
    assert.equal(positions[1]! + widths[1]!, margin + contentWidth);
  });

  it("spreads three words with even gaps", () => {
    const widths = [100, 50, 150];
    const positions = justifyWordPositions(widths, 10, 460);
    const firstGap = positions[1]! - positions[0]! - widths[0]!;
    const secondGap = positions[2]! - positions[1]! - widths[1]!;
    assert.ok(Math.abs(firstGap - secondGap) <= 1);
  });

  it("leaves a single word at the left margin", () => {
    assert.deepEqual(justifyWordPositions([120], 26, 588), [26]);
    assert.deepEqual(justifyWordPositions([], 26, 588), []);
  });

  it("justifies every line except the last, like CSS justify", () => {
    assert.equal(shouldJustifyBratLine(0, 3), true);
    assert.equal(shouldJustifyBratLine(1, 3), true);
    assert.equal(shouldJustifyBratLine(2, 3), false);
    assert.equal(shouldJustifyBratLine(0, 1), false);
    assert.equal(shouldJustifyBratLine(-1, 3), false);
  });

  it("shrinks the font as the longest line grows", () => {
    assert.ok(bratFontSize(["halo"]) >= bratFontSize(["halo dunia"]));
    assert.ok(bratFontSize(["abcdefghijklmn"]) >= 36);
    assert.ok(bratFontSize(["abcd"]) <= 100);
  });

  it("parses the static and animated answers", () => {
    assert.equal(parseBratChoice("1"), "static");
    assert.equal(parseBratChoice("static"), "static");
    assert.equal(parseBratChoice("2"), "animated");
    assert.equal(parseBratChoice("animated"), "animated");
    assert.equal(parseBratChoice("png"), null);
  });
});
