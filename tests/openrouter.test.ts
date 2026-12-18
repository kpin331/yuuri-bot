import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { generateGeminiReply, geminiChatErrorMessage, resetGeminiHistory } from "../src/lib/gemini-chat.js";

const fetchBefore = globalThis.fetch;
const envBefore = { ...process.env };

beforeEach(() => {
  process.env.OPENROUTER_API = "test-key";
  delete process.env.OPENROUTER_MODEL;
});
afterEach(() => {
  for (const key of ["OPENROUTER_API", "OPENROUTER_MODEL"]) {
    if (envBefore[key] === undefined) delete process.env[key];
    else process.env[key] = envBefore[key];
  }
  globalThis.fetch = fetchBefore;
});

it("sends images, persona and conversation history to free Nemotron", async () => {
  const requests: Array<{ model: string; messages: Array<{ role: string; content: unknown }> }> = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ choices: [{ message: { content: '{"reply":"halo","stickerName":"senyum"}' } }] });
  };
  const chat = (text: string) => generateGeminiReply("whatsapp", "router-test", text, "room");
  const reply = await generateGeminiReply("whatsapp", "router-test", "lihat", "room", false,
    [{ name: "senyum", description: "tersenyum" }], "Rani", { mimeType: "image/png", data: Uint8Array.of(1) });
  assert.deepEqual(reply, { text: "halo", stickerName: "senyum" });
  assert.equal(requests[0]?.model, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
  assert.match(String(requests[0]?.messages[0]?.content), /Persona aktif[\s\S]*Rani/);
  assert.deepEqual(requests[0]?.messages[1]?.content, [
    { type: "text", text: "lihat" }, { type: "image_url", image_url: { url: "data:image/png;base64,AQ==" } },
  ]);
  assert.equal((await chat("lanjut")).stickerName, null);
  assert.deepEqual(requests[1]?.messages.map(m => m.role), ["system", "user", "assistant", "user"]);
  await resetGeminiHistory("private", "whatsapp", "router-test", "room");
  await chat("baru");
  assert.equal(requests[2]?.messages.length, 2);
});

it("runs stateless Q&A without persona or stickers", async () => {
  const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
    return Response.json({ choices: [{ message: { content: '{"reply":"jawaban","stickerName":"senyum"}' } }] });
  };
  const options = { mode: "qa" as const };
  const reply = await generateGeminiReply(
    "whatsapp",
    "qa-router-test",
    "halo",
    "room",
    true,
    [{ name: "senyum", description: "tersenyum" }],
    "Rani",
    undefined,
    options,
  );
  assert.deepEqual(reply, { text: "jawaban", stickerName: null });
  await generateGeminiReply("whatsapp", "qa-router-test", "lanjut", "room", false, [], "", undefined, options);

  assert.equal(bodies.length, 2);
  for (const body of bodies) {
    assert.deepEqual(body.messages.map((item) => item.role), ["system", "user"]);
    assert.match(body.messages[0]?.content ?? "", /Jawab pertanyaan pengguna secara langsung/);
    assert.doesNotMatch(body.messages[0]?.content ?? "", /Persona aktif|Stiker yang boleh dipilih|senyum|Rani|Lawan bicaramu/);
  }
  assert.equal(String(bodies[1]?.messages[1]?.content), "lanjut");
});

it("handles missing keys, quota, timeout, network and malformed replies", async () => {
  const chat = () => generateGeminiReply("telegram", "router-error", "hai");
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(null, { status: 429 }); };
  delete process.env.OPENROUTER_API;
  await assert.rejects(chat(), { kind: "not-configured" });
  assert.equal(calls, 0);
  process.env.OPENROUTER_API = "test-key";
  await assert.rejects(chat(), error => geminiChatErrorMessage(error).includes("OpenRouter"));
  assert.equal(calls, 1);
  globalThis.fetch = async () => { throw new DOMException("timeout", "TimeoutError"); };
  await assert.rejects(chat(), error => geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (timeout)");
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(chat(), error => geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (koneksi gagal)");
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: "null" } }] });
  await assert.rejects(chat(), error => geminiChatErrorMessage(error) === "AI tidak menjawab. ERR: (balasan provider tidak valid)");
});
