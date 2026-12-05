import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { WASocket } from "@whiskeysockets/baileys";
import {
  MEDIA_SEND_TIMEOUT_MESSAGE,
  isMediaSendTimeout,
  sendImage,
  sendImageAlbum,
  sendText,
  sendVideo,
  type ReplyTarget,
} from "../src/platform/whatsapp/reply.js";

const ENV_KEY = "MEDIA_SEND_TIMEOUT_SECONDS";
let previous: string | undefined;

beforeEach(() => {
  previous = process.env[ENV_KEY];
  process.env[ENV_KEY] = "1";
});

afterEach(() => {
  if (previous === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = previous;
});

interface Content {
  text?: string;
  image?: Buffer;
  video?: Buffer;
  album?: { expectedImageCount: number };
}

type SendMessage = (jid: string, content: Content) => Promise<{ key?: { id?: string } } | undefined>;

function makeTarget(sendMessage: SendMessage): ReplyTarget {
  return {
    sock: { sendMessage } as unknown as WASocket,
    jid: "123@s.whatsapp.net",
  };
}

function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe("WhatsApp media send timeout", () => {
  it("sends the timeout notice once when an image upload hangs", async () => {
    const sent: Content[] = [];
    const target = makeTarget(async (_jid, content) => {
      sent.push(content);
      if (content.image) return never();
      return {};
    });

    await assert.rejects(sendImage(target, Buffer.from("image")), isMediaSendTimeout);

    assert.deepEqual(
      sent.filter((item) => item.text).map((item) => item.text),
      [MEDIA_SEND_TIMEOUT_MESSAGE],
    );
  });

  it("keeps ordinary upload errors on the normal error path", async () => {
    const sent: Content[] = [];
    const target = makeTarget(async (_jid, content) => {
      sent.push(content);
      throw new Error("upload ditolak");
    });

    await assert.rejects(sendVideo(target, Buffer.from("video")), /upload ditolak/);
    assert.equal(sent.some((item) => item.text), false);
  });

  it("aborts a multi-image album after the first timeout", async () => {
    const sent: Content[] = [];
    let imageCalls = 0;
    const target = makeTarget(async (_jid, content) => {
      sent.push(content);
      if (content.album) return { key: { id: "parent" } };
      if (content.image) {
        imageCalls += 1;
        if (imageCalls === 1) return never();
        return { key: { id: `image-${imageCalls}` } };
      }
      return {};
    });

    await assert.rejects(
      sendImageAlbum(target, [{ image: Buffer.from("one") }, { image: Buffer.from("two") }]),
      isMediaSendTimeout,
    );

    assert.equal(imageCalls, 1);
    assert.equal(sent.filter((item) => item.text === MEDIA_SEND_TIMEOUT_MESSAGE).length, 1);
  });

  it("does not put text sends on the media timeout path", async () => {
    const target = makeTarget(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      return {};
    });

    await sendText(target, "halo");
  });
});
