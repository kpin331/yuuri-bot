import { formatWait } from "../core/time.js";
import { getWallet, type Wallet } from "./casino-storage.js";
import { getDb } from "./db.js";
import { applySurvivalDelta, type SurvivalStats } from "./survival.js";

export interface JobDrain {
  hunger: number;
  thirst: number;
  blood: number;
  sanity: number;
}

export interface JobDefinition {
  id: string;
  name: string;
  durationMs: number;
  salary: number;
  drain: JobDrain;
}

export interface ActiveJob {
  userId: string;
  jobId: string;
  name: string;
  chatId: string;
  startedAt: number;
  endsAt: number;
  salary: number;
  drain: JobDrain;
}

export interface JobSettlement {
  job: ActiveJob;
  stats: SurvivalStats;
  wallet: Wallet;
  completedAt: number;
}

export type JobApplyResult =
  | { ok: true; job: JobDefinition; active: ActiveJob }
  | { ok: false; reason: "not-ready" | "unknown" }
  | { ok: false; reason: "working"; active: ActiveJob };

const MINUTE = 60_000;

export const JOB_CATALOG: readonly JobDefinition[] = Object.freeze([
  { id: "kurir", name: "Kurir", durationMs: MINUTE, salary: 4_000, drain: { hunger: 6, thirst: 8, blood: 2, sanity: 0 } },
  { id: "barista", name: "Barista", durationMs: MINUTE, salary: 4_500, drain: { hunger: 3, thirst: 4, blood: 2, sanity: 4 } },
  { id: "penjaga", name: "Penjaga Malam", durationMs: MINUTE, salary: 5_000, drain: { hunger: 4, thirst: 3, blood: 3, sanity: 6 } },
  { id: "ojek", name: "Ojek Online", durationMs: MINUTE * 2, salary: 8_000, drain: { hunger: 7, thirst: 9, blood: 4, sanity: 2 } },
  { id: "kasir", name: "Kasir", durationMs: MINUTE * 2, salary: 8_500, drain: { hunger: 3, thirst: 4, blood: 2, sanity: 7 } },
  { id: "guru", name: "Guru Les", durationMs: MINUTE * 2, salary: 9_000, drain: { hunger: 3, thirst: 5, blood: 1, sanity: 6 } },
  { id: "koki", name: "Koki", durationMs: MINUTE * 3, salary: 14_000, drain: { hunger: 2, thirst: 6, blood: 4, sanity: 5 } },
  { id: "satpam", name: "Satpam", durationMs: MINUTE * 3, salary: 15_000, drain: { hunger: 6, thirst: 6, blood: 5, sanity: 5 } },
  { id: "tukang", name: "Tukang Bangunan", durationMs: MINUTE * 3, salary: 16_000, drain: { hunger: 8, thirst: 10, blood: 8, sanity: 3 } },
  { id: "perawat", name: "Perawat", durationMs: MINUTE * 4, salary: 22_000, drain: { hunger: 5, thirst: 6, blood: 4, sanity: 9 } },
  { id: "montir", name: "Montir", durationMs: MINUTE * 4, salary: 24_000, drain: { hunger: 7, thirst: 8, blood: 6, sanity: 6 } },
  { id: "programmer", name: "Programmer", durationMs: MINUTE * 4, salary: 26_000, drain: { hunger: 5, thirst: 7, blood: 2, sanity: 12 } },
  { id: "dokter", name: "Dokter", durationMs: MINUTE * 5, salary: 32_000, drain: { hunger: 6, thirst: 7, blood: 4, sanity: 12 } },
  { id: "pilot", name: "Pilot", durationMs: MINUTE * 5, salary: 36_000, drain: { hunger: 5, thirst: 8, blood: 4, sanity: 14 } },
  { id: "penambang", name: "Penambang", durationMs: MINUTE * 5, salary: 40_000, drain: { hunger: 10, thirst: 12, blood: 12, sanity: 10 } },
]);

export const WORK_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  "menu",
  "help",
  "info",
  "owner",
  "userinfo",
  "cara-pakai",
  "cara_pakai",
  "ping",
  "neoping",
  "groupinfo",
  "quota",
  "rank",
  "leaderboard",
  "wallet",
  "me",
  "job",
  "dl",
  "ig",
  "x",
  "fb",
  "tt",
  "play",
  "status",
  "sys",
]);

const money = (amount: number): string => `Rp${amount.toLocaleString("id-ID")}`;

