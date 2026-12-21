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

  it("keeps the low bitrate and cursed recipe in a fast-start 3GP", () => {
    const args = burikVideoArgs("in.mp4", "out.3gp");

    assert.equal(valueAfter(args, "-b:v"), "35k");
    assert.equal(valueAfter(args, "-maxrate"), "45k");
    assert.equal(valueAfter(args, "-bufsize"), "70k");
    assert.equal(valueAfter(args, "-g"), "16");
    assert.equal(valueAfter(args, "-preset"), "ultrafast");
    assert.equal(valueAfter(args, "-profile:v"), "baseline");
    assert.equal(valueAfter(args, "-pix_fmt"), "yuv420p");
    assert.equal(valueAfter(args, "-c:v"), "libx264");
    assert.equal(
      valueAfter(args, "-vf"),
      "fps=8,scale=176:144:flags=neighbor,noise=alls=35:allf=t+u,eq=contrast=1.4:saturation=0.55:brightness=-0.04",
    );
    assert.equal(valueAfter(args, "-c:a"), "aac");
    assert.equal(valueAfter(args, "-b:a"), "16k");
    assert.equal(valueAfter(args, "-ar"), "11025");
    assert.equal(valueAfter(args, "-ac"), "1");
    assert.ok(args.includes("0:v:0"));
    assert.ok(args.includes("0:a:0?"));
    assert.equal(valueAfter(args, "-movflags"), "+faststart");
    assert.equal(valueAfter(args, "-f"), "3gp");
    assert.equal(args.at(-1), "out.3gp");
    assert.equal(args.includes("-af"), false);
    assert.equal(args.includes("-bf"), false);
    assert.equal(args.includes("-x264-params"), false);
  });
});

for (const hasAudio of [true, false]) {
  it(`encodes a playable burik 3GP ${hasAudio ? "with audio" : "without audio"}`, async () => {
    const dir = await makeTempDir("burik-test");
    try {
      const input = join(dir, "source.mkv");
      const output = join(dir, "burik.3gp");
      const fixture = await exec(TOOLS.ffmpeg, [
        "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=90x160:rate=24",
        ...(hasAudio ? ["-f", "lavfi", "-i", "sine", "-c:a", "pcm_s16le"] : []),
        "-t", "1", "-c:v", "mpeg4", input,
      ]);
      assert.equal(fixture.code, 0, fixture.stderr);
      await burikVideo(input, output);

      const probe = await exec(TOOLS.ffprobe, [
        "-v", "error", "-count_frames", "-show_entries",
        "format=format_name:format_tags=major_brand:stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,nb_read_frames,sample_rate,channels",
        "-of", "json", output,
      ]);
      assert.equal(probe.code, 0, probe.stderr);
      const { streams: [video, audio], format } = JSON.parse(probe.stdout);
      assert.match(format.format_name, /(?:^|,)3gp(?:,|$)/);
      assert.match(format.tags.major_brand, /^3gp/);
      assert.equal(video.codec_name, "h264");
      assert.match(video.profile, /Baseline/);
      assert.equal(video.pix_fmt, "yuv420p");
      assert.deepEqual([video.width, video.height, video.r_frame_rate], [176, 144, "8/1"]);
      assert.equal(Number(video.nb_read_frames), 8);
      assert.equal(audio?.codec_name, hasAudio ? "aac" : undefined);
      if (hasAudio) {
        assert.deepEqual([audio.sample_rate, audio.channels], ["11025", 1]);
      }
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
