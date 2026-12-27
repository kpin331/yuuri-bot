import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getWallet } from "../src/lib/casino-storage.js";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  JOB_CATALOG,
  applyJob,
  findJob,
  getActiveJob,
  getDueJobs,
  isWorkAllowedCommand,
  jobApplyMessage,
  jobCompletionText,
  jobListMessage,
  jobStatusMessage,
  settleDueJob,
  startJobScheduler,
  workingLockMessage,
} from "../src/lib/jobs.js";
import { applySurvivalDelta, getSurvival } from "../src/lib/survival.js";

const MINUTE = 60_000;

function createWallet(userId: string): number {
  const wallet = getWallet(userId);
  assert.ok(wallet);
  return wallet.balance;
}

describe("jobs catalog and settlement", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
  });

  afterEach(() => closeDatabase());

  it("defines 15 unique professions from 1 to 5 minutes with Rp4.000 to Rp40.000 pay", () => {
    assert.equal(JOB_CATALOG.length, 15);
    assert.equal(new Set(JOB_CATALOG.map((job) => job.id)).size, 15);
    assert.equal(new Set(JOB_CATALOG.map((job) => job.name)).size, 15);
    assert.deepEqual(
      [...new Set(JOB_CATALOG.map((job) => job.durationMs))].sort((a, b) => a - b),
      [1, 2, 3, 4, 5].map((minute) => minute * MINUTE),
    );
    const salaries = JOB_CATALOG.map((job) => job.salary);
    assert.equal(Math.min(...salaries), 4_000);
    assert.equal(Math.max(...salaries), 40_000);
    assert.equal(new Set(JOB_CATALOG.map((job) => JSON.stringify(job.drain))).size, 15);
    for (const job of JOB_CATALOG) {
      assert.ok(job.id.length > 0);
      assert.ok(job.name.length > 0);
      assert.ok(Number.isSafeInteger(job.salary) && job.salary > 0);
      assert.ok(job.durationMs >= MINUTE && job.durationMs <= 5 * MINUTE);
      for (const value of Object.values(job.drain)) {
        assert.ok(Number.isInteger(value) && value >= 0 && value <= 100);
      }
      assert.ok(Object.values(job.drain).some((value) => value > 0));
    }

    assert.equal(findJob("KURIR")?.id, "kurir");
    assert.equal(findJob("  kurir  ")?.id, "kurir");
    assert.equal(findJob("kurir")?.name, "Kurir");
    assert.equal(findJob("tidak ada"), null);
    assert.equal(findJob(""), null);
  });

  it("starts a job once, rejects a second job, and lists due jobs by end time", () => {
    const start = 1_000_000;
    const started = applyJob("worker", "chat-a", "kurir", start);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    assert.equal(started.job.id, "kurir");
    assert.equal(started.active.startedAt, start);
    assert.equal(started.active.endsAt, start + MINUTE);
    assert.equal(started.active.salary, 4_000);
    assert.deepEqual(started.active.drain, started.job.drain);
    assert.deepEqual(getActiveJob("worker"), started.active);

    const second = applyJob("worker", "chat-b", "dokter", start + 1_000);
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.reason, "working");
      if (second.reason === "working") assert.deepEqual(second.active, started.active);
    }
    const unknown = applyJob("other", "chat-a", "astronot", start);
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.reason, "unknown");

    assert.deepEqual(getDueJobs(start + MINUTE - 1), []);
    assert.equal(getDueJobs(start + MINUTE).length, 1);
    assert.equal(getDueJobs(start + MINUTE)[0]?.userId, "worker");
  });

  it("pays the salary once and applies profession drains at settlement", () => {
    const start = 5_000_000;
    const job = findJob("tukang");
    assert.ok(job);
    const walletBefore = createWallet("builder");
    const started = applyJob("builder", "chat-builder", "tukang", start);
    assert.equal(started.ok, true);

    assert.equal(settleDueJob("builder", start + job.durationMs - 1), null);
    assert.equal(createWallet("builder"), walletBefore);

    const settled = settleDueJob("builder", start + job.durationMs);
    assert.ok(settled);
    assert.equal(settled.completedAt, start + job.durationMs);
    assert.equal(settled.job.name, "Tukang Bangunan");
    assert.equal(settled.wallet.balance, walletBefore + job.salary);
    assert.deepEqual(settled.stats, {
      hunger: 100 - job.drain.hunger,
      thirst: 100 - job.drain.thirst,
      blood: 100 - job.drain.blood,
      sanity: 100 - job.drain.sanity,
      addiction: 0,
    });
    assert.equal(getActiveJob("builder"), null);
    assert.equal(settleDueJob("builder", start + job.durationMs + 1), null);
    assert.equal(createWallet("builder"), walletBefore + job.salary);
  });

  it("clamps body drains and credits a frozen wallet", () => {
    const start = 8_000_000;
    const miner = findJob("penambang");
    assert.ok(miner);
    applySurvivalDelta("miner", { hunger: -95, thirst: -99, blood: -99, sanity: -95, addiction: 25 }, start);
    const before = createWallet("miner");
    getDb()?.prepare("UPDATE casino_wallets SET balance_frozen = 1 WHERE user_id = ?").run("miner");
    assert.equal(applyJob("miner", "chat-miner", "penambang", start).ok, true);

    const settled = settleDueJob("miner", start + miner.durationMs);
    assert.ok(settled);
    assert.equal(settled.wallet.balance, before + miner.salary);
    assert.deepEqual(getSurvival("miner"), {
      hunger: 0,
      thirst: 0,
      blood: 0,
      sanity: 0,
      addiction: 25,
    });
  });

  it("notifies the work chat from the scheduler and pays only due jobs", async () => {
    const now = Date.now();
    const started = applyJob("sched", "group@g.us", "kasir", now - 5 * MINUTE);
    assert.equal(started.ok, true);
    assert.equal(applyJob("future", "chat-future", "dokter", now).ok, true);

    const sent: Array<{ chatId: string; text: string }> = [];
    const stop = startJobScheduler(
      async (chatId, text) => {
        sent.push({ chatId, text });
      },
      60_000,
      () => true,
    );
    try {
      for (let attempt = 0; attempt < 20 && sent.length === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      stop();
    }

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.chatId, "group@g.us");
    assert.match(sent[0]?.text ?? "", /Kerja selesai sebagai Kasir/);
    assert.match(sent[0]?.text ?? "", /Rp8\.500/);
    assert.equal(getActiveJob("sched"), null);
    assert.equal(createWallet("sched"), 100_000 + 8_500);
    assert.ok(getActiveJob("future"));
  });

  it("formats job messages and marks allowed work-mode commands", () => {
    const list = jobListMessage(".");
    assert.equal(list.split("\n").filter((line) => line.startsWith("- ")).length, 15);
    assert.match(list, /- kurir \(Kurir\): 1 menit, gaji Rp4\.000/);
    assert.match(list, /- penambang \(Penambang\): 5 menit, gaji Rp40\.000/);
    assert.match(list, /\.job apply <profesi>/);

    const started = applyJob("msg", "chat-msg", "kasir", 10_000_000);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    assert.match(jobApplyMessage(started, ".", 10_000_000), /mulai bekerja sebagai Kasir selama 2 menit/);
    const working = applyJob("msg", "chat-msg", "dokter", 10_000_000);
    assert.match(jobApplyMessage(working, ".", 10_015_000), /masih bekerja sebagai Kasir\. Sisa waktu: 1 menit 45 detik/);
    assert.match(jobApplyMessage({ ok: false, reason: "unknown" }, "."), /Profesi tidak ditemukan/);
    assert.match(jobApplyMessage({ ok: false, reason: "not-ready" }, "."), /belum siap/);

    assert.match(jobStatusMessage(started.active, ".", 10_030_000), /Sisa waktu: 1 menit 30 detik/);
    assert.match(jobStatusMessage(null, "."), /tidak bekerja/);
    assert.match(workingLockMessage(started.active, 10_030_000), /masih bekerja sebagai Kasir.*1 menit 30 detik/);

    const settled = settleDueJob("msg", 10_000_000 + 2 * MINUTE);
    assert.ok(settled);
    const completion = jobCompletionText(settled);
    assert.match(completion, /Rp8\.500 masuk ke saldo wallet/);
    assert.match(completion, /Saldo wallet: Rp108\.500/);
    assert.match(completion, /rasa lapar 97%, rasa haus 96%, darah 98%, kewarasan 93%/);

    for (const name of ["menu", "help", "info", "userinfo", "leaderboard", "me", "job", "dl", "ig", "x", "fb", "tt", "play"]) {
      assert.equal(isWorkAllowedCommand(name), true, `${name} should stay available while working`);
    }
    for (const name of ["slot", "coin", "roulette", "blackjack", "makan", "minum", "istirahat", "daftar", "wordle", "tf", "s", "brat", "pin"]) {
      assert.equal(isWorkAllowedCommand(name), false, `${name} should be blocked while working`);
    }
  });

  it("returns safe no-ops when storage is not ready", () => {
    closeDatabase();
    assert.equal(applyJob("u", "chat", "kurir").ok, false);
    const result = applyJob("u", "chat", "kurir");
    if (!result.ok) assert.equal(result.reason, "not-ready");
    assert.equal(getActiveJob("u"), null);
    assert.deepEqual(getDueJobs(), []);
    assert.equal(settleDueJob("u"), null);
  });
});
