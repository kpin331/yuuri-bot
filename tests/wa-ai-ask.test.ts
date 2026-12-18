import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getQuota } from "../src/core/access.js";
import { closeDatabase, initDatabase, saveStickerCatalogEntry, setCommandState } from "../src/lib/db.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { aiAskCommand } from "../src/platform/whatsapp/commands/ai-ask.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const originalApi = process.env.OPENROUTER_API;
const originalQuota = process.env.DEFAULT_QUOTA;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalApi === undefined) delete process.env.OPENROUTER_API;
  else process.env.OPENROUTER_API = originalApi;
  if (originalQuota === undefined) delete process.env.DEFAULT_QUOTA;
  else process.env.DEFAULT_QUOTA = originalQuota;
  globalThis.fetch = originalFetch;
  closeDatabase();
});

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
});

function makeMessage(text: string): {
  message: IncomingMessage;
  sent: string[];
  contents: Array<{ text?: string; sticker?: unknown }>;
} {
  const sent: string[] = [];
  const contents: Array<{ text?: string; sticker?: unknown }> = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string; sticker?: unknown }) => {
        contents.push(content);
        if (content.text) sent.push(content.text);
        return { key: { id: "aiask" } };
      },
    },
    chatId: "111@s.whatsapp.net",
    isGroup: false,
    senderJid: "222@s.whatsapp.net",
    senderAlt: null,
    userId: "222",
    phone: "222",
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent, contents };
}

function replyResponse(reply: string): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ reply, stickerName: "" }) } }],
  }), { status: 200, headers: { "content-type": "application/json" } });
}

describe("WhatsApp .aiask", () => {
  it("registers the command and its ask alias as free without XP", () => {
    assert.equal(findCommand("aiask")?.name, "aiask");
    assert.equal(findCommand("ask")?.name, "aiask");
    assert.equal(findCommand("aiask")?.free, true);
    assert.equal(findCommand("aiask")?.awardXp, false);
  });

  it("sends the question straight to the AI and spends one quota", async () => {
    process.env.OPENROUTER_API = "test-secret";
    process.env.DEFAULT_QUOTA = "1";
    const bodies: string[] = [];
    globalThis.fetch = (async (_input, init) => {
      bodies.push(String(init?.body));
      return replyResponse("Closure mengikat variabel di sekitarnya.");
    }) as typeof fetch;
    const { message, sent } = makeMessage(".aiask apa itu closure?");

    await aiAskCommand.run({ message, args: "apa itu closure?", role: "member" });

    assert.equal(sent[0], "Closure mengikat variabel di sekitarnya.");
    assert.match(bodies[0] ?? "", /apa itu closure/);
    const body = JSON.parse(bodies[0] ?? "{}") as {
      messages: Array<{ role: string; content: string }>;
    };
    assert.deepEqual(body.messages.map((item) => item.role), ["system", "user"]);
    assert.match(body.messages[0]?.content ?? "", /Jawab pertanyaan pengguna secara langsung/);
    assert.doesNotMatch(body.messages[0]?.content ?? "", /Persona aktif|Stiker yang boleh dipilih|stickerName|Lawan bicaramu/);
    assert.equal(getQuota("whatsapp", "222", "member", "Tester").quotaLeft, 0);
  });

  it("does not remember previous .aiask questions", async () => {
    process.env.OPENROUTER_API = "test-secret";
    process.env.DEFAULT_QUOTA = "2";
    const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    let count = 0;
    globalThis.fetch = (async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
      count += 1;
      return replyResponse(`jawaban-${count}`);
    }) as typeof fetch;

    const first = makeMessage(".aiask pertanyaan pertama");
    await aiAskCommand.run({ message: first.message, args: "pertanyaan pertama", role: "member" });
    const second = makeMessage(".aiask pertanyaan kedua");
    await aiAskCommand.run({ message: second.message, args: "pertanyaan kedua", role: "member" });

    assert.equal(bodies.length, 2);
    for (const body of bodies) {
      assert.deepEqual(body.messages.map((item) => item.role), ["system", "user"]);
    }
    assert.equal(String(bodies[1]?.messages[1]?.content), "pertanyaan kedua");
    assert.doesNotMatch(JSON.stringify(bodies[1]), /pertanyaan pertama|jawaban-1/);
  });

  it("does not offer or send stickers from .aiask", async () => {
    process.env.OPENROUTER_API = "test-secret";
    process.env.DEFAULT_QUOTA = "1";
    saveStickerCatalogEntry({
      platform: "whatsapp",
      stickerId: "sticker-1",
      name: "senyum",
      description: "tersenyum ramah",
      stickerData: Uint8Array.of(1, 2, 3),
    });
    const bodies: string[] = [];
    globalThis.fetch = (async (_input, init) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ reply: "Jawaban polos", stickerName: "senyum" }) } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const { message, sent, contents } = makeMessage(".aiask halo");

    await aiAskCommand.run({ message, args: "halo", role: "member" });

    assert.deepEqual(sent, ["Jawaban polos"]);
    assert.equal(contents.some((content) => content.sticker !== undefined), false);
    assert.doesNotMatch(bodies[0] ?? "", /senyum|tersenyum ramah|Stiker yang boleh dipilih|stickerName/);
  });

  it("asks for a question when the argument is empty", async () => {
    process.env.OPENROUTER_API = "test-secret";
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return replyResponse("tidak dipakai");
    }) as typeof fetch;
    const { message, sent } = makeMessage(".aiask");

    await aiAskCommand.run({ message, args: "  ", role: "member" });

    assert.equal(called, false);
    assert.match(sent[0] ?? "", /\.aiask <pertanyaan>/);
  });

  it("refuses to run while the AI toggle is off", async () => {
    process.env.OPENROUTER_API = "test-secret";
    setCommandState("ai", false, null);
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return replyResponse("tidak dipakai");
    }) as typeof fetch;
    const { message, sent } = makeMessage(".aiask halo");

    await aiAskCommand.run({ message, args: "halo", role: "member" });

    assert.equal(called, false);
    assert.match(sent[0] ?? "", /dinonaktifkan/);
  });

  it("keeps the quota when the provider fails", async () => {
    process.env.OPENROUTER_API = "test-secret";
    process.env.DEFAULT_QUOTA = "1";
    globalThis.fetch = (async () => new Response("boom", { status: 500 })) as typeof fetch;
    const { message, sent } = makeMessage(".aiask halo");
    const originalWrite = process.stderr.write;
    let stderr = "";
    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
      return true;
    }) as typeof process.stderr.write;

    try {
      await aiAskCommand.run({ message, args: "halo", role: "member" });
    } finally {
      process.stderr.write = originalWrite;
    }

    assert.equal(sent[0] ?? "", "AI tidak menjawab. ERR: (boom)");
    assert.equal(getQuota("whatsapp", "222", "member", "Tester").quotaLeft, 1);
    assert.match(stderr, /\[COMMAND ERROR\] whatsapp AI: GeminiChatError: unavailable/);
    assert.match(stderr, /detail=boom/);
  });
});
