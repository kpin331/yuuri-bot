import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getWallet } from "../src/lib/casino-storage.js";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  actRpg,
  createCharacter,
  level,
  MAX_LEVEL,
  renderRpg,
  renderRpgHelp,
  type Character,
  type Enemy,
} from "../src/lib/rpg.js";
import {
  MAX_STORED_POTIONS,
  POTION_PRICE,
  prepareRpgPurchase,
  renderRpgShop,
} from "../src/lib/rpg-shop.js";
import { handleRpg } from "../src/lib/rpg-storage.js";

function newWarrior(): Character {
  return createCharacter("warrior");
}

function begin(c: Character, difficulty = "normal") {
  const result = actRpg(c, `mulai ${difficulty}`);
  assert.match(result, /Berangkat ke Hutan Goblin/);
  return c.adventure!;
}

function enemy(kind: number, hp: number, turn = 0): Enemy {
  return { kind, hp, maxHp: hp, turn };
}

function seedWallet(userId: string, balance: number): void {
  getWallet(userId);
  getDb()!.prepare("UPDATE casino_wallets SET balance = ? WHERE user_id = ?").run(balance, userId);
}

describe("RPG progression", () => {
  it("levels at every 100 XP and stops at the cap", () => {
    const c = createCharacter("warrior");
    assert.equal(level(c), 1);

    c.xp = 99;
    assert.equal(level(c), 1);
    c.xp = 100;
    assert.equal(level(c), 2);
    c.xp = 2_899;
    assert.equal(level(c), 29);
    c.xp = 2_900;
    assert.equal(level(c), MAX_LEVEL);
    c.xp = 9_999;
    assert.equal(level(c), MAX_LEVEL);
  });

  it("shows XP progress and a MAX marker in the status", () => {
    const c = createCharacter("warrior");
    c.xp = 140;
    assert.match(renderRpg(c, "."), /Level 2 · XP 140 \(40\/100\)/);

    c.xp = 2_900;
    assert.match(renderRpg(c, "."), /Level 30 \(MAX\) · XP 2900/);
  });

  it("keeps the full help out of the normal status", () => {
    const c = createCharacter("warrior");
    assert.doesNotMatch(renderRpg(c, "."), /Skill: 8 mana/);
    assert.match(renderRpg(c, "."), /\.rpg bantuan/);

    begin(c);
    assert.doesNotMatch(renderRpg(c, "."), /Kalah\/kabur/);
    assert.match(renderRpg(c, "."), /Aksi: \.rpg serang/);

    assert.match(renderRpgHelp("."), /Skill: 8 mana/);
    assert.doesNotMatch(renderRpgHelp("."), /\u2014/);
  });

  it("renders the compact emoji status with one-line enemies", () => {
    const c = createCharacter("warrior");
    assert.match(renderRpg(c, "."), /⚔️ WARRIOR/);

    begin(c);
    const text = renderRpg(c, ".");
    assert.match(text, /❤️ HP 120\/120 · 🔷 Mana 24\/24 · 🧪 Potion 3/);
    assert.match(text, /1\. 👹 Slime · ❤️ 38\/38 · Niat: serangan biasa/);
  });
});

