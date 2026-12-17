import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mediaDownloadArgs } from "../src/lib/youtube.js";

describe("yt-dlp media download arguments", () => {
  it("downloads from the saved info JSON without a URL argument", () => {
    const args = mediaDownloadArgs(
      ["-f", "bv*+ba"],
      "media.%(ext)s",
      { url: "https://example.test/watch?v=abc", infoJsonPath: "media.info.json" },
    );

    const infoIndex = args.indexOf("--load-info-json");
    assert.ok(infoIndex >= 0);
    assert.equal(args[infoIndex + 1], "media.info.json");
    assert.ok(!args.includes("https://example.test/watch?v=abc"));
    assert.equal(args[args.length - 1], "media.%(ext)s");
  });

  it("passes the URL and skips info JSON when no probe data is available", () => {
    const args = mediaDownloadArgs(
      ["-f", "bv*+ba"],
      "media.%(ext)s",
      { url: "https://example.test/watch?v=abc" },
    );

    assert.ok(!args.includes("--load-info-json"));
    assert.equal(args[args.length - 1], "https://example.test/watch?v=abc");
  });
});
