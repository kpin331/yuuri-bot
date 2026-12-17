import { getCommandPrefix, getOwnerPrefix } from "../../../lib/config.js";
import {
  findWaUsersByName,
  getWaDisplayName,
  hasWaUser,
  isWaRegistered,
  resolveWaUserId,
} from "../../../lib/db.js";
import { addMoneyMessage, bankMessage, exchangePointsMessage, loanMessage, parseMoneyAmount, payOffAllLoansMessage, transferMessage } from "../../../lib/economy.js";
import { maybeSendEasterEgg } from "../easter-egg.js";
import { isLidJid, jidDigits } from "../identity.js";
import { extractMentionedJids } from "../message.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

interface TargetLookup {
  kind: "ok" | "invalid" | "ambiguous";
  targetId: string | null;
  amount: number | null;
  query?: string;
  matches?: Array<{ userId: string; name: string | null }>;
}

function normalizeTargetId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^lid:\d+$/i.test(trimmed)) return resolveWaUserId(trimmed.toLowerCase());
  if (/^\d+$/.test(trimmed)) return resolveWaUserId(trimmed);
  if (trimmed.includes("@")) {
    const digits = jidDigits(trimmed);
    if (!digits) return null;
    const isLid = isLidJid(trimmed) || trimmed.toLowerCase().includes("@lid");
    return resolveWaUserId(isLid ? `lid:${digits}` : digits);
  }
  return null;
}

function isKnownTarget(userId: string): boolean {
  return hasWaUser(userId) || isWaRegistered(userId);
}

function lookupTransferTarget(message: IncomingMessage, args: string): TargetLookup {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  const amount = parseMoneyAmount(parts.at(-1) ?? "");
  if (amount === null || amount < 1) return { kind: "invalid", targetId: null, amount: null };

  const targetText = parts.slice(0, -1).join(" ").replace(/^['"]|['"]$/g, "").trim();
  const mentions = extractMentionedJids(message.message);
  let targetId: string | null = null;

  if (mentions.length > 0) {
    targetId = normalizeTargetId(mentions[0]);
  } else if (!targetText && message.quoted) {
    const jid = message.quoted.key.participant ?? (!message.isGroup ? message.quoted.key.remoteJid : undefined);
    targetId = normalizeTargetId(jid);
  } else if (/^(?:\d+|lid:\d+)$/i.test(targetText)) {
    const resolved = normalizeTargetId(targetText);
    if (resolved && isKnownTarget(resolved)) targetId = resolved;
  } else if (targetText) {
    const matches = findWaUsersByName(targetText);
    if (matches.length === 1 && isKnownTarget(matches[0]!)) {
      targetId = matches[0]!;
    } else if (matches.length > 1) {
      return {
        kind: "ambiguous",
        targetId: null,
        amount,
        query: targetText,
        matches: matches.map((userId) => ({ userId, name: getWaDisplayName(userId) })),
      };
    }
  }

  if (!targetId) return { kind: "invalid", targetId: null, amount, query: targetText };
  return { kind: "ok", targetId, amount, query: targetText };
}

function makeTransferCommand(ownerGrant: boolean): WaCommand["run"] {
  return async ({ message, args }) => {
    const prefix = ownerGrant ? getOwnerPrefix() : getCommandPrefix();
    const reply = replyTo(message);
    const result = lookupTransferTarget(message, args);

    if (result.kind === "ambiguous") {
      const lines = [
        `Nama "${result.query ?? ""}" cocok dengan lebih dari satu pengguna:`,
        ...(result.matches ?? []).map((match) => `- ${match.userId}${match.name ? ` (${match.name})` : ""}`),
        "Gunakan ID atau nomor tersebut.",
      ];
      await sendText(reply, lines.join("\n"));
      return;
    }

    if (result.kind !== "ok" || !result.targetId || result.amount === null) {
      await sendText(reply, ownerGrant
        ? `Cara pakai: balas pesan target dengan ${prefix}addmoney <jumlah>, atau ${prefix}addmoney <@mention|nama|ID> <jumlah>.`
        : `Cara pakai: balas pesan target dengan ${prefix}tf <jumlah>, atau ${prefix}tf <@mention|nama|ID> <jumlah>.`);
      return;
    }

    let successAmount: number | null = null;
    const response = ownerGrant
      ? addMoneyMessage(result.targetId, result.amount, (amount) => { successAmount = amount; })
      : transferMessage(message.userId, result.targetId, result.amount, (amount) => { successAmount = amount; });
    await sendText(reply, response);
    await maybeSendEasterEgg(reply, successAmount);
  };
}

export const economyCommands: WaCommand[] = [
  {
    name: "tukar",
    free: true,
    run: async ({ message, args }) => {
      const reply = replyTo(message);
      let successAmount: number | null = null;
      const response = exchangePointsMessage(message.userId, args, getCommandPrefix(), (amount) => { successAmount = amount; });
      await sendText(reply, response);
      await maybeSendEasterEgg(reply, successAmount);
    },
  },
  {
    name: "bank",
    free: true,
    run: async ({ message, args }) => {
      const reply = replyTo(message);
      let successAmount: number | null = null;
      const response = bankMessage(message.userId, args, getCommandPrefix(), (amount) => { successAmount = amount; });
      await sendText(reply, response);
      await maybeSendEasterEgg(reply, successAmount);
    },
  },
  { name: "tf", aliases: ["transfer"], free: true, run: makeTransferCommand(false) },
  { name: "addmoney", ownerOnly: true, free: true, run: makeTransferCommand(true) },
  {
    name: "pinjam",
    free: true,
    run: async ({ message, args }) => {
      const reply = replyTo(message);
      let successAmount: number | null = null;
      const response = loanMessage("whatsapp", message.userId, args, getCommandPrefix(), Date.now(), (amount) => { successAmount = amount; });
      await sendText(reply, response);
      await maybeSendEasterEgg(reply, successAmount);
    },
  },
  {
    name: "lunas",
    free: true,
    run: async ({ message }) => {
      const reply = replyTo(message);
      let successAmount: number | null = null;
      const response = payOffAllLoansMessage("whatsapp", message.userId, Date.now(), (amount) => { successAmount = amount; });
      await sendText(reply, response);
      await maybeSendEasterEgg(reply, successAmount);
    },
  },
];
