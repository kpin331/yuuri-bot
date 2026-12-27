import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resetRateLimits } from "../src/core/access.js";
import { formatCommandHelp } from "../src/lib/command-help.js";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import { applyJob, getActiveJob } from "../src/lib/jobs.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { buildMenu } from "../src/platform/whatsapp/commands/menu.js";
import { jobCommand } from "../src/platform/whatsapp/commands/job.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentContent {
  text?: string;
  image?: Buffer;
  caption?: string;
}

const previousEveryone = process.env.EVERYONE;
const previousPrefix = process.env.COMMAND_PREFIX;
const previousOwner = process.env.OWNER_NUMBER;
const previousRegister = process.env.REGISTER_ONLY;

function createMessage(text: string, userId = "628111") {
  const sent: Array<{ jid: string; content: SentContent }> = [];
  const sock = {
    user: { id: "628000@s.whatsapp.net" },
    groupMetadata: async () => ({
      id: "group@g.us",
      subject: "Grup Uji",
      participants: [{ id: "628999@s.whatsapp.net", phoneNumber: "628999", admin: "admin" }],
    }),
    profilePictureUrl: async () => undefined,
    sendMessage: async (jid: string, content: SentContent) => {
      sent.push({ jid, content });
      return { key: { id: `bot-${sent.length}` } };
    },
  };
  const message = {
    sock,
    chatId: `${userId}@s.whatsapp.net`,
    isGroup: false,
    senderJid: `${userId}@s.whatsapp.net`,
    senderAlt: null,
    userId,
    phone: userId,
    name: "Tester",
    text,
    message: { key: { id: `msg-${sent.length}-${text}` }, messageTimestamp: Math.floor(Date.now() / 1000) },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

async function runCommand(text: string, userId = "628111"): Promise<{ sent: Array<{ jid: string; content: SentContent }> }> {
  resetRateLimits();
  const { message, sent } = createMessage(text, userId);
  await handleIncoming(message);
  return { sent };
}

function textOutput(sent: Array<{ content: SentContent }>): string {
  return sent.map((item) => item.content.text ?? item.content.caption ?? "").join("\n");
}

describe("WhatsApp jobs commands and work lock", () => {
  beforeEach(() => {
    closeDatabase();
    initDatabase(":memory:");
    resetRateLimits();
    process.env.EVERYONE = "true";
    process.env.COMMAND_PREFIX = ".";
    delete process.env.OWNER_NUMBER;
    delete process.env.REGISTER_ONLY;
  });

  afterEach(() => {
    closeDatabase();
    if (previousEveryone === undefined) delete process.env.EVERYONE;
    else process.env.EVERYONE = previousEveryone;
    if (previousPrefix === undefined) delete process.env.COMMAND_PREFIX;
    else process.env.COMMAND_PREFIX = previousPrefix;
    if (previousOwner === undefined) delete process.env.OWNER_NUMBER;
    else process.env.OWNER_NUMBER = previousOwner;
    if (previousRegister === undefined) delete process.env.REGISTER_ONLY;
    else process.env.REGISTER_ONLY = previousRegister;
  });

  it("registers .job with menu and help entries", () => {
    const command = findCommand("job");
    assert.equal(command, jobCommand);
    assert.equal(command?.free, true);
    const menu = buildMenu("teman", "member", "survival");
    assert.ok(menu.includes(".job list|apply|status - Pilih profesi, mulai bekerja, dan cek status"));
    const help = formatCommandHelp("job");
    assert.match(help, /15 profesi/);
    assert.match(help, /\.job apply <profesi>/);
    assert.match(help, /Rp4\.000 sampai Rp40\.000/);
  });

  it("lists professions, validates apply input, starts work, and reports status", async () => {
    const list = await runCommand(".job list");
    const listText = textOutput(list.sent);
    assert.match(listText, /Daftar profesi/);
    assert.equal(listText.split("\n").filter((line) => line.startsWith("- ")).length, 15);
    assert.match(listText, /- kurir \(Kurir\): 1 menit, gaji Rp4\.000/);

    const usage = await runCommand(".job apply");
    assert.match(textOutput(usage.sent), /Cara pakai: \.job apply <profesi>/);

    const unknown = await runCommand(".job apply astronot");
    assert.match(textOutput(unknown.sent), /Profesi tidak ditemukan/);

    const none = await runCommand(".job status");
    assert.match(textOutput(none.sent), /sedang tidak bekerja/);

    const applied = await runCommand(".job apply kurir");
    assert.match(textOutput(applied.sent), /mulai bekerja sebagai Kurir selama 1 menit/);
    const active = getActiveJob("628111");
    assert.ok(active);
    assert.equal(active.jobId, "kurir");

    const status = await runCommand(".job status");
    const statusText = textOutput(status.sent);
    assert.match(statusText, /Status kerja/);
    assert.match(statusText, /Profesi: Kurir/);
    assert.match(statusText, /Gaji: Rp4\.000/);
    assert.match(statusText, /Sisa waktu:/);

    const again = await runCommand(".job apply dokter");
    assert.match(textOutput(again.sent), /masih bekerja sebagai Kurir/);
  });

  it("blocks ordinary commands while working and keeps informational and downloader commands", async () => {
    assert.equal(applyJob("628111", "628111@s.whatsapp.net", "kurir").ok, true);

    for (const text of [".roll 1d6", ".d", ".slot 1000", ".makan"]) {
      const blocked = await runCommand(text);
      const output = textOutput(blocked.sent);
      assert.match(output, /masih bekerja sebagai Kurir/, `${text} should be blocked`);
      assert.match(output, /dalam/, `${text} should show remaining time`);
    }
    assert.ok(getActiveJob("628111"));

    const info = await runCommand(".info");
    assert.doesNotMatch(textOutput(info.sent), /masih bekerja/);
    assert.ok(textOutput(info.sent).length > 0);

    const dl = await runCommand(".dl");
    assert.match(textOutput(dl.sent), /Kirim tautan atau balas pesan yang berisi tautan\./);

    const status = await runCommand(".job status");
    assert.match(textOutput(status.sent), /Profesi: Kurir/);

    const menu = await runCommand(".menu");
    assert.match(textOutput(menu.sent), /Yuuri Bot/);
  });

  it("settles an expired job before running a previously blocked command", async () => {
    assert.equal(applyJob("628111", "628111@s.whatsapp.net", "kurir").ok, true);
    getDb()?.prepare("UPDATE wa_jobs SET ends_at = ? WHERE user_id = ?").run(Date.now() - 1_000, "628111");

    const result = await runCommand(".roll 1d6");
    const output = textOutput(result.sent);
    assert.match(output, /Kerja selesai sebagai Kurir/);
    assert.match(output, /Rp4\.000 masuk ke saldo wallet/);
    assert.doesNotMatch(output, /masih bekerja/);
    assert.equal(getActiveJob("628111"), null);
  });
});
