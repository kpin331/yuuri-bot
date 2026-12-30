import { playCasinoResult, validateCasino, type CasinoGame } from "../../../lib/casino.js";
import { getWallet } from "../../../lib/casino-storage.js";
import { getGamblingPlays } from "../../../lib/addiction.js";
import { notifyAchievementKey } from "../achievements.js";
import { maybeSendEasterEgg } from "../easter-egg.js";
import { replyTo, sendText } from "../reply.js";
import type { WaCommand } from "../types.js";

export const GAMBLER_ACHIEVEMENT_PLAYS = 100;

function command(name: string, game: CasinoGame): WaCommand {
  return {
    name,
    quotaCost: 3,
    validate: (args, userId) => validateCasino(game, args, userId),
    run: async ({ message, args }) => {
      const reply = replyTo(message);
      const playsBefore = getGamblingPlays(message.userId);
      const result = playCasinoResult(game, args, message.userId);
      const playsAfter = getGamblingPlays(message.userId);
      await sendText(reply, result.message);
      await maybeSendEasterEgg(reply, result.bet);
      if (playsBefore < GAMBLER_ACHIEVEMENT_PLAYS && playsAfter >= GAMBLER_ACHIEVEMENT_PLAYS) {
        await notifyAchievementKey(message, "sundays");
      }
    },
  };
}

export const casinoCommands: WaCommand[] = [
  command("slot", "slot"),
  { ...command("coin", "coin"), aliases: ["coinflip"] },
  command("roulette", "roulette"),
  command("blackjack", "blackjack"),
  {
    name: "wallet",
    free: true,
    run: async ({ message }) => {
      const wallet = getWallet(message.userId);
      await sendText(replyTo(message), wallet
        ? `💰 Saldo virtual: Rp${wallet.balance.toLocaleString("id-ID")}\n⭐ Point: ${wallet.points}`
        : "Penyimpanan kasino belum siap.");
    },
  },
];
