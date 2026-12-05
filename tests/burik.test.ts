import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { burikPhotoArgs, burikVideoArgs } from "../src/lib/burik.js";
import { burikCommand } from "../src/platform/whatsapp/commands/burik.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function valueAfter(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

describe("burik ffmpeg settings", () => {
  it("turns a photo into one 176 px JPEG", () => {
    const args = burikPhotoArgs("in.png", "out.jpg");

    assert.equal(
      valueAfter(args, "-vf"),
      "scale=176:176:force_original_aspect_ratio=decrease:flags=area,format=yuvj420p",
    );
    assert.equal(valueAfter(args, "-frames:v"), "1");
    assert.equal(valueAfter(args, "-q:v"), "18");
    assert.ok(args.includes("-an"));
    assert.equal(args.at(-1), "out.jpg");
  });

  it("turns a video into a fast 3GP with H.263 QCIF and AMR audio", () => {
    const args = burikVideoArgs("in.mp4", "out.3gp");

    assert.equal(valueAfter(args, "-c:v"), "h263");
    assert.equal(valueAfter(args, "-b:v"), "64k");
    assert.equal(valueAfter(args, "-motion_est"), "zero");
    assert.equal(valueAfter(args, "-c:a"), "libopencore_amrnb");
    assert.equal(valueAfter(args, "-f"), "3gp");
    assert.equal(
      valueAfter(args, "-vf"),
      "scale=176:144:force_original_aspect_ratio=decrease:flags=area,pad=176:144:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=10",
    );
    assert.equal(args.at(-1), "out.3gp");
  });

  it("uses AAC when the AMR encoder is unavailable", () => {
    const args = burikVideoArgs("in.mp4", "out.3gp", "aac");

    assert.equal(valueAfter(args, "-c:a"), "aac");
    assert.equal(args.includes("libopencore_amrnb"), false);
    assert.equal(valueAfter(args, "-f"), "3gp");
  });
});

function makeMessage(sock: object): IncomingMessage {
  return {
    sock,
    chatId: "111@s.whatsapp.net",
    isGroup: false,
    senderJid: "222@s.whatsapp.net",
    senderAlt: null,
    userId: "222",
    phone: "222",
    name: "Tester",
    text: ".burik",
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
}

describe("whatsapp burik", () => {
  it("asks for a photo or video when the message has no media", async () => {
    const sent: { text?: string }[] = [];
    const sock = {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        sent.push(content);
        return {};
      },
    };

    await burikCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.match(sent[0]?.text ?? "", /Balas foto atau video dengan \.burik/);
  });
});
