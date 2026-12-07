import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { maybeHandlePlayReply, playStore } from "../src/platform/whatsapp/commands/play.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface Sent {
  jid: string;
  content: { text?: string };
}

function makeMessage(text: string, sent: Sent[]): IncomingMessage {
  return {
    sock: {
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    },
    chatId: "chat-1@s.whatsapp.net",
    isGroup: false,
    senderJid: "62811@s.whatsapp.net",
    senderAlt: null,
    userId: "62811",
    phone: "62811",
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
}

afterEach(() => playStore.clear());

describe("WhatsApp .play selection", () => {
  it("rejects a long media before showing the audio or video prompt", async () => {
    playStore.create({
      chatId: "chat-1@s.whatsapp.net",
      userId: "62811",
      stage: "choose",
      results: [
        {
          index: 1,
          id: "long",
          title: "Long mix",
          url: "https://example.invalid/long",
          duration: 3600,
        },
      ],
    });
    const sent: Sent[] = [];

    const handled = await maybeHandlePlayReply(makeMessage("1", sent));

    assert.equal(handled, true);
    assert.deepEqual(sent.map((item) => item.content.text), ["Durasi terlalu panjang!"]);
    assert.equal(playStore.get("chat-1@s.whatsapp.net", "62811")?.stage, "choose");
  });
});
