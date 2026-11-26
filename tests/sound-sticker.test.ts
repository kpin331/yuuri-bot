import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { proto, type WASocket } from "@whiskeysockets/baileys";
import protobuf from "protobufjs/minimal.js";
import { extractStickerAudio, makeAnimatedSticker } from "../src/lib/stickers.js";
import { TOOLS } from "../src/lib/tools.js";
import { relaySoundSticker } from "../src/platform/whatsapp/sound-sticker.js";

it("encodes a three-second sticker and its encrypted Opus attachment in one WhatsApp message", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ss-test-"));
  try {
    const input = join(dir, "clip.mp4");
    const audio = join(dir, "audio.ogg");
    const sticker = join(dir, "visual.webp");
    execFileSync(TOOLS.ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=64x64:r=10",
      "-f", "lavfi", "-i", "sine=frequency=440", "-t", "4", input], { windowsHide: true });
    await extractStickerAudio(input, audio);
    await makeAnimatedSticker(input, sticker);
    const sound = await readFile(audio);
    const visual = await readFile(sticker);
    assert.ok(sound.includes(Buffer.from("OpusHead")));
    assert.ok(visual.includes(Buffer.from("ANIM")));
    const duration = Number(execFileSync(TOOLS.ffprobe, ["-v", "error", "-show_entries", "format=duration",
      "-of", "default=nw=1:nk=1", audio], { windowsHide: true }));
    assert.ok(duration >= 3 && duration < 3.05);

    const uploads: string[] = [];
    const sock = {
      user: { id: "1@s.whatsapp.net" },
      waUploadToServer: async (_file: string, { mediaType }: { mediaType: string }) => {
        uploads.push(mediaType);
        return { mediaUrl: "https://example.invalid/" + mediaType, directPath: "/" + mediaType };
      },
      relayMessage: async (_jid: string, message: proto.IMessage) => {
        const wire = protobuf.Reader.create(proto.Message.encode(message).finish());
        assert.equal(wire.uint32(), (26 << 3) | 2);
        const fields = protobuf.Reader.create(wire.bytes());
        assert.equal(wire.pos, wire.len);
        let attached: proto.Message.IAudioMessage | undefined;
        while (fields.pos < fields.len) {
          const tag = fields.uint32();
          if (tag >>> 3 === 26) attached = proto.Message.AudioMessage.decode(fields.bytes());
          else fields.skipType(tag & 7);
        }
        assert.equal(attached?.directPath, "/audio");
        assert.equal(attached?.mediaKey?.length, 32);
        assert.equal(message.stickerMessage?.isAnimated, true);
        return "sent";
      },
    };
    const id = await relaySoundSticker({ sock: sock as unknown as WASocket, jid: "2@s.whatsapp.net" }, visual, sound);
    assert.equal(id, "sent");
    assert.deepEqual(uploads.sort(), ["audio", "sticker"]);
    assert.equal(proto.Message.StickerMessage.encode({}).finish().length, 0);
    await assert.rejects(extractStickerAudio(sticker, audio), /tidak punya suara/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
