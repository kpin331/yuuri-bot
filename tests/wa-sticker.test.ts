import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { configureRuntime, runtimeOptions } from "../src/lib/runtime.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const originalRuntime = runtimeOptions();
const originalFetch = globalThis.fetch;
const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
  registerOnly: process.env.REGISTER_ONLY,
};

function createStickerMessage(phone: string) {
  const sent: Array<{ text?: string; caption?: string }> = [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    sendMessage: async (_jid: string, content: { text?: string; caption?: string }) => {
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
    text: "",
    message: {
      key: { id: `incoming-${phone}` },
      message: {
        stickerMessage: {
          mimetype: "image/webp",
          fileSha256: Uint8Array.from([1, 2, 3]),
        },
      },
    },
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
  configureRuntime({ ...originalRuntime, dev: false });
});

afterEach(() => {
  closeDatabase();
  configureRuntime(originalRuntime);
  globalThis.fetch = originalFetch;
  if (previous.everyone === undefined) delete process.env.EVERYONE;
  else process.env.EVERYONE = previous.everyone;
  if (previous.owner === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = previous.owner;
  if (previous.admins === undefined) delete process.env.ADMIN_NUMBERS;
  else process.env.ADMIN_NUMBERS = previous.admins;
  if (previous.registerOnly === undefined) delete process.env.REGISTER_ONLY;
  else process.env.REGISTER_ONLY = previous.registerOnly;
});

describe("WhatsApp unknown stickers", () => {
  it("stays silent when the sticker is not in the catalog", async () => {
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      return new Response();
    }) as typeof fetch;
    const { message, sent } = createStickerMessage("628999");

    await handleIncoming(message);

    assert.equal(sent.length, 0);
    assert.equal(fetched, false);
  });
});