describe("RPG actions", () => {
  it("starts an adventure with full resources and locks the difficulty", () => {
    const c = newWarrior();
    assert.match(actRpg(c, "mulai sulit"), /Difficulty/);
    assert.equal(c.adventure, null);

    const a = begin(c, "easy");
    assert.equal(a.difficulty, "easy");
    assert.equal(a.hp, 120);
    assert.equal(a.mana, 24);
    assert.equal(a.potions, 3);
    assert.equal(a.stage, 0);
    assert.match(actRpg(c, "mulai easy"), /Selesaikan petualangan aktif/);
  });

  it("rejects extra arguments and invalid targets", () => {
    const c = newWarrior();
    assert.equal(actRpg(c, "mulai normal extra"), "Argumen terlalu banyak.");

    begin(c);
    assert.equal(actRpg(c, "serang 9"), "Nomor target tidak valid.");
    assert.equal(actRpg(c, "serang 1 2"), "Argumen terlalu banyak.");
  });

  it("spends mana on skills and restores it by defending", () => {
    const c = newWarrior();
    const a = begin(c);
    a.mana = 7;
    assert.match(actRpg(c, "skill"), /Mana tidak cukup/);

    a.mana = 0;
    assert.match(actRpg(c, "bertahan"), /pulih 4 mana/);
    assert.equal(a.mana, 4);
  });

  it("uses free potions before stored potions", () => {
    const c = newWarrior();
    const a = begin(c);
    a.hp = 20;
    a.enemies = [enemy(1, 46, 0)];
    assert.match(actRpg(c, "potion"), /Potion memulihkan/);
    assert.equal(a.hp, 65);
    assert.equal(a.potions, 2);

    a.hp = 10;
    a.potions = 0;
    c.storedPotions = 1;
    a.enemies = [enemy(1, 46, 0)];
    assert.match(actRpg(c, "potion"), /Potion memulihkan/);
    assert.equal(a.hp, 55);
    assert.equal(c.storedPotions, 0);
  });

  it("rejects a potion at full HP or with no stock", () => {
    const c = newWarrior();
    const a = begin(c);
    assert.match(actRpg(c, "potion"), /Potion habis atau HP masih penuh/);

    a.hp = 10;
    a.potions = 0;
    c.storedPotions = 0;
    assert.match(actRpg(c, "potion"), /Potion habis atau HP masih penuh/);
  });

  it("advances the stage and pays loot after a clear", () => {
    const c = newWarrior();
    const a = begin(c);
    a.enemies = [enemy(0, 1, 0)];

    const log = actRpg(c, "serang");
    assert.match(log, /Slime dikalahkan/);
    assert.match(log, /Lanjut ke encounter berikutnya/);
    assert.equal(a.stage, 1);
    assert.equal(a.gold, 20);
    assert.equal(a.xp, 15);
    assert.equal(a.materials, 1);
    assert.equal(a.enemies.length, 1);
    assert.equal(a.enemies[0]?.kind, 1);
  });

  it("halves guarded damage unless the skill ignores the shield", () => {
    const warrior = newWarrior();
    const wa = begin(warrior);
    wa.enemies = [enemy(2, 60, 0)];
    assert.match(actRpg(warrior, "serang"), /Goblin Penjaga menerima 10 damage/);
    assert.equal(wa.enemies[0]?.hp, 50);

    const mage = createCharacter("mage");
    const ma = begin(mage);
    ma.enemies = [enemy(2, 60, 0)];
    assert.match(actRpg(mage, "skill"), /Goblin Penjaga menerima 34 damage/);
    assert.equal(ma.enemies[0]?.hp, 26);
  });

  it("lets the cleric heal and hit twice with the skill", () => {
    const c = createCharacter("cleric");
    const a = begin(c);
    a.hp = 40;
    a.enemies = [enemy(1, 100, 0)];

    const log = actRpg(c, "skill");
    assert.match(log, /Serigala menerima 32 damage/);
    assert.equal(a.hp, 70);
    assert.equal(a.enemies[0]?.hp, 68);
    assert.equal(a.mana, 34);
    assert.match(renderRpg(c, "."), /Serigala · ❤️ 68\/100/);
  });

  it("interrupts the target's action with the warrior skill", () => {
    const c = newWarrior();
    const a = begin(c);
    a.enemies = [enemy(1, 100, 1)];

    const log = actRpg(c, "skill");
    assert.match(log, /Serigala menerima 38 damage/);
    assert.match(log, /Serigala: aksi terganggu/);
    assert.equal(a.hp, 120);
    assert.equal(a.enemies[0]?.hp, 62);
    assert.equal(a.enemies[0]?.turn, 2);
  });

  it("applies armor normally but lets piercing attacks through", () => {
    const c = newWarrior();
    const a = begin(c);

    a.hp = 100;
    a.enemies = [enemy(0, 100, 0)];
    actRpg(c, "serang");
    assert.equal(a.hp, 93);

    a.hp = 100;
    a.enemies = [enemy(0, 100, 1)];
    assert.match(actRpg(c, "serang"), /Slime: 13 damage/);
    assert.equal(a.hp, 87);
  });

  it("keeps half the loot on defeat and flee", () => {
    const lost = newWarrior();
    const la = begin(lost);
    la.hp = 1;
    la.gold = 10;
    la.xp = 10;
    la.materials = 2;
    la.enemies = [enemy(4, 999, 0)];

    assert.match(actRpg(lost, "serang"), /Kamu kalah/);
    assert.equal(lost.adventure, null);
    assert.equal(lost.wins, 0);
    assert.equal(lost.gold, 5);
    assert.equal(lost.xp, 5);
    assert.equal(lost.materials, 1);

    const fled = newWarrior();
    const fa = begin(fled);
    fa.gold = 10;
    fa.xp = 10;
    fa.materials = 3;
    assert.match(actRpg(fled, "kabur"), /separuh loot/);
    assert.equal(fled.adventure, null);
    assert.equal(fled.gold, 5);
    assert.equal(fled.xp, 5);
    assert.equal(fled.materials, 1);
  });

  it("settles a win after the boss and counts it once", () => {
    const c = newWarrior();
    const a = begin(c);
    a.stage = 3;
    a.gold = 10;
    a.xp = 10;
    a.materials = 2;
    a.enemies = [enemy(4, 1, 0)];

    assert.match(actRpg(c, "serang"), /Petualangan selesai/);
    assert.equal(c.adventure, null);
    assert.equal(c.wins, 1);
    assert.equal(c.gold, 80);
    assert.equal(c.xp, 55);
    assert.equal(c.materials, 5);
  });

  it("upgrades gear with RPG gold and materials only in town", () => {
    const c = newWarrior();
    c.gold = 40;
    c.materials = 2;
    assert.match(actRpg(c, "upgrade senjata"), /senjata naik ke \+1/);
    assert.equal(c.weapon, 1);
    assert.equal(c.gold, 0);
    assert.equal(c.materials, 0);

    assert.match(actRpg(c, "upgrade armor"), /Butuh 40 gold dan 2 material/);
    assert.match(actRpg(c, "upgrade armor"), /Senjata: \+4 serangan/);

    begin(c);
    assert.match(actRpg(c, "upgrade senjata"), /hanya tersedia di kota/);
  });

  it("adds four attack per weapon upgrade", () => {
    const c = newWarrior();
    c.weapon = 1;
    const a = begin(c);
    a.enemies = [enemy(1, 100, 0)];

    assert.match(actRpg(c, "serang"), /Serigala menerima 23 damage/);
    assert.equal(a.enemies[0]?.hp, 77);
  });

  it("claims the quest reward once after a win", () => {
    const c = newWarrior();
    c.wins = 1;
    assert.match(actRpg(c, "quest"), /\+100 gold dan \+5 material/);
    assert.equal(c.gold, 100);
    assert.equal(c.materials, 5);
    assert.match(actRpg(c, "quest"), /sudah diklaim/);
  });
});