const DRAIN_LABELS: ReadonlyArray<[keyof JobDrain, string]> = [
  ["hunger", "rasa lapar"],
  ["thirst", "rasa haus"],
  ["blood", "darah"],
  ["sanity", "kewarasan"],
];

function durationLabel(durationMs: number): string {
  return `${Math.round(durationMs / MINUTE)} menit`;
}

function drainSummary(drain: JobDrain): string {
  return DRAIN_LABELS
    .filter(([key]) => drain[key] > 0)
    .map(([key, label]) => `${label} -${drain[key]}%`)
    .join(", ");
}

function statsSummary(stats: SurvivalStats): string {
  return `rasa lapar ${stats.hunger}%, rasa haus ${stats.thirst}%, darah ${stats.blood}%, kewarasan ${stats.sanity}%, kecanduan judi ${stats.addiction}%`;
}

function remainingSeconds(job: ActiveJob, now: number): number {
  return Math.max(0, Math.ceil((job.endsAt - now) / 1000));
}

function mapActiveJob(row: Record<string, unknown>): ActiveJob {
  const jobId = String(row.job_id);
  const definition = JOB_CATALOG.find((job) => job.id === jobId);
  return {
    userId: String(row.user_id),
    jobId,
    name: definition?.name ?? jobId,
    chatId: String(row.chat_id),
    startedAt: Number(row.started_at),
    endsAt: Number(row.ends_at),
    salary: Number(row.salary),
    drain: {
      hunger: Number(row.hunger_drain),
      thirst: Number(row.thirst_drain),
      blood: Number(row.blood_drain),
      sanity: Number(row.sanity_drain),
    },
  };
}

export function findJob(query: string): JobDefinition | null {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return null;
  return JOB_CATALOG.find(
    (job) => job.id.toLowerCase() === normalized || job.name.toLowerCase() === normalized,
  ) ?? null;
}

export function isWorkAllowedCommand(name: string): boolean {
  return WORK_ALLOWED_COMMANDS.has(name.trim().toLowerCase());
}

export function getActiveJob(userId: string): ActiveJob | null {
  const db = getDb();
  if (!db) return null;
  const row = db.prepare("SELECT * FROM wa_jobs WHERE user_id = ?").get(userId);
  return row ? mapActiveJob(row as Record<string, unknown>) : null;
}

