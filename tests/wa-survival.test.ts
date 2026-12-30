import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import sharp from "sharp";
import { formatCommandHelp } from "../src/lib/command-help.js";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { applySurvivalDelta, type SurvivalStats } from "../src/lib/survival.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { buildMenu } from "../src/platform/whatsapp/commands/menu.js";
import { meCommand } from "../src/platform/whatsapp/commands/survival.js";
import { renderMeCard } from "../src/platform/whatsapp/me-card.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

function makeMessage(sock: object, text = ".me"): IncomingMessage {
  return {
    sock,
    chatId: "628222@s.whatsapp.net",
    isGroup: false,
    senderJid: "628222@s.whatsapp.net",
    senderAlt: null,
    userId: "628222",
    phone: "628222",
    name: "Tester",
    text,
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
}

async function assertJpegCard(image: Buffer | undefined): Promise<void> {
  assert.ok(Buffer.isBuffer(image));
  assert.deepEqual([...image.subarray(0, 3)], JPEG_MAGIC);
  const meta = await sharp(image).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 675);
}

describe("WhatsApp .me survival card", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("renders the report as a JPEG card with a short name caption", async () => {
    applySurvivalDelta("628222", { hunger: -30, thirst: -20, blood: -10, sanity: -40, addiction: 45 });
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    const sock = {
      sendMessage: async (_jid: string, content: (typeof sent)[number]) => {
        sent.push(content);
        return {};
      },
    };

    await meCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    await assertJpegCard(sent[0]?.image);
    assert.equal(sent[0]?.caption, "❤️ Tester");
    assert.equal(sent[0]?.caption?.includes("628222"), false);
    assert.equal(sent[0]?.caption?.includes("@s.whatsapp.net"), false);
  });

  it("falls back to plain text with every percentage and hides phone and jid", async () => {
    applySurvivalDelta("628222", { hunger: -30, thirst: -20, blood: -10, sanity: -40, addiction: 45 });
    const sent: Array<{ image?: Buffer; caption?: string; text?: string }> = [];
    const sock = {
      sendMessage: async (_jid: string, content: (typeof sent)[number]) => {
        if (content.image) throw new Error("upload failed");
        sent.push(content);
        return {};
      },
    };

    await meCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.image, undefined);
    const text = sent[0]?.text ?? "";
    assert.match(text, /^\*Kondisi\*/);
    assert.match(text, /Nama: Tester/);
    assert.match(text, /Rasa lapar: 70%/);
    assert.match(text, /Rasa haus: 80%/);
    assert.match(text, /Darah: 90%/);
    assert.match(text, /Kewarasan: 60%/);
    assert.match(text, /Kecanduan judi: 45%/);
    assert.match(text, /\.makan, \.minum, atau \.istirahat/);
    assert.equal(text.includes("628222"), false);
    assert.equal(text.includes("@s.whatsapp.net"), false);
  });

  it("renders cards for full, empty, and unnamed stats", async () => {
    const full: SurvivalStats = { hunger: 100, thirst: 100, blood: 100, sanity: 100, addiction: 0 };
    const empty: SurvivalStats = { hunger: 0, thirst: 0, blood: 0, sanity: 0, addiction: 100 };
    await assertJpegCard(await renderMeCard({ name: "Tester", stats: full }));
    await assertJpegCard(await renderMeCard({ name: null, stats: empty }));
    await assertJpegCard(await renderMeCard({ name: "Nama yang sangat panjang sekali 🚀", stats: full }));
  });

  it("routes the default skin through the skin theme", async () => {
    const stats: SurvivalStats = { hunger: 70, thirst: 80, blood: 90, sanity: 60, addiction: 45 };
    const skinCard = await renderMeCard({ name: "Tester", stats, skin: "default" });
    const plain = await renderMeCard({ name: "Tester", stats });
    await assertJpegCard(skinCard);
    assert.notDeepEqual(skinCard, plain);
  });

  it("registers the commands, menu entries, and help text", () => {
    assert.equal(findCommand("me"), meCommand);
    for (const name of ["makan", "minum", "istirahat"]) {
      const command = findCommand(name);
      assert.equal(command?.name, name);
      assert.equal(command?.free, true);
    }

    const survival = buildMenu("teman", "member", "survival");
    assert.ok(survival.includes("<❤️ Survival>"));
    assert.ok(survival.includes(".me - Lihat kondisi harian dan persentasenya"));
    assert.ok(survival.includes(".makan - Pulihkan rasa lapar 25% (Rp3.000)"));
    assert.ok(survival.includes(".minum - Pulihkan rasa haus 30% (Rp2.000)"));
    assert.ok(survival.includes(".istirahat - Pulihkan darah 10% dan kewarasan 15% (jeda 30 menit)"));

    assert.match(formatCommandHelp("me"), /kartu kondisi/);
    assert.match(formatCommandHelp("makan"), /Rp3\.000/);
    assert.match(formatCommandHelp("minum"), /Rp2\.000/);
    assert.match(formatCommandHelp("istirahat"), /30 menit/);
  });
});
