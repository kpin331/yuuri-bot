import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { renderProfileCard } from "../src/platform/whatsapp/profile-card.js";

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
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 675);
}

const fullStats = {
  messages: 42,
  activeDays: 7,
  commandCount: 13,
  topCommand: "userinfo",
  firstSeen: "2026-01-02",
  lastSeen: "2026-12-26",
};

describe("whatsapp profile card renderer", () => {
  it("renders full profile data for all three designs", async () => {
    const photo = await samplePhoto();
    for (const design of [1, 2, 3] as const) {
      const card = await renderProfileCard({
        name: "Raka Pratama",
        identity: "+628222",
        role: "pemilik",
        groupId: "628111@g.us",
        quota: "Sisa 3 / 20",
        quotaReset: "2 jam",
        stats: fullStats,
        photo,
        design,
      });
      await assertJpegCard(card);
    }
  });

  it("renders an empty profile without stats or photo for all three designs", async () => {
    for (const design of [1, 2, 3] as const) {
      const card = await renderProfileCard({
        name: null,
        identity: "tersembunyi (LID)",
        role: "anggota",
        quota: "Tidak terbatas",
        stats: null,
        photo: null,
        design,
      });
      await assertJpegCard(card);
    }
  });

  it("keeps emoji names, broken photos, and long command names renderable", async () => {
    const card = await renderProfileCard({
      name: "  🌙 Muhammad Raka Pratama Wijayakusuma Adinata  ",
      identity: "+6281234567890",
      role: "admin",
      quota: "Sisa 1 / 5",
      stats: { ...fullStats, topCommand: "sebuahperintahyangpanjangsekali" },
      photo: Buffer.from("not an image"),
      design: 1,
    });
    await assertJpegCard(card);
  });

  it("falls back to the configured greeting card design", async () => {
    const card = await renderProfileCard({
      name: "Sari",
      identity: "+628",
      role: "anggota",
      quota: "Tidak terbatas",
      stats: null,
    });
    await assertJpegCard(card);
  });

  it("routes the default skin through the skin renderer", async () => {
    const base = {
      name: "Raka Pratama",
      identity: "+628222",
      role: "anggota",
      quota: "Sisa 3 / 20",
      stats: fullStats,
    };
    const skinCard = await renderProfileCard({ ...base, skin: "default" });
    const classic = await renderProfileCard({ ...base });
    await assertJpegCard(skinCard);
    assert.notDeepEqual(skinCard, classic);
  });
});
