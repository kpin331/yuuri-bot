import assert from "node:assert/strict";
import { it } from "node:test";
import { qrCommand } from "../src/platform/whatsapp/commands/qr.js";
import { withProcessingReaction } from "../src/platform/whatsapp/reply.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const key = { remoteJid: "123@g.us", participant: "456@s.whatsapp.net", id: "command" };

function makeMessage(events: string[], rejectSend?: "image" | "reaction"): IncomingMessage {
  return {
    chatId: key.remoteJid,
    message: { key },
    quoted: { key: { ...key, id: "quoted" } },
    sock: {
      sendMessage: async (jid: string, content: { react?: { text: string; key: typeof key }; image?: Buffer }) => {
        assert.equal(jid, key.remoteJid);
        if (content.react) {
          assert.deepEqual(content.react.key, key);
          events.push(content.react.text);
          if (rejectSend === "reaction") throw new Error("reaction unavailable");
        } else {
          events.push(content.image ? "image" : "text");
          if (rejectSend === "image" && content.image) throw new Error("upload failed");
        }
      },
    },
  } as unknown as IncomingMessage;
}

it("replaces the reaction on the command message after the QR upload succeeds or fails", async () => {
  for (const rejectSend of [undefined, "image", "reaction"] as const) {
    const events: string[] = [];
    await qrCommand.run({ message: makeMessage(events, rejectSend), args: "test", role: "member" });
    assert.deepEqual(events, rejectSend === "image" ? ["⌛", "image", "text", "❌"] : ["⌛", "image", "✔️"]);
  }
});

it("marks an unexpected error and lets the command router handle it", async () => {
  const events: string[] = [];
  await assert.rejects(withProcessingReaction(makeMessage(events), async () => {
    throw new Error("worker failed");
  }), /worker failed/);
  assert.deepEqual(events, ["⌛", "❌"]);
});
