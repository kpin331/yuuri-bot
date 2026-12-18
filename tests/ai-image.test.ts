import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  detectAiImageMetadata,
  filterAiImageCandidates,
  sniffImageMime,
} from "../src/lib/ai-image.js";
import { isAiImageFilterEnabled } from "../src/lib/config.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const savedFilter = process.env.AI_IMAGE_FILTER;

function pngWithText(keyword: string, text: string): Buffer {
  const data = Buffer.concat([
    Buffer.from(keyword, "latin1"),
    Buffer.from([0]),
    Buffer.from(text, "latin1"),
  ]);
  const chunk = Buffer.alloc(8);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write("tEXt", 4, "latin1");
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk,
    data,
    Buffer.alloc(4),
    Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]),
  ]);
}

function jpegWithApp1(payload: string): Buffer {
  const bytes = Buffer.from(payload, "latin1");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length + 2);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
    length,
    bytes,
    Buffer.from([0xff, 0xd9]),
  ]);
}

beforeEach(() => {
  delete process.env.AI_IMAGE_FILTER;
});

afterEach(() => {
  if (savedFilter === undefined) delete process.env.AI_IMAGE_FILTER;
  else process.env.AI_IMAGE_FILTER = savedFilter;
});

describe("AI image metadata", () => {
  it("flags Stable Diffusion parameters in a PNG text chunk", () => {
    const result = detectAiImageMetadata(
      pngWithText("parameters", "Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: 123, Model: sd_xl"),
    );

    assert.equal(result.flagged, true);
    assert.ok(result.signals.includes("Stable Diffusion parameters"));
  });

  it("flags a ComfyUI workflow", () => {
    const result = detectAiImageMetadata(
      pngWithText("workflow", '{"class_type":"KSampler","inputs":{}}'),
    );

    assert.equal(result.flagged, true);
    assert.ok(result.signals.includes("ComfyUI workflow"));
  });

  it("flags C2PA trainedAlgorithmicMedia in JPEG XMP", () => {
    const result = detectAiImageMetadata(jpegWithApp1(
      "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</x:xmpmeta>",
    ));

    assert.equal(result.flagged, true);
    assert.ok(result.signals.includes("C2PA trainedAlgorithmicMedia"));
  });

  it("leaves ordinary Photoshop metadata alone", () => {
    const png = detectAiImageMetadata(pngWithText("Software", "Adobe Photoshop 25.0"));
    const jpeg = detectAiImageMetadata(jpegWithApp1("Exif\0\0Software\0Adobe Photoshop\0"));

    assert.equal(png.flagged, false);
    assert.equal(jpeg.flagged, false);
  });

  it("sniffs the image MIME from the file signature", () => {
    assert.equal(sniffImageMime(PNG_SIGNATURE), "image/png");
    assert.equal(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(sniffImageMime(Buffer.from("RIFFxxxxWEBPVP8 ", "latin1")), "image/webp");
    assert.equal(sniffImageMime(Buffer.from("GIF89a", "latin1")), "image/gif");
  });
});

describe("AI image filter", () => {
  it("enables the filter by default and honors the off switch", () => {
    assert.equal(isAiImageFilterEnabled(), true);
    process.env.AI_IMAGE_FILTER = "off";
    assert.equal(isAiImageFilterEnabled(), false);
    process.env.AI_IMAGE_FILTER = "on";
    assert.equal(isAiImageFilterEnabled(), true);
  });

  it("rejects metadata signals and keeps clean images", async () => {
    const result = await filterAiImageCandidates([
      {
        buffer: pngWithText("parameters", "Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: 1"),
        value: "ai-parameters",
      },
      {
        buffer: pngWithText("Software", "Adobe Photoshop"),
        value: "clean",
      },
      {
        buffer: pngWithText("Comment", "Made with Midjourney"),
        value: "ai-comment",
      },
    ], { limit: 3 });

    assert.deepEqual(result.kept.map((item) => item.value), ["clean"]);
    assert.equal(result.rejectedMetadata, 2);
    assert.deepEqual(result.kept[0]?.metadata, { flagged: false, signals: [] });
  });

  it("keeps clean images without calling any network service", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response();
    }) as typeof fetch;

    try {
      const result = await filterAiImageCandidates([
        { buffer: pngWithText("Software", "Adobe Photoshop"), value: "clean" },
      ], { limit: 4 });

      assert.deepEqual(result.kept.map((item) => item.value), ["clean"]);
      assert.equal(result.rejectedMetadata, 0);
      assert.equal(calls, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("bypasses metadata when the filter is off", async () => {
    process.env.AI_IMAGE_FILTER = "off";
    const result = await filterAiImageCandidates([
      { buffer: pngWithText("Comment", "Made with Midjourney"), value: "ai" },
    ], { limit: 4 });

    assert.deepEqual(result.kept.map((item) => item.value), ["ai"]);
    assert.equal(result.rejectedMetadata, 0);
  });
});