describe("RPG shop", () => {
  it("renders the shop with the wallet balance", () => {
    const c = createCharacter("warrior");
    const text = renderRpgShop(c, ".", 25_000);
    assert.match(text, /Saldo kasino Rp25\.000/);
    assert.match(text, /Potion: Rp2\.500/);
    assert.match(text, /\.rpg beli potion/);
  });

  it("prices potions and refuses overstock", () => {
    const c = createCharacter("mage");
    const buy = prepareRpgPurchase(c, "potion");
    assert.equal(buy.ok, true);
    if (!buy.ok) return;
    assert.equal(buy.cost, POTION_PRICE);
    assert.equal(buy.character.storedPotions, 1);
    assert.equal(c.storedPotions, 0);

    c.storedPotions = MAX_STORED_POTIONS;
    const full = prepareRpgPurchase(c, "potion");
    assert.equal(full.ok, false);
    if (full.ok) return;
    assert.match(full.message, /penuh/);
  });

  it("charges materials and money for the next gear level", () => {
    const c = createCharacter("rogue");
    c.materials = 3;
    const buy = prepareRpgPurchase(c, "senjata");
    assert.equal(buy.ok, true);
    if (!buy.ok) return;
    assert.equal(buy.cost, 10_000);
    assert.equal(buy.character.weapon, 1);
    assert.equal(buy.character.materials, 1);
    assert.equal(c.weapon, 0);
    assert.equal(c.materials, 3);

    c.materials = 1;
    const poor = prepareRpgPurchase(c, "senjata");
    assert.equal(poor.ok, false);
    if (poor.ok) return;
    assert.match(poor.message, /Butuh 2 material/);
  });

  it("blocks shopping during an adventure and after +10", () => {
    const c = createCharacter("warrior");
    c.weapon = 10;
    const maxed = prepareRpgPurchase(c, "senjata");
    assert.equal(maxed.ok, false);
    if (maxed.ok) return;
    assert.match(maxed.message, /maksimum/);

    begin(c);
    const away = prepareRpgPurchase(c, "potion");
    assert.equal(away.ok, false);
    if (away.ok) return;
    assert.match(away.message, /kota/);
  });
});

