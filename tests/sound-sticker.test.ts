import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { proto, type WASocket, type WAMessage } from "@whiskeysockets/baileys";
import protobuf from "protobufjs/minimal.js";
import { makeSoundSticker, makeAnimatedSticker, stickerToMp4 } from "../src/lib/stickers.js";
import { tovidCommand } from "../src/platform/whatsapp/commands/tovid.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";
import { TOOLS } from "../src/lib/tools.js";
import {
  installSoundStickerDecoder,
  relaySoundSticker,
  rememberIncomingSoundSticker,
  stickerAudio,
} from "../src/platform/whatsapp/sound-sticker.js";

function chunks(webp: Buffer, name: string): Buffer[] {
  const found: Buffer[] = [];
  for (let pos = 12; pos + 8 <= webp.length;) {
    const length = webp.readUInt32LE(pos + 4);
    if (webp.toString("ascii", pos, pos + 4) === name) found.push(webp.subarray(pos + 8, pos + 8 + length));
    pos += 8 + length + (length % 2);
  }
  return found;
}

const metadata = { packId: "test", packName: "test", publisher: "test" };

it("reads audio from the native sticker field before the decoder fallback", () => {
  const audioMessage = { mimetype: "audio/ogg; codecs=opus", directPath: "/native-audio" };
  assert.deepEqual(stickerAudio({ audioMessage }), audioMessage);
});

