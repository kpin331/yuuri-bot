import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import sharp from "sharp";
import { fetchPlayThumbnail, PLAY_COVER_SIZE, squarePlayCover } from "../src/lib/play-thumbnail.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("play thumbnail", () => {
  it("loads a supported image and keeps its file extension", async () => {
    globalThis.fetch = (async () => new Response(Buffer.from([1, 2, 3]), {
      status: 200,
      headers: { "content-type": "image/jpeg", "content-length": "3" },
    })) as typeof fetch;

    const thumbnail = await fetchPlayThumbnail("https://img.test/video.jpg");
    assert.deepEqual(thumbnail, { data: Buffer.from([1, 2, 3]), fileName: "thumbnail.jpg" });
  });

  it("rejects unsupported schemes and non-image responses", async () => {
    globalThis.fetch = (async () => new Response("not an image", {
      status: 200,
      headers: { "content-type": "text/plain" },
    })) as typeof fetch;

    assert.equal(await fetchPlayThumbnail("file:///etc/passwd"), null);
    assert.equal(await fetchPlayThumbnail("https://img.test/video"), null);
  });

  it("crops a wide cover to a centered 720x720 square", async () => {
    const center = await sharp({
      create: { width: 500, height: 500, channels: 3, background: { r: 0, g: 0, b: 255 } },
    }).png().toBuffer();
    const wide = await sharp({
      create: { width: 1000, height: 500, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .composite([{ input: center, left: 250, top: 0 }])
      .png()
      .toBuffer();

    const cropped = await squarePlayCover(wide);
    const meta = await sharp(cropped).metadata();
    assert.equal(meta.width, PLAY_COVER_SIZE);
    assert.equal(meta.height, PLAY_COVER_SIZE);
    assert.equal(meta.format, "jpeg");

    const { data, info } = await sharp(cropped).raw().toBuffer({ resolveWithObject: true });
    for (const x of [10, info.width - 11]) {
      const offset = (Math.floor(info.height / 2) * info.width + x) * info.channels;
      assert.ok(data[offset]! < 50, "red from the side panel should be cropped out");
      assert.ok(data[offset + 2]! > 200, "center cover should remain");
    }
  });
});
