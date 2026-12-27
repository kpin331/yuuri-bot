import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { addXp } from "../src/lib/xp-storage.js";
import { awardLevels, changeBalance, clearBlackjack, getBlackjack, getWallet, saveBlackjack } from "../src/lib/casino-storage.js";
import { playCasino, playCasinoResult, validateCasino, rollCasinoWin, type CasinoGame } from "../src/lib/casino.js";
import { getCasinoWinChance, setCasinoWinChance } from "../src/lib/casino-settings.js";
import { checkRateLimit, resetRateLimits } from "../src/core/access.js";
import { formatCommandHelp } from "../src/lib/command-help.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

describe("virtual casino and points", () => {
  beforeEach(() => { closeDatabase(); initDatabase(":memory:"); resetRateLimits(); });
  afterEach(() => closeDatabase());

  it("creates one shared virtual wallet with separate points", () => {
    assert.deepEqual(getWallet("user-1"), { balance: 100_000, points: 0, bankBalance: 0 });
    assert.equal(getWallet("user-1")?.balance, 100_000);
  });

  it("shows the wallet balance and points without the cash disclaimer", async () => {
    const previousEveryone = process.env.EVERYONE;
    process.env.EVERYONE = "true";
    try {
      const sent: Array<{ text?: string }> = [];
      const sock = {
        user: { id: "bot@s.whatsapp.net" },
        profilePictureUrl: async () => undefined,
        groupMetadata: async () => ({ participants: [] }),
        sendMessage: async (_jid: string, content: { text?: string }) => {
          sent.push(content);
          return { key: { id: `sent-${sent.length}` } };
        },
      };
      const message = {
        sock,
        chatId: "628900@s.whatsapp.net",
        isGroup: false,
        senderJid: "628900@s.whatsapp.net",
        senderAlt: null,
        userId: "628900",
        phone: "628900",
        name: "Tester",
        text: ".wallet",
        message: { key: { id: "wallet-1" } },
        quoted: null,
      } as unknown as IncomingMessage;

      await handleIncoming(message);
      assert.equal(sent[0]?.text, "💰 Saldo virtual: Rp100.000\n⭐ Point: 0");
      assert.doesNotMatch(sent[0]?.text ?? "", /nilai uang nyata/);
    } finally {
      if (previousEveryone === undefined) delete process.env.EVERYONE;
      else process.env.EVERYONE = previousEveryone;
    }
  });

  it("awards exactly one point per newly reached level and survives repeats", async () => {
    await addXp({ platform: "telegram", chatId: "g", userId: "u", displayName: null, amount: 299 });
    assert.equal(getWallet("u")?.points, 1);
    await addXp({ platform: "telegram", chatId: "g", userId: "u", displayName: null, amount: 1 });
    assert.equal(getWallet("u")?.points, 2);
    assert.equal(awardLevels("telegram", "g", "u", 3), 0);
    assert.equal(getWallet("u")?.points, 2);
  });

  it("does not grant retroactive points for levels already reached before tracking", async () => {
    const db = (await import("../src/lib/db.js")).getDb();
    db?.prepare("INSERT INTO xp(platform, chat_id, user_id, display_name, xp, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("telegram", "g", "legacy", null, 500, 1);
    await addXp({ platform: "telegram", chatId: "g", userId: "legacy", displayName: null, amount: 1 });
    assert.equal(getWallet("legacy")?.points, 0);
  });

  it("validates stakes before playing and settles slot, coin and roulette", () => {
    assert.ok(validateCasino("slot", "0", "u"));
    assert.ok(validateCasino("coin", "50 maybe", "u"));
    assert.ok(validateCasino("roulette", "50 red", "u"));
    for (const [game, args] of [["slot", "100"], ["coin", "100 cara"], ["roulette", "100 merah"]] as const) {
      assert.equal(validateCasino(game, args, "u"), null);
      playCasino(game, args, "u");
      assert.ok((getWallet("u")?.balance ?? 0) >= 99_000);
    }
  });

  it("accepts shorthand stakes and charges the expanded Rupiah amount", () => {
    const original = Math.random;
    try {
      changeBalance("shorthand", 2_000_000_000);
      assert.equal(validateCasino("slot", "100K", "shorthand"), null);
      assert.equal(validateCasino("coin", "100rb cara", "shorthand"), null);
      assert.equal(validateCasino("roulette", "1,5jt merah", "shorthand"), null);
      assert.equal(validateCasino("roulette", "1,5 juta merah", "shorthand"), null);
      assert.equal(validateCasino("slot", "100 ribu", "shorthand"), null);
      assert.equal(validateCasino("blackjack", "2M", "shorthand"), null);
      assert.match(validateCasino("slot", "100x", "shorthand") ?? "", /Format/);

      Math.random = () => 0.99;
      const before = getWallet("shorthand")!.balance;
      const slot = playCasinoResult("slot", "100K", "shorthand");
      assert.equal(slot.bet, 100_000);
      assert.equal(getWallet("shorthand")!.balance, before - 100_000);

      const coin = playCasinoResult("coin", "1jt cara", "shorthand");
      assert.equal(coin.bet, 1_000_000);
      assert.equal(getWallet("shorthand")!.balance, before - 1_100_000);
    } finally {
      Math.random = original;
    }
  });

  it("credits slot wins, debits losses, and accepts stakes above the old cap", () => {
    const original = Math.random;
    try {
      const starting = getWallet("slot-user")?.balance ?? 0;
      Math.random = () => 0;
      playCasino("slot", "100", "slot-user");
      assert.equal(getWallet("slot-user")?.balance, starting + 400);

      Math.random = (() => {
        const reels = [0.55, 0.4, 0.8];
        let index = 0;
        return () => reels[index++] ?? 0.8;
      })();
      const beforeLoss = getWallet("slot-user")?.balance ?? 0;
      playCasino("slot", "100", "slot-user");
      assert.equal(getWallet("slot-user")?.balance, beforeLoss - 100);

      changeBalance("slot-user", 1_000_000_000);
      assert.equal(validateCasino("slot", "100000000", "slot-user"), null);
    } finally {
      Math.random = original;
    }
  });

  it("enforces the minimum bet without a maximum cap", () => {
    for (const game of ["slot", "coin", "roulette", "blackjack"] as const) {
      const suffix = game === "coin" ? " cara" : game === "roulette" ? " 0" : "";
      changeBalance(game, 100_000_000);
      for (const bet of [100, 50_000_001, 100_000_000]) {
        assert.equal(validateCasino(game, `${bet}${suffix}`, game), null);
      }
      const before = getWallet(game);
      assert.match(playCasino(game, `99${suffix}`, game), /Rp100/);
      assert.deepEqual(getWallet(game), before);
      assert.equal(getBlackjack(game), null);
      assert.match(playCasino(game, `100100001${suffix}`, game), /Saldo tidak cukup/);
      assert.deepEqual(getWallet(game), before);
      assert.equal(getBlackjack(game), null);
    }
  });

  it("uses the configured win chance and pays exactly that share of sampled outcomes per game", () => {
    const original = Math.random;
    try {
      assert.equal(getCasinoWinChance(), 50);
      Math.random = () => 0.499999;
      assert.equal(rollCasinoWin(), true);
      Math.random = () => 0.5;
      assert.equal(rollCasinoWin(), false);

      assert.equal(setCasinoWinChance(30), true);
      assert.equal(getCasinoWinChance(), 30);
      Math.random = () => 0.299999;
      assert.equal(rollCasinoWin(), true);
      Math.random = () => 0.3;
      assert.equal(rollCasinoWin(), false);

      const cases: Array<[CasinoGame, string]> = [["slot", "100"], ["coin", "100 cara"], ["coin", "100 angka"], ["roulette", "100 merah"], ["roulette", "100 hitam"], ["roulette", "100 0"], ["roulette", "100 36"], ["blackjack", "100"]];
      for (const [game, args] of cases) {
        let wins = 0;
        for (let sample = 0; sample < 100; sample++) {
          const user = `${game}-${args}-${sample}`;
          const before = getWallet(user)!.balance;
          if (game === "blackjack") {
            Math.random = () => 0.4;
            playCasino(game, args, user);
            assert.ok(getBlackjack(user));
          }
          let rolls = 0;
          Math.random = () => rolls++ === 0 ? sample / 100 : 0;
          const reply = playCasino(game, game === "blackjack" ? "stand" : args, user);
          const after = getWallet(user)!.balance;
          if (sample < 30) {
            wins++;
            assert.ok(after > before, `${game}: ${reply}`);
            assert.match(reply, /menang/i);
          } else {
            assert.equal(after, before - 100, `${game}: ${reply}`);
          }
          if (game === "blackjack") {
            assert.equal(rolls, 1);
            assert.equal(getBlackjack(user), null);
            playCasino(game, "stand", user);
            assert.equal(getWallet(user)!.balance, after);
          }
        }
        assert.equal(wins, 30);
      }
    } finally {
      Math.random = original;
      setCasinoWinChance(50);
    }
  });

  it("persists blackjack between actions and clears a finished hand", () => {
    const original = Math.random;
    Math.random = () => 0.4;
    try {
      playCasino("blackjack", "100", "u");
      assert.ok(getBlackjack("u"));
      assert.equal(validateCasino("blackjack", "hit", "u"), null);
      playCasino("blackjack", "hit", "u");
      assert.ok(getBlackjack("u"));
      playCasino("blackjack", "stand", "u");
      assert.equal(getBlackjack("u"), null);
    } finally { Math.random = original; clearBlackjack("u"); }
  });

  it("uses the same draw for blackjack natural, 21 and bust endings", () => {
    const original = Math.random;
    try {
      for (const win of [true, false]) {
        const naturalUser = `natural-${win}`;
        const values = [0, 0.75, 0.4, 0.4, win ? 0.49 : 0.5];
        Math.random = () => values.shift() ?? 0.99;
        playCasino("blackjack", "100", naturalUser);
        assert.equal(getWallet(naturalUser)!.balance, win ? 100_150 : 99_900);
        assert.equal(getBlackjack(naturalUser), null);
        for (const hand of [[10, 10], [10, 5]]) {
          const user = `${hand}-${win}`;
          changeBalance(user, -100);
          saveBlackjack(user, { bet: 100, hand, dealer: [10, 10] });
          const draws = [0.4, win ? 0.49 : 0.5];
          Math.random = () => draws.shift() ?? 0.99;
          playCasino("blackjack", "hit", user);
          assert.equal(getWallet(user)!.balance, win ? 100_100 : 99_900);
          assert.equal(getBlackjack(user), null);
          assert.equal(draws.length, 0);
        }
      }
    } finally { Math.random = original; }
  });

  it("settles roulette bets above the old cap and documents the rule without probability labels", () => {
    const original = Math.random;
    try {
      changeBalance("max", 100_000_000);
      Math.random = () => 0;
      playCasino("roulette", "100000000 0", "max");
      assert.equal(getWallet("max")!.balance, 3_600_100_000);
      for (const game of ["slot", "coin", "roulette", "blackjack"]) {
        const help = formatCommandHelp(game);
        assert.match(help, /Rp100[\s\S]*tanpa batas maksimum/i);
        assert.doesNotMatch(help, /Rp50\.000\.000/);
        assert.doesNotMatch(help, /common|55%|65%/i);
      }
    } finally { Math.random = original; }
  });

  it("accepts all as the entire wallet balance in every casino game", () => {
    const original = Math.random;
    const setBalance = (userId: string, target: number) => {
      const current = getWallet(userId)!.balance;
      changeBalance(userId, target - current);
    };
    try {
      assert.equal(validateCasino("slot", "ALL", "all-validate"), null);
      assert.equal(validateCasino("coin", "all cara", "all-validate"), null);
      assert.equal(validateCasino("roulette", "all merah", "all-validate"), null);
      assert.equal(validateCasino("blackjack", "all", "all-validate"), null);
      assert.equal(validateCasino("slot", "all extra", "all-validate") !== null, true);
      assert.match(validateCasino("slot", "semua", "all-validate") ?? "", /Format/);

      setBalance("all-low", 50);
      assert.match(
        validateCasino("slot", "all", "all-low") ?? "",
        /Saldo wallet Rp50 di bawah taruhan minimal Rp100/,
      );
      setBalance("all-zero", 0);
      assert.match(
        validateCasino("coin", "all cara", "all-zero") ?? "",
        /Saldo wallet Rp0 di bawah taruhan minimal Rp100/,
      );

      Math.random = () => 0.9;
      setBalance("all-slot-lose", 100_000);
      const slotLoss = playCasinoResult("slot", "all", "all-slot-lose");
      assert.equal(slotLoss.bet, 100_000);
      assert.match(slotLoss.message, /Belum menang/);
      assert.equal(getWallet("all-slot-lose")?.balance, 0);

      Math.random = () => 0;
      setBalance("all-slot-win", 100_000);
      const slotWin = playCasinoResult("slot", "all", "all-slot-win");
      assert.equal(slotWin.bet, 100_000);
      assert.match(slotWin.message, /Menang Rp500\.000/);
      assert.equal(getWallet("all-slot-win")?.balance, 500_000);

      setBalance("all-coin", 100_000);
      const coin = playCasinoResult("coin", "all cara", "all-coin");
      assert.equal(coin.bet, 100_000);
      assert.match(coin.message, /Menang Rp100\.000/);
      assert.equal(getWallet("all-coin")?.balance, 200_000);

      setBalance("all-roulette", 100_000);
      const roulette = playCasinoResult("roulette", "all merah", "all-roulette");
      assert.equal(roulette.bet, 100_000);
      assert.match(roulette.message, /Menang Rp100\.000/);
      assert.equal(getWallet("all-roulette")?.balance, 200_000);

      Math.random = () => 0.9;
      setBalance("all-blackjack", 50_000);
      const started = playCasinoResult("blackjack", "all", "all-blackjack");
      assert.equal(started.bet, 50_000);
      assert.match(started.message, /Kartu kamu/);
      assert.equal(getBlackjack("all-blackjack")?.bet, 50_000);
      assert.equal(getWallet("all-blackjack")?.balance, 0);
      const settled = playCasinoResult("blackjack", "stand", "all-blackjack");
      assert.match(settled.message, /Taruhan kalah/);
      assert.equal(getBlackjack("all-blackjack"), null);
      assert.equal(getWallet("all-blackjack")?.balance, 0);
    } finally {
      Math.random = original;
      clearBlackjack("all-blackjack");
    }
  });

  it("enforces three requests per fixed window", () => {
    process.env.RATE_LIMIT = "3";
    assert.equal(checkRateLimit("telegram", "u", 0).allowed, true);
    assert.equal(checkRateLimit("telegram", "u", 1).allowed, true);
    assert.equal(checkRateLimit("telegram", "u", 2).allowed, true);
    assert.equal(checkRateLimit("telegram", "u", 3).allowed, false);
  });
});
