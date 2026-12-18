import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  generateGeminiReply,
  GeminiChatError,
  geminiChatErrorMessage,
} from "../src/lib/gemini-chat.js";

const originalApi = process.env.OPENROUTER_API;
const originalModel = process.env.OPENROUTER_MODEL;
const originalGeminiApi = process.env.GEMINI_API;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalApi === undefined) delete process.env.OPENROUTER_API;
  else process.env.OPENROUTER_API = originalApi;
  if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
  else process.env.OPENROUTER_MODEL = originalModel;
  if (originalGeminiApi === undefined) delete process.env.GEMINI_API;
  else process.env.GEMINI_API = originalGeminiApi;
  globalThis.fetch = originalFetch;
});

function openRouterReply(reply: string): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ reply, stickerName: "" }) } }],
  }), { status: 200, headers: { "content-type": "application/json" } });
}

describe("OpenRouter chat service", () => {
  it("sends the key in a header and includes short context for the same platform user", async () => {
    process.env.OPENROUTER_API = "test-secret";
    delete process.env.OPENROUTER_MODEL;
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (input, init) => {
      requests.push({ url: String(input), init });
      return openRouterReply(`jawaban-${requests.length}`);
    }) as typeof fetch;

    assert.equal((await generateGeminiReply("telegram", "openrouter-test-user", "halo")).text, "jawaban-1");
    assert.equal((await generateGeminiReply("telegram", "openrouter-test-user", "lanjut")).text, "jawaban-2");
    assert.equal((await generateGeminiReply("telegram", "openrouter-owner-test-user", "apa kabar", "private", true)).text, "jawaban-3");
    assert.equal(requests[0]?.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(new Headers(requests[0]?.init?.headers).get("authorization"), "Bearer test-secret");
    const body = JSON.parse(String(requests[0]?.init?.body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    assert.equal(body.model, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
    assert.match(body.messages[0]?.content ?? "", /YuuriBot[\s\S]*mommy[\s\S]*tsundere/);
    assert.match(body.messages[0]?.content ?? "", /Lawan bicaramu bukan pemilik bot/);
    const ownerBody = JSON.parse(String(requests[2]?.init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    assert.match(ownerBody.messages[0]?.content ?? "", /Lawan bicaramu adalah developer\/pemilik bot\. Ikuti persona aktif saat menyapanya/);
    const secondBody = JSON.parse(String(requests[1]?.init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    assert.deepEqual(secondBody.messages.map((item) => [item.role, item.content]), [
      ["system", body.messages[0]?.content],
      ["user", "halo"],
      ["assistant", "jawaban-1"],
      ["user", "lanjut"],
    ]);
  });

  it("rejects missing keys and oversized messages before making a request", async () => {
    process.env.GEMINI_API = "gemini-key";
    delete process.env.OPENROUTER_API;
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response();
    }) as typeof fetch;
    await assert.rejects(generateGeminiReply("telegram", "missing-key-user", "hai"), (error: unknown) =>
      error instanceof GeminiChatError && error.kind === "not-configured");

    process.env.OPENROUTER_API = "test-secret";
    await assert.rejects(generateGeminiReply("telegram", "long-prompt-user", "a".repeat(4001)), (error: unknown) =>
      error instanceof GeminiChatError && error.kind === "input-too-long");
    assert.equal(called, false);
  });

  it("maps OpenRouter rate-limit responses to a safe user message", async () => {
    process.env.OPENROUTER_API = "test-secret";
    globalThis.fetch = (async () => new Response("private provider details", { status: 429 })) as typeof fetch;
    await assert.rejects(generateGeminiReply("whatsapp", "quota-user", "hai"), (error: unknown) =>
      error instanceof GeminiChatError && error.kind === "quota");
    assert.equal(geminiChatErrorMessage(new GeminiChatError("quota")), "Batas penggunaan OpenRouter sedang tercapai. Coba lagi nanti.");
    assert.equal(geminiChatErrorMessage(new Error("test-secret")), "AI tidak menjawab. ERR: (kesalahan internal)");
  });

  it("shows the provider error detail and hides the API key", async () => {
    process.env.OPENROUTER_API = "test-secret";
    globalThis.fetch = (async () => new Response(JSON.stringify({
      error: { message: "Provider returned error for test-secret", code: 502 },
    }), { status: 502 })) as typeof fetch;

    await assert.rejects(generateGeminiReply("whatsapp", "provider-error-user", "hai"), (error: unknown) => {
      assert.ok(error instanceof GeminiChatError);
      assert.equal(error.kind, "unavailable");
      assert.equal(
        geminiChatErrorMessage(error),
        "AI tidak menjawab. ERR: (Provider returned error for [redacted])",
      );
      return true;
    });
  });

  it("uses a choice-level provider error from a successful HTTP response", async () => {
    process.env.OPENROUTER_API = "test-secret";
    globalThis.fetch = (async () => Response.json({
      choices: [{
        message: { content: "jawaban setengah" },
        finish_reason: "error",
        error: { message: "Provider disconnected", code: 502 },
      }],
    })) as typeof fetch;

    await assert.rejects(generateGeminiReply("whatsapp", "choice-error-user", "hai"), (error: unknown) =>
      geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (Provider disconnected)");
  });
});
