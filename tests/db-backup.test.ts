import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, it } from "node:test";
import { backupDatabase, backupFileName, nextBackupDelayMs, pruneOldBackups } from "../src/lib/db-backup.js";
import { closeDatabase, initDatabase, recordWaIncoming } from "../src/lib/db.js";

const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "yuuri-backup-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  closeDatabase();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("database backup", () => {
  it("writes a consistent snapshot to a date and time filename", async () => {
    const root = tempRoot();
    initDatabase(join(root, "source.db"));
    recordWaIncoming({ userId: "628123", displayName: "Tester", command: "menu", at: Date.UTC(2026, 11, 6, 17, 15, 32) });

    const at = Date.UTC(2026, 11, 6, 17, 15, 32);
    const backupDirectory = join(root, "backups");
    const result = await backupDatabase({ directory: backupDirectory, at, timeZone: "Asia/Jakarta" });

    assert.equal(result.path, join(backupDirectory, "bot-2026-12-07_00-15-32.db"));
    assert.equal(result.bytes, statSync(result.path).size);
    assert.ok(result.bytes > 0);

    const copy = new DatabaseSync(result.path, { readOnly: true });
    try {
      const row = copy.prepare("SELECT COUNT(*) AS total FROM wa_users").get();
      assert.equal(Number(row?.total ?? 0), 1);
      const integrity = copy.prepare("PRAGMA integrity_check").get();
      assert.equal(String(integrity?.integrity_check ?? ""), "ok");
    } finally {
      copy.close();
    }
  });

  it("adds a suffix instead of overwriting a backup with the same timestamp", async () => {
    const root = tempRoot();
    initDatabase(join(root, "source.db"));
    const at = Date.UTC(2026, 11, 6, 17, 15, 32);
    const backupDirectory = join(root, "backups");

    const first = await backupDatabase({ directory: backupDirectory, at, timeZone: "UTC" });
    const second = await backupDatabase({ directory: backupDirectory, at, timeZone: "UTC" });

    assert.equal(first.path, join(backupDirectory, "bot-2026-12-06_17-15-32.db"));
    assert.equal(second.path, join(backupDirectory, "bot-2026-12-06_17-15-32-1.db"));
  });

  it("refuses to back up before the database is ready", async () => {
    closeDatabase();
    await assert.rejects(
      () => backupDatabase({ directory: tempRoot() }),
      /belum siap/i,
    );
  });

  it("removes backups older than the retention window and leaves other files", () => {
    const root = tempRoot();
    const keep = join(root, "bot-2026-12-07_10-00-00.db");
    const old = join(root, "bot-2026-12-01_10-00-00.db");
    const note = join(root, "catatan.txt");
    writeFileSync(keep, "keep");
    writeFileSync(old, "old");
    writeFileSync(note, "note");

    const oldTime = new Date(Date.UTC(2026, 11, 1, 10, 0, 0));
    utimesSync(old, oldTime, oldTime);

    const removed = pruneOldBackups(root, 3, Date.UTC(2026, 11, 7, 10, 0, 0));

    assert.deepEqual(removed, ["bot-2026-12-01_10-00-00.db"]);
    assert.equal(existsSync(keep), true);
    assert.equal(existsSync(old), false);
    assert.equal(existsSync(note), true);
  });

  it("formats the filename in the configured timezone", () => {
    assert.equal(
      backupFileName(Date.UTC(2026, 11, 6, 17, 15, 32), "Asia/Jakarta"),
      "bot-2026-12-07_00-15-32.db",
    );
    assert.equal(
      backupFileName(Date.UTC(2026, 0, 1, 12, 5, 9), "UTC"),
      "bot-2026-01-01_12-05-09.db",
    );
  });

  it("keeps the backup interval between 10 and 20 minutes", () => {
    assert.equal(nextBackupDelayMs(() => 0), 10 * 60_000);
    assert.equal(nextBackupDelayMs(() => 1), 20 * 60_000);
    const middle = nextBackupDelayMs(() => 0.5);
    assert.ok(middle >= 10 * 60_000 && middle <= 20 * 60_000);
  });
});
