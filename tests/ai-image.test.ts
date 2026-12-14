import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  classifyAiImage,
  classifyAiImageWithCache,
  clearAiImageCache,
  detectAiImageMetadata,
  filterAiImageCandidates,
  sniffImageMime,
} from "../src/lib/ai-image.js";
import { isAiImageFilterEnabled } from "../src/lib/config.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const savedEnv = {
  gemini: process.env.GEMINI_API,
  openrouter: process.env.OPENROUTER_API,
  geminiModel: process.env.GEMINI_MODEL,
  filterModel: process.env.AI_IMAGE_FILTER_MODEL,
  filter: process.env.AI_IMAGE_FILTER,
};

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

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

function geminiVerdict(verdict: string): Response {
  return jsonResponse({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ verdict, reason: "uji" }) }] } }],
  });
}

beforeEach(() => {
  clearAiImageCache();
  delete process.env.GEMINI_API;
  delete process.env.OPENROUTER_API;
  delete process.env.GEMINI_MODEL;
  delete process.env.AI_IMAGE_FILTER_MODEL;
  delete process.env.AI_IMAGE_FILTER;
});

afterEach(() => {
  restoreEnv("GEMINI_API", savedEnv.gemini);
  restoreEnv("OPENROUTER_API", savedEnv.openrouter);
  restoreEnv("GEMINI_MODEL", savedEnv.geminiModel);
  restoreEnv("AI_IMAGE_FILTER_MODEL", savedEnv.filterModel);
  restoreEnv("AI_IMAGE_FILTER", savedEnv.filter);
  clearAiImageCache();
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

describe("AI image provider chain", () => {
  it("uses Gemini first", async () => {
    process.env.GEMINI_API = "gemini-key";
    const calls: string[] = [];
    const fakeFetch = (async (input: unknown) => {
      calls.push(String(input));
      return geminiVerdict("human");
    }) as typeof fetch;

    const result = await classifyAiImage(Buffer.from("image"), "image/png", fakeFetch);

    assert.equal(result?.provider, "Gemini");
    assert.equal(result?.verdict, "human");
    assert.equal(calls.length, 1);
    assert.match(calls[0] ?? "", /generativelanguage\.googleapis\.com/);
  });

  it("falls back to Nemotron when Gemini is rate limited", async () => {
    process.env.GEMINI_API = "gemini-key";
    process.env.OPENROUTER_API = "openrouter-key";
    const calls: string[] = [];
    const fakeFetch = (async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("generativelanguage")) return new Response("quota", { status: 429 });
      return jsonResponse({
        choices: [{ message: { content: '{"verdict":"ai","reason":"tangan tidak wajar"}' } }],
      });
    }) as typeof fetch;

    const result = await classifyAiImage(Buffer.from("image"), "image/png", fakeFetch);

    assert.equal(result?.provider, "Nemotron");
    assert.equal(result?.verdict, "ai");
    assert.equal(result?.reason, "tangan tidak wajar");
    assert.equal(calls.length, 2);
    assert.match(calls[1] ?? "", /openrouter\.ai/);
  });

  it("returns null when both providers fail", async () => {
    process.env.GEMINI_API = "gemini-key";
    process.env.OPENROUTER_API = "openrouter-key";
    const fakeFetch = (async () => new Response("down", { status: 503 })) as typeof fetch;

    assert.equal(await classifyAiImage(Buffer.from("image"), "image/png", fakeFetch), null);
  });

  it("returns null when no provider is configured", async () => {
    assert.equal(await classifyAiImage(Buffer.from("image"), "image/png"), null);
  });

  it("caches a verdict for the same image key", async () => {
    process.env.GEMINI_API = "gemini-key";
    let calls = 0;
    const fakeFetch = (async () => {
      calls += 1;
      return geminiVerdict("human");
    }) as typeof fetch;

    const first = await classifyAiImageWithCache("pinterest:1", Buffer.from("image"), "image/png", fakeFetch);
    const second = await classifyAiImageWithCache("pinterest:1", Buffer.from("image"), "image/png", fakeFetch);

    assert.deepEqual(second, first);
    assert.equal(calls, 1);
  });

  it("enables the filter by default and honors the off switch", () => {
    assert.equal(isAiImageFilterEnabled(), true);
    process.env.AI_IMAGE_FILTER = "off";
    assert.equal(isAiImageFilterEnabled(), false);
    process.env.AI_IMAGE_FILTER = "on";
    assert.equal(isAiImageFilterEnabled(), true);
  });
});

describe("AI image candidate filter", () => {
  it("rejects metadata signals before calling a vision model", async () => {
    process.env.GEMINI_API = "gemini-key";
    let calls = 0;
    const fakeFetch = (async () => {
      calls += 1;
      return geminiVerdict("human");
    }) as typeof fetch;

    const result = await filterAiImageCandidates([
      {
        key: "ai-parameters",
        buffer: pngWithText("parameters", "Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: 1"),
        value: "ai-parameters",
      },
      {
        key: "clean",
        buffer: pngWithText("Software", "Adobe Photoshop"),
        value: "clean",
      },
      {
        key: "ai-comment",
        buffer: pngWithText("Comment", "Made with Midjourney"),
        value: "ai-comment",
      },
    ], { limit: 3, concurrency: 2, fetchImpl: fakeFetch });

    assert.deepEqual(result.kept.map((item) => item.value), ["clean"]);
    assert.equal(result.rejectedMetadata, 2);
    assert.equal(result.rejectedVision, 0);
    assert.equal(result.kept[0]?.classification?.verdict, "human");
    assert.equal(result.kept[0]?.degraded, false);
    assert.equal(result.degraded, false);
    assert.equal(calls, 1);
  });

  it("rejects a candidate when the vision model says it is AI", async () => {
    process.env.GEMINI_API = "gemini-key";
    const fakeFetch = (async () => geminiVerdict("ai")) as typeof fetch;

    const result = await filterAiImageCandidates([
      { key: "clean", buffer: pngWithText("Software", "Adobe Photoshop"), value: "clean" },
    ], { limit: 4, fetchImpl: fakeFetch });

    assert.equal(result.kept.length, 0);
    assert.equal(result.rejectedMetadata, 0);
    assert.equal(result.rejectedVision, 1);
    assert.equal(result.degraded, false);
  });

  it("keeps metadata-clean images when both providers are unavailable", async () => {
    const result = await filterAiImageCandidates([
      { key: "clean", buffer: pngWithText("Software", "Adobe Photoshop"), value: "clean" },
      { key: "ai", buffer: pngWithText("Comment", "Made with Midjourney"), value: "ai" },
    ], { limit: 4 });

    assert.deepEqual(result.kept.map((item) => item.value), ["clean"]);
    assert.equal(result.kept[0]?.degraded, true);
    assert.equal(result.degraded, true);
    assert.equal(result.rejectedMetadata, 1);
  });

  it("bypasses metadata and vision when the filter is off", async () => {
    process.env.AI_IMAGE_FILTER = "off";
    const result = await filterAiImageCandidates([
      { key: "ai", buffer: pngWithText("Comment", "Made with Midjourney"), value: "ai" },
    ], { limit: 4 });

    assert.deepEqual(result.kept.map((item) => item.value), ["ai"]);
    assert.equal(result.rejectedMetadata, 0);
    assert.equal(result.degraded, false);
  });
});
