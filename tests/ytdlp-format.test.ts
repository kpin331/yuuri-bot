import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AUDIO_FORMAT_SELECTOR,
  chooseVideoHeight,
  DEFAULT_VIDEO_HEIGHT,
  fallbackVideoHeight,
  videoFormatSelector,
} from "../src/lib/ytdlp-format.js";

const MAX_BYTES = 200 * 1024 * 1024;

function infoWith(formats: unknown[], duration?: number): string {
  return JSON.stringify({ duration, formats });
}

describe("yt-dlp format selectors", () => {
  it("prefers h264 mp4 video and aac audio under the height cap", () => {
    const selector = videoFormatSelector(DEFAULT_VIDEO_HEIGHT);
    assert.match(selector, /bv\*\[height<=720\]\[vcodec\^=avc1\]\[ext=mp4\]\+ba\[acodec\^=mp4a\]/);
    assert.match(selector, /b\[height<=720\]\[ext=mp4\]/);
    assert.ok(selector.endsWith("/bv*+ba/b"));
  });

  it("keeps the codec preference without a height cap", () => {
    const selector = videoFormatSelector(null);
    assert.doesNotMatch(selector, /height<=/);
    assert.match(selector, /bv\*\[vcodec\^=avc1\]\[ext=mp4\]\+ba\[acodec\^=mp4a\]/);
    assert.ok(selector.endsWith("/bv*+ba/b"));
  });

  it("prefers m4a audio so the track does not need converting", () => {
    assert.equal(AUDIO_FORMAT_SELECTOR, "ba[ext=m4a][acodec^=mp4a]/ba[acodec^=mp4a]/ba");
  });
});

describe("chooseVideoHeight", () => {
  const formats = [
    { height: 1080, vcodec: "avc1.640028", acodec: "none", ext: "mp4", filesize: 40_000_000 },
    { height: 720, vcodec: "avc1.4d401f", acodec: "none", ext: "mp4", filesize: 185_000_000 },
    { height: 480, vcodec: "avc1.4d401e", acodec: "none", ext: "mp4", filesize: 60_000_000 },
    { vcodec: "none", acodec: "mp4a.40.2", ext: "m4a", filesize: 10_000_000 },
  ];

  it("steps down when the preferred height would exceed the upload limit", () => {
    assert.equal(chooseVideoHeight({ infoJson: infoWith(formats, 600), preferredHeight: 720, maxBytes: MAX_BYTES }), 480);
  });

  it("keeps the preferred height when it fits", () => {
    assert.equal(chooseVideoHeight({ infoJson: infoWith(formats, 600), preferredHeight: 720, maxBytes: 800_000_000 }), 720);
    assert.equal(chooseVideoHeight({ infoJson: infoWith(formats, 600), preferredHeight: 1080, maxBytes: MAX_BYTES }), 1080);
  });

  it("estimates sizes from bitrate and duration when filesize is missing", () => {
    const byBitrate = [
      { height: 720, vcodec: "avc1.4d401f", acodec: "none", ext: "mp4", tbr: 3000 },
      { height: 480, vcodec: "avc1.4d401e", acodec: "none", ext: "mp4", tbr: 1200 },
      { vcodec: "none", acodec: "mp4a.40.2", ext: "m4a", abr: 128 },
    ];
    assert.equal(
      chooseVideoHeight({ infoJson: infoWith(byBitrate, 600), preferredHeight: 720, maxBytes: MAX_BYTES }),
      480,
    );
  });

  it("uses a duration estimate when no probe info is available", () => {
    assert.equal(chooseVideoHeight({ preferredHeight: 720, duration: 900, maxBytes: MAX_BYTES }), 480);
    assert.equal(chooseVideoHeight({ preferredHeight: 720, duration: 60, maxBytes: MAX_BYTES }), 720);
    assert.equal(chooseVideoHeight({ preferredHeight: 720, maxBytes: MAX_BYTES }), 720);
  });

  it("keeps the preferred height on unreadable or sizeless metadata", () => {
    assert.equal(chooseVideoHeight({ infoJson: "{bad json", preferredHeight: 720, maxBytes: MAX_BYTES }), 720);
    assert.equal(
      chooseVideoHeight({
        infoJson: infoWith([{ height: 720, vcodec: "avc1", acodec: "none", ext: "mp4" }]),
        preferredHeight: 720,
        maxBytes: MAX_BYTES,
      }),
      720,
    );
  });
});

describe("fallbackVideoHeight", () => {
  it("drops to the next lower tier after an oversized download", () => {
    assert.equal(fallbackVideoHeight(1080), 480);
    assert.equal(fallbackVideoHeight(720), 480);
    assert.equal(fallbackVideoHeight(480), 360);
    assert.equal(fallbackVideoHeight(360), 240);
    assert.equal(fallbackVideoHeight(240), 144);
  });
});
