import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import {
  GROUP_CARD_HEIGHT,
  GROUP_CARD_WIDTH,
  renderGroupCard,
  type GroupCardDesign,
  type GroupCardKind,
} from "../src/platform/whatsapp/group-card.js";

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

async function samplePhoto(): Promise<Buffer> {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: "#3A6B8C" },
  }).png().toBuffer();
}

async function assertJpegCard(card: Buffer): Promise<void> {
  assert.deepEqual([...card.subarray(0, 3)], JPEG_MAGIC);
  const meta = await sharp(card).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, GROUP_CARD_WIDTH);
  assert.equal(meta.height, GROUP_CARD_HEIGHT);
}

describe("whatsapp group card renderer", () => {
  it("renders welcome and goodbye cards for all three designs", async () => {
    const photo = await samplePhoto();
    for (const design of [1, 2, 3] as GroupCardDesign[]) {
      for (const kind of ["welcome", "goodbye"] as GroupCardKind[]) {
        const card = await renderGroupCard({ kind, name: "Raka Pratama", photo, design });
        await assertJpegCard(card);
      }
    }
  });

  it("falls back to an initial placeholder when the photo is missing or broken", async () => {
    await assertJpegCard(await renderGroupCard({ kind: "welcome", name: "Sari", photo: null, design: 1 }));
    await assertJpegCard(
      await renderGroupCard({ kind: "goodbye", name: "Sari", photo: Buffer.from("not an image"), design: 2 }),
    );
  });

  it("keeps names with emoji, symbols, and long text renderable", async () => {
    await assertJpegCard(
      await renderGroupCard({ kind: "welcome", name: "  🌙 Raka   Pratama  ", photo: null, design: 3 }),
    );
    await assertJpegCard(
      await renderGroupCard({ kind: "goodbye", name: "", photo: null, design: 3 }),
    );
    await assertJpegCard(
      await renderGroupCard({
        kind: "welcome",
        name: "Muhammad Raka Pratama Wijayakusuma Adinata",
        photo: null,
        design: 1,
      }),
    );
  });
});
