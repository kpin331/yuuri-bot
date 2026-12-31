import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getAiProvider, setAiProvider } from "../src/lib/ai-provider.js";
import { closeDatabase, getDb, initDatabase, isCommandEnabled } from "../src/lib/db.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
  registerOnly: process.env.REGISTER_ONLY,
  aiProvider: process.env.AI_PROVIDER,
  geminiApi: process.env.GEMINI_API,
  openRouterApi: process.env.OPENROUTER_API,
};

function makeMessage(text: string, phone: string) {
  const sent: Array<{ text?: string }> = [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    profilePictureUrl: async () => undefined,
    groupMetadata: async () => ({ participants: [] }),
    sendMessage: async (_jid: string, content: { text?: string }) => {
      sent.push(content);
      return { key: { id: `sent-${sent.length}` } };
    },
  };
  const message = {
    sock,
    chatId: `${phone}@s.whatsapp.net`,
    isGroup: false,
    senderJid: `${phone}@s.whatsapp.net`,
    senderAlt: null,
    userId: phone,
    phone,
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  process.env.EVERYONE = "true";
  process.env.OWNER_NUMBER = "628111";
  delete process.env.ADMIN_NUMBERS;
  delete process.env.REGISTER_ONLY;
  delete process.env.AI_PROVIDER;
  process.env.GEMINI_API = "gemini-test-key";
  process.env.OPENROUTER_API = "openrouter-test-key";
});

afterEach(() => {
  closeDatabase();
  for (const [key, value] of Object.entries({
    EVERYONE: previous.everyone,
    OWNER_NUMBER: previous.owner,
    ADMIN_NUMBERS: previous.admins,
    REGISTER_ONLY: previous.registerOnly,
    AI_PROVIDER: previous.aiProvider,
    GEMINI_API: previous.geminiApi,
    OPENROUTER_API: previous.openRouterApi,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("AI provider setting", () => {
  it("defaults to openrouter, falls back to AI_PROVIDER, and lets the stored setting win", () => {
    assert.equal(getAiProvider(), "openrouter");
    process.env.AI_PROVIDER = "gemini";
    assert.equal(getAiProvider(), "gemini");
    process.env.AI_PROVIDER = "unknown";
    assert.equal(getAiProvider(), "openrouter");

    process.env.AI_PROVIDER = "gemini";
    assert.equal(setAiProvider("openrouter"), true);
    assert.equal(getAiProvider(), "openrouter");
    assert.equal(
      getDb()?.prepare("SELECT value FROM bot_settings WHERE name = 'ai_provider'").get()?.value,
      "openrouter",
    );

    assert.equal(setAiProvider("gemini"), true);
    assert.equal(getAiProvider(), "gemini");
  });

  it("refuses to save when storage is not ready", () => {
    closeDatabase();
    assert.equal(setAiProvider("gemini"), false);
    assert.equal(getAiProvider(), "openrouter");
  });
});

describe("WhatsApp !ai set", () => {
  it("lets the owner switch providers and reports missing keys", async () => {
    const toGemini = makeMessage("!ai set gemini", "628111");
    await handleIncoming(toGemini.message);
    assert.match(toGemini.sent[0]?.text ?? "", /Provider AI diubah ke Gemini\./);
    assert.equal(getAiProvider(), "gemini");

    delete process.env.GEMINI_API;
    const missing = makeMessage("!ai set gemini", "628111");
    await handleIncoming(missing.message);
    assert.match(missing.sent[0]?.text ?? "", /GEMINI_API belum diisi/);

    process.env.GEMINI_API = "gemini-test-key";
    const toOpenRouter = makeMessage("!ai set openrouter", "628111");
    await handleIncoming(toOpenRouter.message);
    assert.match(toOpenRouter.sent[0]?.text ?? "", /Provider AI diubah ke OpenRouter\./);
    assert.equal(getAiProvider(), "openrouter");
  });

  it("rejects non-owners and invalid arguments without changing the provider", async () => {
    const member = makeMessage("!ai set gemini", "628999");
    await handleIncoming(member.message);
    assert.match(member.sent[0]?.text ?? "", /Hanya pemilik bot yang dapat mengganti provider AI/);
    assert.equal(getAiProvider(), "openrouter");

    const invalid = makeMessage("!ai set maybe", "628111");
    await handleIncoming(invalid.message);
    assert.match(invalid.sent[0]?.text ?? "", /Provider AI saat ini: OpenRouter\. Format: !ai set gemini\|openrouter\./);
    assert.equal(getAiProvider(), "openrouter");

    const empty = makeMessage("!ai set", "628111");
    await handleIncoming(empty.message);
    assert.match(empty.sent[0]?.text ?? "", /Format: !ai set gemini\|openrouter/);
    assert.equal(getAiProvider(), "openrouter");
  });

  it("keeps !ai on|off working and lets the owner switch while AI replies are off", async () => {
    const off = makeMessage("!ai off", "628111");
    await handleIncoming(off.message);
    assert.equal(isCommandEnabled("ai"), false);

    const set = makeMessage("!ai set gemini", "628111");
    await handleIncoming(set.message);
    assert.match(set.sent[0]?.text ?? "", /Provider AI diubah ke Gemini\./);
    assert.equal(getAiProvider(), "gemini");

    const on = makeMessage("!ai on", "628111");
    await handleIncoming(on.message);
    assert.equal(isCommandEnabled("ai"), true);
  });
});