export function applyJob(
  userId: string,
  chatId: string,
  profession: string,
  at: number = Date.now(),
): JobApplyResult {
  const db = getDb();
  if (!db) return { ok: false, reason: "not-ready" };
  const job = findJob(profession);
  if (!job) return { ok: false, reason: "unknown" };
  settleDueJob(userId, at);

  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = getActiveJob(userId);
    if (existing) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "working", active: existing };
    }
    db.prepare(
      `INSERT INTO wa_jobs (
        user_id, job_id, chat_id, started_at, ends_at, salary,
        hunger_drain, thirst_drain, blood_drain, sanity_drain
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      userId,
      job.id,
      chatId,
      at,
      at + job.durationMs,
      job.salary,
      job.drain.hunger,
      job.drain.thirst,
      job.drain.blood,
      job.drain.sanity,
    );
    const active = getActiveJob(userId);
    if (!active) throw new Error("Pekerjaan tidak tersedia setelah dibuat.");
    db.exec("COMMIT");
    return { ok: true, job, active };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getDueJobs(now: number = Date.now()): ActiveJob[] {
  const db = getDb();
  if (!db) return [];
  return db
    .prepare("SELECT * FROM wa_jobs WHERE ends_at <= ? ORDER BY ends_at, user_id")
    .all(now)
    .map((row) => mapActiveJob(row as Record<string, unknown>));
}

export function settleDueJob(userId: string, now: number = Date.now()): JobSettlement | null {
  const db = getDb();
  if (!db) return null;
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare("SELECT * FROM wa_jobs WHERE user_id = ? AND ends_at <= ?")
      .get(userId, now);
    if (!row) {
      db.exec("ROLLBACK");
      return null;
    }
    const job = mapActiveJob(row as Record<string, unknown>);
    const wallet = getWallet(userId);
    if (!wallet || !Number.isSafeInteger(wallet.balance + job.salary)) {
      db.exec("ROLLBACK");
      return null;
    }
    db.prepare("UPDATE casino_wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ?")
      .run(job.salary, now, userId);
    const stats = applySurvivalDelta(
      userId,
      {
        hunger: -job.drain.hunger,
        thirst: -job.drain.thirst,
        blood: -job.drain.blood,
        sanity: -job.drain.sanity,
      },
      now,
    );
    if (!stats) throw new Error("Kondisi tidak tersedia setelah pekerjaan selesai.");
    db.prepare("DELETE FROM wa_jobs WHERE user_id = ? AND ends_at <= ?").run(userId, now);
    const updatedWallet = getWallet(userId);
    if (!updatedWallet) throw new Error("Wallet tidak tersedia setelah pekerjaan selesai.");
    db.exec("COMMIT");
    return { job, stats, wallet: updatedWallet, completedAt: now };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function jobListMessage(prefix: string): string {
  const lines = ["💼 Daftar profesi:"];
  for (const job of JOB_CATALOG) {
    const drains = drainSummary(job.drain);
    lines.push(
      `- ${job.id} (${job.name}): ${durationLabel(job.durationMs)}, gaji ${money(job.salary)}, beban ${drains || "tidak ada"}.`,
    );
  }
  lines.push(
    "",
    `Mulai: ${prefix}job apply <profesi>. Cek status: ${prefix}job status.`,
  );
  return lines.join("\n");
}

export function jobApplyMessage(
  result: JobApplyResult,
  prefix: string,
  now: number = Date.now(),
): string {
  if (result.ok) {
    return `💼 Kamu mulai bekerja sebagai ${result.job.name} selama ${durationLabel(result.job.durationMs)}. Gaji ${money(result.job.salary)} dibayar saat selesai. Cek sisa waktu dengan ${prefix}job status.`;
  }
  if (result.reason === "working") {
    return `Kamu masih bekerja sebagai ${result.active.name}. Sisa waktu: ${formatWait(remainingSeconds(result.active, now))}.`;
  }
  if (result.reason === "unknown") {
    return `Profesi tidak ditemukan. Lihat daftar dengan ${prefix}job list.`;
  }
  return "Penyimpanan pekerjaan belum siap.";
}

export function jobStatusMessage(
  job: ActiveJob | null,
  prefix: string,
  now: number = Date.now(),
): string {
  if (!job) {
    return `Kamu sedang tidak bekerja. Lihat profesi dengan ${prefix}job list, lalu mulai dengan ${prefix}job apply <profesi>.`;
  }
  const remaining = remainingSeconds(job, now);
  const drains = drainSummary(job.drain);
  return [
    "💼 Status kerja",
    `Profesi: ${job.name}`,
    `Gaji: ${money(job.salary)}`,
    `Sisa waktu: ${remaining > 0 ? formatWait(remaining) : "0 detik"}`,
    `Beban: ${drains || "tidak ada"}`,
  ].join("\n");
}

export function jobCompletionText(settlement: JobSettlement): string {
  const drains = drainSummary(settlement.job.drain);
  return [
    `💼 Kerja selesai sebagai ${settlement.job.name}. Gaji ${money(settlement.job.salary)} masuk ke saldo wallet.`,
    `Saldo wallet: ${money(settlement.wallet.balance)}.`,
    `Beban kerja: ${drains || "tidak ada"}.`,
    `Kondisi: ${statsSummary(settlement.stats)}.`,
  ].join("\n");
}

export function workingLockMessage(job: ActiveJob, now: number = Date.now()): string {
  return `⏳ Kamu masih bekerja sebagai ${job.name}. Perintah itu bisa dipakai lagi dalam ${formatWait(remainingSeconds(job, now))}.`;
}

export type JobSettlementSender = (chatId: string, text: string) => Promise<void>;

export function startJobScheduler(
  send: JobSettlementSender,
  intervalMs: number = 5_000,
  isReady?: () => boolean,
): () => void {
  let stopped = false;
  let running = false;
  const processDue = async (): Promise<void> => {
    if (stopped || running || (isReady && !isReady())) return;
    running = true;
    try {
      for (const due of getDueJobs()) {
        if (stopped) break;
        let settled: JobSettlement | null = null;
        try {
          settled = settleDueJob(due.userId);
        } catch {
          continue;
        }
        if (!settled) continue;
        try {
          await send(settled.job.chatId, jobCompletionText(settled));
        } catch {
          // Payout is committed; a failed notification must not block other jobs.
        }
      }
    } finally {
      running = false;
    }
  };
  const run = (): void => {
    processDue().catch(() => {});
  };
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