describe("RPG storage", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("creates a character and replays the same message once", () => {
    assert.match(handleRpg("whatsapp", "user-1", "buat warrior", ".", "m1"), /Karakter dibuat/);
    assert.match(handleRpg("whatsapp", "user-1", "mulai normal", ".", "m2"), /Berangkat ke Hutan Goblin/);

    const first = handleRpg("whatsapp", "user-1", "serang", ".", "m3");
    const before = getDb()!
      .prepare("SELECT state FROM rpg_characters WHERE platform = ? AND user_id = ?")
      .get("whatsapp", "user-1") as { state: string };
    const replay = handleRpg("whatsapp", "user-1", "serang", ".", "m3");
    const after = getDb()!
      .prepare("SELECT state FROM rpg_characters WHERE platform = ? AND user_id = ?")
      .get("whatsapp", "user-1") as { state: string };

    assert.equal(replay, first);
    assert.equal(after.state, before.state);
  });

  it("charges the casino wallet for a purchase exactly once", () => {
    seedWallet("buyer", 10_000);
    handleRpg("whatsapp", "buyer", "buat mage", ".", "p1");

    const bought = handleRpg("whatsapp", "buyer", "beli potion", ".", "p2");
    assert.match(bought, /Potion dibeli/);
    assert.equal(getWallet("buyer")?.balance, 10_000 - POTION_PRICE);

    const replay = handleRpg("whatsapp", "buyer", "beli potion", ".", "p2");
    assert.equal(replay, bought);
    assert.equal(getWallet("buyer")?.balance, 10_000 - POTION_PRICE);

    const row = getDb()!
      .prepare("SELECT state FROM rpg_characters WHERE platform = ? AND user_id = ?")
      .get("whatsapp", "buyer") as { state: string };
    assert.equal(JSON.parse(row.state).storedPotions, 1);
  });

  it("rejects purchases with insufficient or frozen balance", () => {
    seedWallet("poor", 0);
    handleRpg("whatsapp", "poor", "buat warrior", ".", "i1");
    assert.match(handleRpg("whatsapp", "poor", "beli potion", ".", "i2"), /Saldo kasino tidak cukup/);

    seedWallet("frozen", 10_000);
    handleRpg("whatsapp", "frozen", "buat warrior", ".", "f1");
    getDb()!
      .prepare("UPDATE casino_wallets SET balance_frozen = 1 WHERE user_id = ?")
      .run("frozen");
    assert.match(handleRpg("whatsapp", "frozen", "beli potion", ".", "f2"), /dibekukan/);
    assert.equal(getWallet("frozen")?.balance, 10_000);
  });

  it("shows full help on demand", () => {
    handleRpg("whatsapp", "helper", "buat mage", ".", "h1");

    const help = handleRpg("whatsapp", "helper", "bantuan", ".", "h2");
    assert.match(help, /Skill: 8 mana/);
    assert.match(help, /rpg bantuan/);

    const extra = handleRpg("whatsapp", "helper", "bantuan toko", ".", "h3");
    assert.match(extra, /Gunakan bantuan tanpa argumen/);
  });

  it("loads a character saved before storedPotions existed", () => {
    const legacy = {
      role: "warrior",
      xp: 0,
      gold: 0,
      materials: 0,
      weapon: 0,
      armor: 0,
      wins: 0,
      questClaimed: false,
      adventure: null,
    };
    getDb()!
      .prepare("INSERT INTO rpg_characters (platform, user_id, state) VALUES (?, ?, ?)")
      .run("whatsapp", "legacy", JSON.stringify(legacy));

    const status = handleRpg("whatsapp", "legacy", "tas", ".", "legacy-1");
    assert.match(status, /Cadangan potion 0/);
    assert.match(status, /Level 1/);
  });
});
