import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { burikPhotoArgs, burikVideo, burikVideoArgs } from "../src/lib/burik.js";
import { exec } from "../src/lib/exec.js";
import { makeTempDir, removeDir } from "../src/lib/temp.js";
import { TOOLS } from "../src/lib/tools.js";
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

  it("keeps the low bitrate and QCIF frame size in a fast-start MP4", () => {
    const args = burikVideoArgs("in.mp4", "out.mp4");

    assert.equal(valueAfter(args, "-b:v"), "64k");
    assert.equal(valueAfter(args, "-movflags"), "+faststart");
    assert.equal(valueAfter(args, "-f"), "mp4");
    assert.equal(
      valueAfter(args, "-vf"),
      "scale=176:144:force_original_aspect_ratio=decrease:flags=area,pad=176:144:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=10",
    );
    assert.equal(args.at(-1), "out.mp4");
  });
});

for (const hasAudio of [true, false]) {
  it(`encodes a playable burik MP4 ${hasAudio ? "with audio" : "without audio"}`, async () => {
    const dir = await makeTempDir("burik-test");
    try {
      const input = join(dir, "source.mkv");
      const output = join(dir, "burik.mp4");
      const fixture = await exec(TOOLS.ffmpeg, [
        "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=90x160:rate=24",
        ...(hasAudio ? ["-f", "lavfi", "-i", "sine", "-c:a", "pcm_s16le"] : []),
        "-t", "1", "-c:v", "mpeg4", input,
      ]);
      assert.equal(fixture.code, 0, fixture.stderr);
      await burikVideo(input, output);

      const probe = await exec(TOOLS.ffprobe, [
        "-v", "error", "-count_frames", "-show_entries",
        "format_tags=major_brand:stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,nb_read_frames",
        "-of", "json", output,
      ]);
      assert.equal(probe.code, 0, probe.stderr);
      const { streams: [video, audio], format } = JSON.parse(probe.stdout);
      assert.match(format.tags.major_brand, /^(?:iso|mp4)/);
      assert.equal(video.codec_name, "h264");
      assert.match(video.profile, /Baseline/);
      assert.equal(video.pix_fmt, "yuv420p");
      assert.deepEqual([video.width, video.height, video.r_frame_rate], [176, 144, "10/1"]);
      assert.equal(Number(video.nb_read_frames), 10);
      assert.equal(audio?.codec_name, hasAudio ? "aac" : undefined);
    } finally {
      await removeDir(dir);
    }
  });
}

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
