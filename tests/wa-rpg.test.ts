import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import sharp from "sharp";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { handleRpg } from "../src/lib/rpg-storage.js";
import { rpgCommand } from "../src/platform/whatsapp/commands/rpg.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

interface SentContent {
  image?: Buffer;
  caption?: string;
  text?: string;
}

function makeMessage(sock: object, id = "m1", name: string | null = "Tester"): IncomingMessage {
  return {
    sock,
    chatId: "628222@s.whatsapp.net",
    isGroup: false,
    senderJid: "628222@s.whatsapp.net",
    senderAlt: null,
    userId: "628222",
    phone: "628222",
    name,
    text: ".rpg",
    message: { key: { id } },
    quoted: null,
  } as unknown as IncomingMessage;
}

function makeSock(sent: SentContent[], failImage = false): object {
  return {
    sendMessage: async (_jid: string, content: SentContent) => {
      if (failImage && content.image) throw new Error("upload failed");
      sent.push(content);
      return {};
    },
  };
}

async function assertJpegCard(image: Buffer | undefined): Promise<void> {
  assert.ok(Buffer.isBuffer(image));
  assert.deepEqual([...image.subarray(0, 3)], JPEG_MAGIC);
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 675);
}

describe("WhatsApp .rpg status card", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("sends a JPEG card with a short name caption for bare .rpg", async () => {
    handleRpg("whatsapp", "628222", "buat warrior", ".", "seed");
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent)), args: "", role: "member" });

    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "⚔️ Tester");
    assert.equal(sent[0]?.caption?.includes("628222"), false);
    assert.equal(sent[0]?.text, undefined);
  });

  it("keeps an active adventure as plain text", async () => {
    handleRpg("whatsapp", "628222", "buat mage", ".", "seed");
    handleRpg("whatsapp", "628222", "mulai normal", ".", "seed2");
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent), "m2"), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    assert.match(sent[0]?.text ?? "", /Encounter 1\/4/);
    assert.match(sent[0]?.text ?? "", /\.rpg serang/);
  });

  it("keeps serang and other adventure actions as plain text", async () => {
    handleRpg("whatsapp", "628222", "buat warrior", ".", "seed");
    handleRpg("whatsapp", "628222", "mulai normal", ".", "seed2");
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent), "a1"), args: "serang", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    assert.match(sent[0]?.text ?? "", /Serangan|Slime|menyerang|menerima/i);
  });

  it("keeps onboarding and named subcommands as plain text", async () => {
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent), "o1"), args: "", role: "member" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    assert.match(sent[0]?.text ?? "", /Pilih class/);

    handleRpg("whatsapp", "628222", "buat warrior", ".", "seed");
    for (const [index, args] of ["tas", "bantuan", "toko", "serang"].entries()) {
      const before = sent.length;
      await rpgCommand.run({ message: makeMessage(makeSock(sent), `s${index}`), args, role: "member" });
      assert.equal(sent.length, before + 1);
      assert.equal(sent[before]?.image, undefined);
      assert.ok((sent[before]?.text ?? "").length > 0);
    }
  });

  it("falls back to plain text when the card upload fails", async () => {
    handleRpg("whatsapp", "628222", "buat warrior", ".", "seed");
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent, true), "f1"), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    assert.match(sent[0]?.text ?? "", /WARRIOR/);
    assert.match(sent[0]?.text ?? "", /\.rpg mulai/);
  });

  it("uses Tanpa nama in the caption when the sender has no name", async () => {
    handleRpg("whatsapp", "628222", "buat cleric", ".", "seed");
    const sent: SentContent[] = [];
    await rpgCommand.run({ message: makeMessage(makeSock(sent), "n1", null), args: "", role: "member" });

    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "✨ Tanpa nama");
  });
});
