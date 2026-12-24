import { getDb, isDatabaseReady } from "./db.js";

export const INVEST_BROKERS = [
  { name: "AmanPay", percent: 5, durationHours: 24 },
  { name: "AmanPro", percent: 10, durationHours: 24 },
  { name: "MazMax", percent: 20, durationHours: 24 },
] as const;

export type InvestBroker = typeof INVEST_BROKERS[number];

const money = (amount: number): string => `Rp${amount.toLocaleString("id-ID")}`;

export function getBrokerByCode(code: string): InvestBroker | undefined {
  const value = code.trim();
  const idx = INVEST_BROKERS.findIndex((b) => b.name.toLowerCase() === value.toLowerCase());
  if (idx >= 0) return INVEST_BROKERS[idx];
  const num = Number(value);
  if (Number.isInteger(num) && num >= 1 && num <= INVEST_BROKERS.length) {
    return INVEST_BROKERS[num - 1];
  }
  return undefined;
}

export function listBrokersPrompt(): string {
  const lines = ["Daftar Broker Investasi", ""];
  for (const [i, b] of INVEST_BROKERS.entries()) {
    lines.push(`${i + 1}. ${b.name} - ${b.percent}% laba per ${b.durationHours} jam`);
  }
  lines.push(
    "",
    "Balas dengan angka 1-" + INVEST_BROKERS.length + " atau nama broker.",
    "Jumlah minimum: Rp1.000, maksimum: Rp3.000.000",
  );
  return lines.join("\n");
}

export interface InvestmentRow {
  broker: string;
  amount: number;
  percent: number;
  startedAt: number;
  dueAt: number;
}

function rowToInvestment(row: Record<string, unknown>): InvestmentRow {
  return {
    broker: String(row.broker),
    amount: Number(row.amount),
    percent: Number(row.percent),
    startedAt: Number(row.started_at),
    dueAt: Number(row.due_at),
  };
}

export function getActiveInvestment(userId: string): InvestmentRow | null {
  if (!isDatabaseReady()) return null;
  const db = getDb();
  if (!db) return null;
  const row = db
    .prepare(
      "SELECT broker, amount, percent, started_at, due_at FROM user_investments WHERE user_id = ? ORDER BY started_at DESC LIMIT 1",
    )
    .get(userId);
  return row ? rowToInvestment(row as Record<string, unknown>) : null;
}

export function listInvestments(userId: string): InvestmentRow[] {
  if (!isDatabaseReady()) return [];
  const db = getDb();
  if (!db) return [];
  const rows = db
    .prepare(
      "SELECT broker, amount, percent, started_at, due_at FROM user_investments WHERE user_id = ? ORDER BY started_at DESC",
    )
    .all(userId);
  return rows.map((r) => rowToInvestment(r as Record<string, unknown>));
}

export function settleMaturedInvestments(userId: string, now = Date.now()): Array<{
  broker: string;
  principal: number;
  profit: number;
  total: number;
}> {
  if (!isDatabaseReady()) return [];
  const db = getDb();
  if (!db) return [];
  const rows = db
    .prepare(
      "SELECT broker, amount, percent, started_at, due_at FROM user_investments WHERE user_id = ? AND due_at <= ?",
    )
    .all(userId, now);
  if (rows.length === 0) return [];

  const settled: Array<{ broker: string; principal: number; profit: number; total: number }> = [];

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of rows) {
      const broker = String(row.broker);
      const principal = Number(row.amount);
      const percent = Number(row.percent);
      const profit = Math.floor((principal * percent) / 100);
      const total = principal + profit;

      db.prepare("INSERT OR IGNORE INTO casino_wallets(user_id, updated_at) VALUES (?, ?)")
        .run(userId, now);
      db.prepare("UPDATE casino_wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ?")
        .run(total, now, userId);

      db.prepare("DELETE FROM user_investments WHERE user_id = ? AND started_at = ?")
        .run(userId, Number(row.started_at));

      settled.push({ broker, principal, profit, total });
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return settled;
}

export function createInvestment(
  userId: string,
  broker: InvestBroker,
  amount: number,
  now = Date.now(),
): boolean {
  if (!isDatabaseReady()) return false;
  const db = getDb();
  if (!db) return false;
  const dueAt = now + broker.durationHours * 60 * 60 * 1000;
  try {
    db.prepare(
      "INSERT INTO user_investments (user_id, broker, amount, percent, started_at, due_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(userId, broker.name, amount, broker.percent, now, dueAt);
    return true;
  } catch {
    return false;
  }
}

export function formatInvestmentSummary(rows: InvestmentRow[], now = Date.now()): string {
  if (rows.length === 0) return "Anda belum memiliki investasi.";
  const lines = ["Status Investasi Anda", "", "------------------------------"];
  for (const r of rows) {
    const matured = now >= r.dueAt;
    const status = matured ? "Jatuh tempo" : "Aktif";
    const profit = Math.floor((r.amount * r.percent) / 100);
    const total = r.amount + profit;
    lines.push(
      `${r.broker} | ${money(r.amount)} | ${r.percent}% | ${new Date(r.startedAt).toLocaleString()} - ${new Date(r.dueAt).toLocaleString()} | ${status} | Laba potensial: ${money(profit)}`,
    );
  }
  lines.push("------------------------------");
  lines.push("Investasi yang sudah jatuh tempo akan dikreditkan otomatis saat Anda memeriksa status atau memulai investasi baru.");
  return lines.join("\n");
}