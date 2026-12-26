import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getCommandPrefix } from "../src/lib/config.js";
import type { ServiceStatusReport } from "../src/lib/service-status.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { buildMenu } from "../src/platform/whatsapp/commands/menu.js";
import { createStatusCommand } from "../src/platform/whatsapp/commands/status.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const ENV_KEYS = ["EVERYONE", "OWNER_NUMBER", "OWNER_NUMBERS"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = originalFetch;
});

function makeMessage(text: string, phone = "628111"): { message: IncomingMessage; sent: string[] } {
  const sent: string[] = [];
  const sock = {
    sendMessage: async (_jid: string, content: { text?: string }) => {
      sent.push(content.text ?? "");
      return {};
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
    name: "Owner",
    text,
    message: { key: { id: "msg-1" }, messageTimestamp: Math.floor(Date.now() / 1000) },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

function sampleReport(): ServiceStatusReport {
  return {
    device: {
      label: "Laptop/PC Windows",
      hostname: "PC-UJI",
      os: "win32",
      arch: "x64",
      nodeVersion: "v24.1.0",
    },
    openRouter: { kind: "ok", durationMs: 12 },
    openRouterModel: "vendor/model-test",
    gelbooru: { kind: "not-configured" },
    danbooru: { kind: "unauthorized" },
    pixivConfigured: true,
    spotifyConfigured: false,
  };
}

describe("WhatsApp .status command", () => {
  it("registers as an owner-only free command and appears only in the owner menu", () => {
    const command = findCommand("status");
    assert.ok(command);
    assert.equal(command.name, "status");
    assert.equal(command.ownerOnly, true);
    assert.equal(command.free, true);

    const prefix = getCommandPrefix();
    const normalMenu = buildMenu("teman", "member");
    const ownerMenu = buildMenu("teman", "owner", "owner");
    assert.equal(normalMenu.includes(`${prefix}status`), false);
    assert.ok(ownerMenu.includes(`${prefix}status`));
  });

  it("sends the formatted host and service report", async () => {
    let loaded = 0;
    const command = createStatusCommand(async () => {
      loaded += 1;
      return sampleReport();
    });
    const { message, sent } = makeMessage(".status");

    await command.run({ message, args: "", role: "owner" });

    assert.equal(loaded, 1);
    assert.equal(sent.length, 1);
    assert.match(sent[0] ?? "", /^\*Status Yuuri Bot\*/);
    assert.match(sent[0] ?? "", /Perangkat: Laptop\/PC Windows/);
    assert.match(sent[0] ?? "", /OpenRouter: OK \(12 ms\)/);
    assert.match(sent[0] ?? "", /Danbooru: kredensial ditolak/);
  });

  it("rejects non-owners before calling any service probe", async () => {
    process.env.EVERYONE = "true";
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    const { message, sent } = makeMessage(".status", "628999");

    await handleIncoming(message);

    assert.equal(fetched, false);
    assert.match(sent[0] ?? "", /hanya dapat digunakan pemilik bot/);
  });
});