it("compresses high-detail footage to 1 MB at 15 fps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ss-fps-"));
  try {
    const input = join(dir, "noisy.mkv");
    execFileSync(TOOLS.ffmpeg, ["-v", "error", "-f", "lavfi", "-i",
      "testsrc2=s=512x512:r=15,noise=alls=65:allf=t+u", "-f", "lavfi", "-i", "sine",
      "-t", "2", "-c:v", "ffv1", "-c:a", "pcm_s16le", input], { windowsHide: true });
    const { sticker } = await makeSoundSticker(input, join(dir, "sticker.webp"), join(dir, "audio.ogg"), metadata);
    assert.ok(sticker.length <= 1024 * 1024);
    const frames = chunks(sticker, "ANMF");
    assert.equal(frames.length, 30);
    for (const frame of frames) {
      const durationMs = frame.readUIntLE(12, 3);
      assert.ok(durationMs === 66 || durationMs === 67, `frame lasted ${durationMs}ms`);
    }
    const canvas = chunks(sticker, "VP8X")[0]!;
    assert.equal(canvas.readUIntLE(4, 3) + 1, 512);
    assert.equal(canvas.readUIntLE(7, 3) + 1, 512);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const [size, seconds] of [["64x96", 2], ["96x64", 7], ["64x96", 12]] as const) {
it(`stretches ${size} to a square and keeps all ${seconds} seconds of animation and sound`, async () => {
  const dir = await mkdtemp(join(tmpdir(), "ss-test-"));
  try {
    const input = join(dir, "clip.mp4");
    const audio = join(dir, "audio.ogg");
    const sticker = join(dir, "visual.webp");
    execFileSync(TOOLS.ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i",
      `testsrc2=s=${size}:r=10,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=5`,
      "-f", "lavfi", "-i", "sine=frequency=440", "-af", `volume=0:enable='lt(t,${seconds - 0.5})'`,
      "-t", String(seconds), input], { windowsHide: true });
    const { sticker: visual, audio: sound } = await makeSoundSticker(input, sticker, audio, metadata);
    assert.ok(sound.includes(Buffer.from("OpusHead")));
    assert.ok(visual.includes(Buffer.from("ANIM")));
    const duration = Number(execFileSync(TOOLS.ffprobe, ["-v", "error", "-show_entries", "format=duration",
      "-of", "default=nw=1:nk=1", audio], { windowsHide: true }));
    assert.ok(Math.abs(duration - seconds) < 0.05);
    const tail = execFileSync(TOOLS.ffmpeg, ["-loglevel", "error", "-ss", String(seconds - 0.25),
      "-i", audio, "-f", "s16le", "pipe:1"], { windowsHide: true });
    assert.ok(tail.some(byte => byte > 0));
    const frames = chunks(visual, "ANMF");
    const animationMs = frames.reduce((total, frame) => total + frame.readUIntLE(12, 3), 0);
    assert.ok(Math.abs(animationMs - seconds * 1000) < 210, `animation lasted ${animationMs}ms`);
    const canvas = chunks(visual, "VP8X")[0]!;
    assert.equal(canvas.readUIntLE(4, 3) + 1, 512);
    assert.equal(canvas.readUIntLE(7, 3) + 1, 512);
    const frame = frames[0]!.subarray(16);
    const header = Buffer.from("RIFF0000WEBP");
    header.writeUInt32LE(frame.length + 4, 4);
    const rgb = execFileSync(TOOLS.ffmpeg, ["-loglevel", "error", "-i", "pipe:0", "-pix_fmt", "rgb24",
      "-f", "rawvideo", "pipe:1"], { input: Buffer.concat([header, frame]), windowsHide: true });
    for (const [x, y] of [[2, 256], [509, 256], [256, 2], [256, 509]]) {
      const offset = (y * 512 + x) * 3;
      assert.ok(rgb.subarray(offset, offset + 3).every(channel => channel > 235));
    }
    const exif = chunks(visual, "EXIF")[0]!;
    assert.equal(exif.readUInt16BE(10), 0x5741);
    const jsonOffset = exif.readUInt32BE(18);
    assert.equal(jsonOffset + exif.readUInt32BE(14), exif.length);
    assert.equal(JSON.parse(exif.subarray(jsonOffset).toString())["sound-sha256"],
      createHash("sha256").update(sound).digest("base64"));
    if (seconds === 2) {
      const paddedPack = { ...metadata, packName: "x".repeat(500 * 1024) };
      const larger = await makeSoundSticker(input, sticker, audio, paddedPack);
      assert.ok(larger.sticker.length > 500 * 1024 && larger.sticker.length <= 1024 * 1024);
      await assert.rejects(
        makeSoundSticker(input, sticker, audio, { ...metadata, packName: "x".repeat(1024 * 1024) }),
        /Stiker durasi penuh melebihi 1 MB/,
      );
    }
    if (seconds !== 7) return;

    const uploads = new Map<string, Buffer>();
    let quoted: proto.IMessage | undefined;
    const sock = {
      user: { id: "1@s.whatsapp.net" },
      waUploadToServer: async (file: string, { mediaType }: { mediaType: string }) => {
        uploads.set(mediaType, await readFile(file));
        return { mediaUrl: "https://example.invalid/" + mediaType, directPath: "/" + mediaType };
      },
      relayMessage: async (_jid: string, message: proto.IMessage) => {
        installSoundStickerDecoder();
        const encoded = proto.Message.encode(message).finish();
        const decoded = proto.Message.decode(encoded);
        quoted = decoded;
        assert.deepEqual(Buffer.from(stickerAudio(decoded.stickerMessage!)!.fileSha256!), createHash("sha256").update(sound).digest());
        const wire = protobuf.Reader.create(encoded);
        assert.equal(wire.uint32(), (134 << 3) | 2);
        const envelope = protobuf.Reader.create(wire.bytes());
        assert.equal(wire.pos, wire.len);
        assert.equal(envelope.uint32(), 10);
        const inner = protobuf.Reader.create(envelope.bytes());
        assert.equal(inner.uint32(), (26 << 3) | 2);
        const fields = protobuf.Reader.create(inner.bytes());
        let attached: proto.Message.IAudioMessage | undefined;
        let stickerFlag: number | undefined;
        while (fields.pos < fields.len) {
          const tag = fields.uint32();
          if (tag >>> 3 === 26) attached = proto.Message.AudioMessage.decode(fields.bytes());
          else if (tag >>> 3 === 24) stickerFlag = fields.uint32();
          else fields.skipType(tag & 7);
        }
        assert.equal(attached?.directPath, "/audio");
        assert.equal(stickerFlag, 0);
        assert.equal(attached?.mediaKey?.length, 32);
        assert.deepEqual(Buffer.from(attached!.fileSha256!), createHash("sha256").update(sound).digest());
        assert.equal(message.stickerMessage?.isAnimated, true);
        return "sent";
      },
    };
    const id = await relaySoundSticker({ sock: sock as unknown as WASocket, jid: "2@s.whatsapp.net" }, visual, sound);
    assert.equal(id, "sent");
    assert.deepEqual([...uploads.keys()].sort(), ["audio", "sticker"]);
    assert.equal(proto.Message.StickerMessage.encode({}).finish().length, 0);
    const nativeSticker = structuredClone(quoted!.stickerMessage!);
    assert.equal(nativeSticker.audioMessage?.directPath, "/audio");
    assert.equal(stickerAudio(nativeSticker)?.directPath, "/audio");
    const strippedSticker = structuredClone(nativeSticker);
    delete strippedSticker.audioMessage;
    assert.equal(stickerAudio(strippedSticker), undefined);

    const originalFetch = globalThis.fetch;
    const probeStreams = (file: string) => JSON.parse(execFileSync(TOOLS.ffprobe, ["-v", "error",
      "-show_entries", "stream=codec_name,duration", "-of", "json", file],
      { windowsHide: true, encoding: "utf8" })).streams as { codec_name: string; duration: string }[];
    const runTovid = async (chatId: string, quotedId: string, stickerMessage: proto.Message.IStickerMessage) => {
      let result: Buffer | undefined;
      const message = {
        message: { key: { id: "cmd" } },
        quoted: { key: { id: quotedId }, message: { stickerMessage } },
        chatId, sock: {
          sendMessage: async (_jid: string, content: { video?: Buffer; text?: string }) => {
            if (content.text) throw new Error(content.text);
            if (content.video) result = content.video;
          },
        },
      } as unknown as IncomingMessage;
      await tovidCommand.run({ message, args: "", role: "member" });
      assert.ok(result, `expected a video for quoted id ${quotedId}`);
      return result;
    };
    try {
      globalThis.fetch = async url => {
        const data = uploads.get(new URL(String(url)).pathname.slice(1));
        assert.ok(data);
        return new Response(new Uint8Array(data));
      };
      const mp4 = join(dir, "with-sound.mp4");
      await writeFile(mp4, await runTovid("2@s.whatsapp.net", id, strippedSticker));
      const streams = probeStreams(mp4);
      assert.deepEqual(streams.map(stream => stream.codec_name), ["h264", "aac"]);
      assert.ok(streams.every(stream => Math.abs(Number(stream.duration) - seconds) < 0.15));

      rememberIncomingSoundSticker({
        key: { remoteJid: "3@s.whatsapp.net", id: "incoming-sound" },
        message: quoted!,
      } as unknown as WAMessage);
      const incomingFile = join(dir, "incoming.mp4");
      await writeFile(incomingFile, await runTovid("3@s.whatsapp.net", "incoming-sound", strippedSticker));
      assert.deepEqual(probeStreams(incomingFile).map(stream => stream.codec_name), ["h264", "aac"]);

      const silentFile = join(dir, "no-cache.mp4");
      await writeFile(silentFile, await runTovid("2@s.whatsapp.net", "unknown-sticker", strippedSticker));
      assert.deepEqual(probeStreams(silentFile).map(stream => stream.codec_name), ["h264"]);
    } finally {
      globalThis.fetch = originalFetch;
    }

    await makeAnimatedSticker(input, sticker);
    const ordinaryFrames = chunks(await readFile(sticker), "ANMF");
    assert.ok(Math.abs(ordinaryFrames.reduce((sum, frame) => sum + frame.readUIntLE(12, 3), 0) - 3000) < 100);
    const ordinaryMp4 = join(dir, "ordinary.mp4");
    await stickerToMp4(sticker, ordinaryMp4);
    assert.deepEqual(probeStreams(ordinaryMp4).map(stream => stream.codec_name), ["h264"]);
    const silent = join(dir, "silent.mp4");
    execFileSync(TOOLS.ffmpeg, ["-loglevel", "error", "-i", input, "-an", "-c:v", "copy", silent], { windowsHide: true });
    await assert.rejects(makeSoundSticker(silent, sticker, audio, metadata), /tidak punya suara/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
}
