import { getCommandPrefix, getOwnerPrefix } from "../../../lib/config.js";
import { parseMoneyAmount } from "../../../lib/economy.js";
import { changeBalance, getWallet, isBalanceFrozen, MAX_TRANSACTION, MIN_TRANSACTION } from "../../../lib/casino-storage.js";
import { isDatabaseReady } from "../../../lib/db.js";
import {
  createInvestment,
  formatInvestmentSummary,
  getActiveInvestment,
  getBrokerByCode,
  listBrokersPrompt,
  listInvestments,
  settleMaturedInvestments,
} from "../../../lib/invest.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage, WaCommand } from "../types.js";

export const INVEST_SESSION_TTL_MS = 2 * 60 * 1000;

export type InvestStage = "broker" | "amount";

export interface InvestSession {
  key: string;
  chatId: string;
  userId: string;
  stage: InvestStage;
  brokerName?: string;
  createdAt: number;
}

export class InvestSessionStore {
  private readonly sessions = new Map<string, InvestSession>();

  constructor(
    private readonly ttlMs: number = INVEST_SESSION_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  private key(chatId: string, userId: string): string {
    return `${chatId}:${userId}`;
  }

  create(input: { chatId: string; userId: string; stage: InvestStage; brokerName?: string }): InvestSession {
    const session: InvestSession = {
      key: this.key(input.chatId, input.userId),
      chatId: input.chatId,
      userId: input.userId,
      stage: input.stage,
      brokerName: input.brokerName,
      createdAt: this.now(),
    };
    this.sessions.set(session.key, session);
    return session;
  }

  get(chatId: string, userId: string): InvestSession | null {
    const key = this.key(chatId, userId);
    const session = this.sessions.get(key);
    if (!session) return null;
    if (this.now() - session.createdAt >= this.ttlMs) {
      this.sessions.delete(key);
      return null;
    }
    return session;
  }

  delete(chatId: string, userId: string): void {
    this.sessions.delete(this.key(chatId, userId));
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const investStore = new InvestSessionStore();

const money = (amount: number): string => `Rp${amount.toLocaleString("id-ID")}`;

function settledSummary(settled: Array<{ broker: string; principal: number; profit: number; total: number }>): string {
  const lines = ["Investasi jatuh tempo dikreditkan:", ""];
  for (const s of settled) {
    lines.push(`${s.broker}: modal ${money(s.principal)} + laba ${money(s.profit)} = ${money(s.total)}`);
  }
  return lines.join("\n");
}

async function showMaturedThenReply(message: IncomingMessage, replyText: string): Promise<void> {
  const reply = replyTo(message);
  const settled = settleMaturedInvestments(message.userId);
  const parts: string[] = [];
  if (settled.length > 0) parts.push(settledSummary(settled));
  if (replyText) parts.push(replyText);
  if (parts.length > 0) await sendText(reply, parts.join("\n\n"));
}

async function askAmount(message: IncomingMessage, brokerName: string): Promise<void> {
  const reply = replyTo(message);
  const broker = getBrokerByCode(brokerName);
  if (!broker) {
    await sendText(reply, "Broker tidak dikenal.");
    return;
  }
  await sendText(
    reply,
    [
      `Broker dipilih: ${broker.name} (${broker.percent}% laba per ${broker.durationHours} jam).`,
      `Masukkan jumlah investasi (${money(MIN_TRANSACTION)} - ${money(MAX_TRANSACTION)}), atau kirim 0 untuk batal.`,
    ].join("\n"),
  );
}

export const investCommand: WaCommand = {
  name: "inv",
  aliases: ["investasi"],
  free: true,
  run: async ({ message, args }) => {
    const reply = replyTo(message);
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap.");
      return;
    }

    await showMaturedThenReply(message, "");

    const active = getActiveInvestment(message.userId);
    if (active) {
      await sendText(
        reply,
        [
          "Masih ada investasi aktif. Tunggu sampai jatuh tempo sebelum investasi baru.",
          "",
          formatInvestmentSummary([active]),
        ].join("\n"),
      );
      return;
    }

    const trimmed = args.trim();
    if (trimmed) {
      const broker = getBrokerByCode(trimmed);
      if (broker) {
        investStore.delete(message.chatId, message.userId);
        investStore.create({ chatId: message.chatId, userId: message.userId, stage: "amount", brokerName: broker.name });
        await askAmount(message, broker.name);
        return;
      }
    }

    investStore.delete(message.chatId, message.userId);
    investStore.create({ chatId: message.chatId, userId: message.userId, stage: "broker" });
    await sendText(reply, listBrokersPrompt());
  },
};

export const statusInvestCommand: WaCommand = {
  name: "status_invest",
  free: true,
  run: async ({ message }) => {
    const reply = replyTo(message);
    if (!isDatabaseReady()) {
      await sendText(reply, "Penyimpanan belum siap.");
      return;
    }
    const settled = settleMaturedInvestments(message.userId);
    const rows = listInvestments(message.userId);
    const parts: string[] = [];
    if (settled.length > 0) parts.push(settledSummary(settled));
    parts.push(formatInvestmentSummary(rows));
    await sendText(reply, parts.join("\n\n"));
  },
};

function isCommandLike(text: string): boolean {
  return (
    text.startsWith(getCommandPrefix()) ||
    text.startsWith(getOwnerPrefix()) ||
    text.startsWith("!")
  );
}

export async function maybeHandleInvestReply(message: IncomingMessage): Promise<boolean> {
  const session = investStore.get(message.chatId, message.userId);
  if (!session) return false;

  const text = message.text.trim();
  if (!text) return false;
  if (isCommandLike(text)) return false;

  const reply = replyTo(message);

  if (session.stage === "broker") {
    const broker = getBrokerByCode(text);
    if (!broker) {
      await sendText(reply, `Pilihan tidak valid. ${listBrokersPrompt()}`);
      return true;
    }
    session.brokerName = broker.name;
    session.stage = "amount";
    await askAmount(message, broker.name);
    return true;
  }

  const broker = session.brokerName ? getBrokerByCode(session.brokerName) : undefined;
  if (!broker) {
    investStore.delete(message.chatId, message.userId);
    await sendText(reply, `Sesi investasi tidak valid. Mulai lagi dengan ${getCommandPrefix()}inv.`);
    return true;
  }

  if (text === "0" || text.toLowerCase() === "batal") {
    investStore.delete(message.chatId, message.userId);
    await sendText(reply, "Investasi dibatalkan.");
    return true;
  }

  const amount = parseMoneyAmount(text);
  if (amount === null || amount < MIN_TRANSACTION || amount > MAX_TRANSACTION) {
    await sendText(
      reply,
      `Jumlah harus berupa Rupiah bulat antara ${money(MIN_TRANSACTION)} dan ${money(MAX_TRANSACTION)}. Kirim 0 untuk batal.`,
    );
    return true;
  }

  if (isBalanceFrozen(message.userId)) {
    investStore.delete(message.chatId, message.userId);
    await sendText(reply, "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.");
    return true;
  }

  const wallet = getWallet(message.userId);
  if (!wallet || wallet.balance < amount) {
    await sendText(reply, `Saldo tidak cukup. Saldo wallet: ${money(wallet?.balance ?? 0)}. Kirim jumlah lain atau 0 untuk batal.`);
    return true;
  }

  const deducted = changeBalance(message.userId, -amount);
  if (!deducted) {
    await sendText(reply, "Gagal memotong saldo wallet. Coba lagi.");
    return true;
  }

  const now = Date.now();
  const created = createInvestment(message.userId, broker, amount, now);
  if (!created) {
    changeBalance(message.userId, amount);
    await sendText(reply, "Gagal menyimpan investasi. Saldo dikembalikan.");
    return true;
  }

  investStore.delete(message.chatId, message.userId);
  const profit = Math.floor((amount * broker.percent) / 100);
  const dueAt = now + broker.durationHours * 60 * 60 * 1000;
  await sendText(
    reply,
    [
      "Investasi berhasil dibuat.",
      "",
      `Broker: ${broker.name}`,
      `Modal: ${money(amount)}`,
      `Laba: ${money(profit)} (${broker.percent}%)`,
      `Total saat jatuh tempo: ${money(amount + profit)}`,
      `Jatuh tempo: ${new Date(dueAt).toLocaleString()}`,
      `Saldo wallet sekarang: ${money(deducted.balance)}`,
      "",
      `Cek status dengan ${getCommandPrefix()}status_invest.`,
    ].join("\n"),
  );
  return true;
}