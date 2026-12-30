import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { createCharacter, snapshotRpg } from "../src/lib/rpg.js";
import { renderRpgCard } from "../src/platform/whatsapp/rpg-card.js";

const JPEG_MAGIC = [0xff, 0xd8, 0xff];

async function assertJpegCard(card: Buffer): Promise<void> {
  assert.deepEqual([...card.subarray(0, 3)], JPEG_MAGIC);
  const meta = await sharp(card).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 675);
}

describe("RPG card renderer", () => {
  it("snapshots derived stats for the card", () => {
    const c = createCharacter("warrior");
    c.xp = 140;
    c.gold = 80;
    c.materials = 3;
    c.weapon = 1;
    c.armor = 2;
    c.storedPotions = 4;
    c.wins = 1;
    const snap = snapshotRpg(c);
    assert.equal(snap.level, 2);
    assert.equal(snap.xpIntoLevel, 40);
    assert.equal(snap.maxHp, 128);
    assert.equal(snap.maxMana, 24);
    assert.equal(snap.attack, 25);
    assert.equal(snap.defense, 10);
    assert.equal(snap.storedPotions, 4);
    assert.equal(snap.questDone, true);
    assert.equal(snap.questClaimed, false);

    c.xp = 2_900;
    const maxed = snapshotRpg(c);
    assert.equal(maxed.level, 30);
    assert.equal(maxed.maxLevel, true);
  });

  it("renders town cards in all three designs", async () => {
    const c = createCharacter("warrior");
    c.xp = 140;
    c.gold = 80;
    c.materials = 3;
    c.weapon = 1;
    c.armor = 2;
    c.storedPotions = 4;
    c.wins = 1;
    for (const design of [1, 2, 3] as const) {
      const card = await renderRpgCard({ name: "Raka Pratama", prefix: ".", snapshot: snapshotRpg(c), design });
      await assertJpegCard(card);
    }
  });

  it("keeps long names, emoji names, and missing names renderable", async () => {
    const c = createCharacter("cleric");
    c.xp = 2_900;
    c.gold = 999_999;
    c.materials = 12_345;
    c.weapon = 10;
    c.armor = 10;
    for (const design of [1, 2, 3] as const) {
      await assertJpegCard(await renderRpgCard({
        name: "  🌙 Muhammad Raka Pratama Wijayakusuma Adinata  ",
        prefix: "!",
        snapshot: snapshotRpg(c),
        design,
      }));
      await assertJpegCard(await renderRpgCard({ name: null, prefix: ".", snapshot: snapshotRpg(c), design }));
    }
  });

  it("falls back to the configured greeting card design", async () => {
    const c = createCharacter("rogue");
    await assertJpegCard(await renderRpgCard({ name: "Bima", prefix: ".", snapshot: snapshotRpg(c) }));
  });

  it("routes the default skin through the skin renderer", async () => {
    const c = createCharacter("warrior");
    const snapshot = snapshotRpg(c);
    const skinCard = await renderRpgCard({ name: "Bima", prefix: ".", snapshot, skin: "default" });
    const classic = await renderRpgCard({ name: "Bima", prefix: ".", snapshot });
    await assertJpegCard(skinCard);
    assert.notDeepEqual(skinCard, classic);
  });
});
