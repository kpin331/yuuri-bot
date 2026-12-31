import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setAiProvider } from "../src/lib/ai-provider.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { generateGeminiReply, GeminiChatError, geminiChatErrorMessage } from "../src/lib/gemini-chat.js";

const original = {
  geminiApi: process.env.GEMINI_API,
  geminiModel: process.env.GEMINI_MODEL,
  openRouterApi: process.env.OPENROUTER_API,
  openRouterModel: process.env.OPENROUTER_MODEL,
  aiProvider: process.env.AI_PROVIDER,
  fetch: globalThis.fetch,
};

function geminiResponse(payload: unknown): Response {
  return Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
  });
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  delete process.env.AI_PROVIDER;
  process.env.GEMINI_API = "test-secret";
  delete process.env.GEMINI_MODEL;
  process.env.OPENROUTER_API = "router-secret";
  delete process.env.OPENROUTER_MODEL;
  setAiProvider("gemini");
});

afterEach(() => {
  closeDatabase();
  for (const [key, value] of Object.entries({
    GEMINI_API: original.geminiApi,
    GEMINI_MODEL: original.geminiModel,
    OPENROUTER_API: original.openRouterApi,
    OPENROUTER_MODEL: original.openRouterModel,
    AI_PROVIDER: original.aiProvider,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = original.fetch;
});

describe("Gemini provider", () => {
  it("sends persona, images, stickers, and history to the Gemini endpoint", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (input, init) => {
      requests.push({ url: String(input), init });
      const reply = requests.length === 1
        ? { reply: "halo", stickerName: "senyum" }
        : { reply: "lanjut", stickerName: "" };
      return geminiResponse(reply);
    }) as typeof fetch;

    const first = await generateGeminiReply(
      "whatsapp",
      "gemini-test-user",
      "lihat",
      "room",
      false,
      [{ name: "senyum", description: "tersenyum" }],
      "Rani",
      { mimeType: "image/png", data: Uint8Array.of(1) },
    );
    assert.deepEqual(first, { text: "halo", stickerName: "senyum" });
    assert.equal(
      requests[0]?.url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    );
    const headers = new Headers(requests[0]?.init?.headers);
    assert.equal(headers.get("x-goog-api-key"), "test-secret");
    assert.equal(headers.get("authorization"), null);

    const body = JSON.parse(String(requests[0]?.init?.body)) as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }>;
      generationConfig: {
        responseMimeType: string;
        responseSchema: { properties: Record<string, unknown>; required: string[] };
      };
    };
    assert.match(body.systemInstruction.parts[0]?.text ?? "", /Persona aktif[\s\S]*Rani/);
    assert.match(body.systemInstruction.parts[0]?.text ?? "", /Lawan bicaramu bukan pemilik bot/);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.deepEqual(body.generationConfig.responseSchema.required, ["reply", "stickerName"]);
    const stickerSchema = body.generationConfig.responseSchema.properties.stickerName as { enum?: string[] };
    assert.deepEqual(stickerSchema.enum, ["none", "senyum"]);
    assert.deepEqual(body.contents[0]?.parts, [
      { text: "lihat" },
      { inlineData: { mimeType: "image/png", data: "AQ==" } },
    ]);

    const second = await generateGeminiReply("whatsapp", "gemini-test-user", "lanjut", "room");
    assert.deepEqual(second, { text: "lanjut", stickerName: null });
    const secondBody = JSON.parse(String(requests[1]?.init?.body)) as typeof body;
    assert.deepEqual(secondBody.contents.map((item) => item.role), ["user", "model", "user"]);
  });

  it("runs stateless Gemini Q&A without persona or stickers", async () => {
    const bodies: Array<{
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text?: string }> }>;
      generationConfig: { responseSchema: { properties: Record<string, unknown>; required: string[] } };
    }> = [];
    globalThis.fetch = (async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
      return geminiResponse({ reply: "jawaban" });
    }) as typeof fetch;

    const options = { mode: "qa" as const };
    const reply = await generateGeminiReply(
      "whatsapp",
      "gemini-qa-user",
      "halo",
      "room",
      true,
      [{ name: "senyum", description: "tersenyum" }],
      "Rani",
      undefined,
      options,
    );
    assert.deepEqual(reply, { text: "jawaban", stickerName: null });
    await generateGeminiReply("whatsapp", "gemini-qa-user", "lanjut", "room", false, [], "", undefined, options);

    assert.equal(bodies.length, 2);
    for (const body of bodies) {
      assert.match(body.systemInstruction.parts[0]?.text ?? "", /Jawab pertanyaan pengguna secara langsung/);
      assert.doesNotMatch(
        body.systemInstruction.parts[0]?.text ?? "",
        /Persona aktif|Stiker yang boleh dipilih|senyum|Rani|Lawan bicaramu/,
      );
      assert.deepEqual(body.contents.map((item) => item.role), ["user"]);
      assert.deepEqual(body.generationConfig.responseSchema.required, ["reply"]);
      assert.deepEqual(Object.keys(body.generationConfig.responseSchema.properties), ["reply"]);
    }
    assert.equal(bodies[1]?.contents[0]?.parts[0]?.text, "lanjut");
  });

  it("maps Gemini quota, provider details, timeouts, and malformed replies", async () => {
    globalThis.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(generateGeminiReply("whatsapp", "gemini-quota", "hai"), (error: unknown) => {
      assert.ok(error instanceof GeminiChatError);
      assert.equal(error.kind, "quota");
      assert.equal(geminiChatErrorMessage(error), "Batas penggunaan Gemini sedang tercapai. Coba lagi nanti.");
      return true;
    });

    globalThis.fetch = async () => Response.json(
      { error: { message: "API key test-secret not valid", code: 400 } },
      { status: 400 },
    );
    await assert.rejects(generateGeminiReply("whatsapp", "gemini-error", "hai"), (error: unknown) => {
      assert.ok(error instanceof GeminiChatError);
      assert.equal(error.kind, "unavailable");
      assert.equal(geminiChatErrorMessage(error), "AI tidak menjawab. ERR: (API key [redacted] not valid)");
      return true;
    });

    globalThis.fetch = async () => {
      throw new DOMException("timeout", "TimeoutError");
    };
    await assert.rejects(generateGeminiReply("whatsapp", "gemini-timeout", "hai"), (error: unknown) =>
      geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (timeout)");

    globalThis.fetch = async () => geminiResponse(null);
    await assert.rejects(generateGeminiReply("whatsapp", "gemini-invalid", "hai"), (error: unknown) =>
      geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (balasan provider tidak valid)");
  });

  it("switches provider on the next request without restarting", async () => {
    const urls: string[] = [];
    globalThis.fetch = async (input) => {
      urls.push(String(input));
      if (String(input).includes("generativelanguage.googleapis.com")) return geminiResponse({ reply: "dari gemini" });
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ reply: "dari router", stickerName: "" }) } }],
      });
    };

    assert.equal((await generateGeminiReply("whatsapp", "switch-user", "hai")).text, "dari gemini");
    setAiProvider("openrouter");
    assert.equal((await generateGeminiReply("whatsapp", "switch-user", "hai")).text, "dari router");
    assert.match(urls[0] ?? "", /generativelanguage\.googleapis\.com/);
    assert.equal(urls[1], "https://openrouter.ai/api/v1/chat/completions");
  });
});
