import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import * as sqlite from "node:sqlite";
import { getTimezone, getBackupDirectory, getBackupRetentionDays } from "./config.js";
import { getDb } from "./db.js";
import { tzTimestampKey } from "../core/time.js";
import { writeLog } from "./runtime.js";

const MIN_INTERVAL_MS = 10 * 60_000;
const MAX_INTERVAL_MS = 20 * 60_000;
const RETRY_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_FILE = /^bot-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)?\.db$/;
const TEMP_FILE = /^bot-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d+)?\.db\.tmp$/;

type OpenDatabase = NonNullable<ReturnType<typeof getDb>>;
type SqliteBackup = (source: OpenDatabase, path: string) => Promise<number>;

export interface BackupResult {
  path: string;
  bytes: number;
}

export interface DatabaseBackupOptions {
  directory?: string;
  at?: number;
  timeZone?: string;
}

export interface BackupSchedulerOptions {
  directory?: string;
  retentionDays?: number;
  minIntervalMs?: number;
  maxIntervalMs?: number;
  retryMs?: number;
  now?: () => number;
}

export function backupFileName(at: number, timeZone: string = getTimezone()): string {
  return `bot-${tzTimestampKey(at, timeZone)}.db`;
}

function uniqueBackupPath(directory: string, fileName: string): string {
  let candidate = join(directory, fileName);
  if (!existsSync(candidate)) return candidate;
  const stem = fileName.slice(0, -3);
  let index = 1;
  while (existsSync(candidate)) {
    candidate = join(directory, `${stem}-${index}.db`);
    index += 1;
  }
  return candidate;
}

async function writeSnapshot(database: OpenDatabase, target: string): Promise<void> {
  const backup = (sqlite as { backup?: SqliteBackup }).backup;
  if (typeof backup === "function") {
    await backup(database, target);
    return;
  }
  database.prepare("VACUUM INTO ?").run(target);
}

export async function backupDatabase(options: DatabaseBackupOptions = {}): Promise<BackupResult> {
  const database = getDb();
  if (!database) throw new Error("Basis data belum siap untuk dicadangkan.");

  const directory = options.directory ?? getBackupDirectory();
  const at = options.at ?? Date.now();
  const timeZone = options.timeZone ?? getTimezone();
  mkdirSync(directory, { recursive: true });

  const target = uniqueBackupPath(directory, backupFileName(at, timeZone));
  const temporary = `${target}.tmp`;
  rmSync(temporary, { force: true });
  try {
    await writeSnapshot(database, temporary);
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }

  return { path: target, bytes: statSync(target).size };
}

export function pruneOldBackups(
  directory: string,
  retentionDays: number,
  at: number = Date.now(),
): string[] {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return [];
  const cutoff = at - retentionDays * DAY_MS;

  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }

  const removed: string[] = [];
  for (const name of names) {
    if (!BACKUP_FILE.test(name) && !TEMP_FILE.test(name)) continue;
    const path = join(directory, name);
    try {
      const info = statSync(path);
      if (!info.isFile() || info.mtimeMs >= cutoff) continue;
      unlinkSync(path);
      removed.push(name);
    } catch {
      // Skip files that disappear or cannot be removed.
    }
  }
  return removed;
}

function randomDelay(minIntervalMs: number, maxIntervalMs: number, random: () => number): number {
  const span = Math.max(0, maxIntervalMs - minIntervalMs);
  const value = Math.min(1 - Number.EPSILON, Math.max(0, random()));
  return minIntervalMs + Math.floor(value * (span + 1));
}

export function nextBackupDelayMs(random: () => number = Math.random): number {
  return randomDelay(MIN_INTERVAL_MS, MAX_INTERVAL_MS, random);
}

export function startDatabaseBackupScheduler(options: BackupSchedulerOptions = {}): () => Promise<void> {
  const directory = options.directory ?? getBackupDirectory();
  const retentionDays = options.retentionDays ?? getBackupRetentionDays();
  const minIntervalMs = options.minIntervalMs ?? MIN_INTERVAL_MS;
  const maxIntervalMs = options.maxIntervalMs ?? MAX_INTERVAL_MS;
  const retryMs = options.retryMs ?? RETRY_MS;
  const now = options.now ?? Date.now;

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;

  const schedule = (delayMs: number): void => {
    if (stopped) return;
    timer = setTimeout(() => { void run(); }, delayMs);
    timer.unref();
  };

  const run = async (): Promise<void> => {
    if (stopped || running) return;
    const started = now();
    const task = (async (): Promise<void> => {
      try {
        const result = await backupDatabase({ directory, at: now(), timeZone: getTimezone() });
        writeLog("BACKUP", `status=success file=${basename(result.path)} bytes=${result.bytes} duration_ms=${now() - started}`);
        try {
          const removed = pruneOldBackups(directory, retentionDays, now());
          if (removed.length > 0) writeLog("BACKUP", `status=pruned files=${removed.length}`);
        } catch (error) {
          writeLog("BACKUP", `status=prune_failed reason=${error instanceof Error ? error.message : String(error)}`);
        }
        schedule(randomDelay(minIntervalMs, maxIntervalMs, Math.random));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        writeLog("BACKUP", `status=failed reason=${reason} duration_ms=${now() - started}`);
        console.error("Backup basis data gagal:", error);
        schedule(retryMs);
      } finally {
        running = null;
      }
    })();
    running = task;
    await task;
  };

  pruneOldBackups(directory, retentionDays, now());
  schedule(randomDelay(minIntervalMs, maxIntervalMs, Math.random));

  return async (): Promise<void> => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (running) await running;
  };
}
