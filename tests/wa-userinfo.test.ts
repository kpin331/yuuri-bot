import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import sharp from "sharp";
import { userinfoCommand } from "../src/platform/whatsapp/commands/userinfo.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const originalFetch = globalThis.fetch;
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function samplePhoto(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: "#3A6B8C" },
  }).png().toBuffer();
}

async function assertJpegCard(image: Buffer | undefined): Promise<void> {
  assert.ok(Buffer.isBuffer(image));
  assert.deepEqual([...image.subarray(0, 3)], JPEG_MAGIC);
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 675);
}

function makeMessage(sock: Record<string, unknown>): IncomingMessage {
  return {
    sock,
    chatId: "628222@s.whatsapp.net",
    isGroup: false,
    senderJid: "628222@s.whatsapp.net",
    senderAlt: null,
    userId: "628222",
    phone: "628222",
    name: "Tester",
    text: ".userinfo",
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
}

describe("WhatsApp userinfo profile card", () => {
  it("renders the report as a JPEG profile card with a short name caption", async () => {
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    let photoLookups = 0;
    let downloads = 0;
    const sock = {
      profilePictureUrl: async (jid: string) => {
        assert.equal(jid, "628222@s.whatsapp.net");
        photoLookups += 1;
        return "https://example.test/user.png";
      },
      sendMessage: async (_jid: string, content: { image?: Buffer; caption?: string; text?: string }) => {
        sent.push(content);
        return {};
      },
    };
    const photo = await samplePhoto();
    globalThis.fetch = (async () => {
      downloads += 1;
      return new Response(photo, { status: 200 });
    }) as typeof fetch;

    await userinfoCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(photoLookups, 1);
    assert.equal(downloads, 1);
    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "📃 Tester");
    assert.equal(sent[0]?.caption?.includes("*Profil*"), false);
  });

  it("still sends a card with an initial avatar when the photo is unavailable", async () => {
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    const sock = {
      profilePictureUrl: async () => undefined,
      sendMessage: async (_jid: string, content: { image?: Buffer; caption?: string; text?: string }) => {
        sent.push(content);
        return {};
      },
    };

    await userinfoCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "📃 Tester");
  });

  it("uses a plain fallback caption when the user has no name", async () => {
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    const sock = {
      profilePictureUrl: async () => undefined,
      sendMessage: async (_jid: string, content: { image?: Buffer; caption?: string; text?: string }) => {
        sent.push(content);
        return {};
      },
    };
    const message = { ...makeMessage(sock), name: null };

    await userinfoCommand.run({ message, args: "", role: "member" });

    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "📃 Tanpa nama");
  });

  it("falls back to plain text when the card upload fails", async () => {
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    const sock = {
      profilePictureUrl: async () => undefined,
      sendMessage: async (_jid: string, content: { image?: Buffer; caption?: string; text?: string }) => {
        if (content.image) throw new Error("upload failed");
        sent.push(content);
        return {};
      },
    };

    await userinfoCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    assert.ok(sent[0]?.text?.includes("*Profil*"));
    assert.ok(sent[0]?.text?.includes("Nomor: +628222"));
  });
});
