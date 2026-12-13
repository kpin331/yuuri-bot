import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getQuota } from "../src/core/access.js";
import { closeDatabase, initDatabase, setCommandState } from "../src/lib/db.js";
import { consumeStickerExplanation, requestStickerExplanation } from "../src/lib/sticker-catalog.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { aiAskCommand } from "../src/platform/whatsapp/commands/ai-ask.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const originalApi = process.env.GEMINI_API;
const originalQuota = process.env.DEFAULT_QUOTA;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalApi === undefined) delete process.env.GEMINI_API;
  else process.env.GEMINI_API = originalApi;
  if (originalQuota === undefined) delete process.env.DEFAULT_QUOTA;
  else process.env.DEFAULT_QUOTA = originalQuota;
  globalThis.fetch = originalFetch;
  closeDatabase();
});

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
});

function makeMessage(text: string): { message: IncomingMessage; sent: string[] } {
  const sent: string[] = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        sent.push(content.text ?? "");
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
  return { message, sent };
}

function replyResponse(reply: string): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ reply, stickerName: "" }) }] } }],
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
    process.env.GEMINI_API = "test-secret";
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
    assert.equal(getQuota("whatsapp", "222", "member", "Tester").quotaLeft, 0);
  });

  it("asks for a question when the argument is empty", async () => {
    process.env.GEMINI_API = "test-secret";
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
    process.env.GEMINI_API = "test-secret";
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

  it("does not attach a pending sticker explanation to the question", async () => {
    process.env.GEMINI_API = "test-secret";
    requestStickerExplanation("whatsapp", "111@s.whatsapp.net", "222");
    const bodies: string[] = [];
    globalThis.fetch = (async (_input, init) => {
      bodies.push(String(init?.body));
      return replyResponse("Jawaban.");
    }) as typeof fetch;
    const { message } = makeMessage(".aiask halo");

    await aiAskCommand.run({ message, args: "halo", role: "member" });

    assert.doesNotMatch(bodies[0] ?? "", /Konteks: pengguna baru saja menjelaskan/);
    assert.equal(consumeStickerExplanation("whatsapp", "111@s.whatsapp.net", "222"), true);
  });

  it("keeps the quota when the provider fails", async () => {
    process.env.GEMINI_API = "test-secret";
    process.env.DEFAULT_QUOTA = "1";
    globalThis.fetch = (async () => new Response("boom", { status: 500 })) as typeof fetch;
    const { message, sent } = makeMessage(".aiask halo");

    await aiAskCommand.run({ message, args: "halo", role: "member" });

    assert.match(sent[0] ?? "", /AI sedang tidak bisa menjawab/);
    assert.equal(getQuota("whatsapp", "222", "member", "Tester").quotaLeft, 1);
  });
});
