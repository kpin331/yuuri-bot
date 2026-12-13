import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatPingStatus,
  formatSystemDiagnostics,
  getPingStatus,
  splitStatusMessage,
  type PingStatus,
  type SystemDiagnostics,
} from "../src/lib/system-status.js";
import { formatDuration } from "../src/lib/system.js";

const snapshot: SystemDiagnostics = {
  processor: "Test CPU",
  logicalCores: 8,
  totalMemory: 16 * 1024 ** 3,
  freeMemory: 4 * 1024 ** 3,
  wifiSpeed: "866 Mbps",
  totalNodeMemory: 2 * 1024 ** 3,
  nodeMemory: {
    rss: 1024 ** 3,
    heapTotal: 512 * 1024 ** 2,
    heapUsed: 128 * 1024 ** 2,
    external: 0,
    arrayBuffers: 0,
  },
};

describe("system status text", () => {
  it("puts response time first and includes the requested host metrics", () => {
    const output = formatSystemDiagnostics(42, snapshot);
    assert.match(output, /^Waktu respons: 42 ms/);
    assert.match(output, /Prosesor: Test CPU/);
    assert.match(output, /RAM: 12\.00 GB dipakai/);
    assert.match(output, /Wi-Fi speed: 866 Mbps/);
    assert.match(output, /Node\.js memakai memori: total RSS 2\.00 GB/);
    assert.doesNotMatch(output, /Task manager|PID \| proses/);
  });

  it("splits long status messages without exceeding the chat limit", () => {
    const chunks = splitStatusMessage(`first\n${"x".repeat(31)}\nlast`, 10);
    assert.ok(chunks.every((chunk) => chunk.length <= 10));
    assert.equal(chunks[0], "first");
    assert.equal(chunks.at(-1), "last");
    assert.equal(chunks.slice(1, -1).join(""), "x".repeat(31));
  });
});

const pingSnapshot: PingStatus = {
  processor: "Test CPU",
  cpuGhz: 2.4,
  cpuUsage: 37,
  totalMemory: 16 * 1024 ** 3,
  freeMemory: 4 * 1024 ** 3,
  disks: [
    { label: "Penyimpanan C", total: 500 * 1024 ** 3, free: 120 * 1024 ** 3, mounted: true },
    { label: "Penyimpanan D", total: 41 * 1024 ** 3, free: 20 * 1024 ** 3, mounted: true },
    { label: "Flashdisk E", total: 32 * 1024 ** 3, free: 0, mounted: false },
  ],
  systemUptime: 2 * 86400 + 3 * 3600,
  botUptime: 95,
  nodeMemory: {
    rss: 82 * 1024 ** 2,
    heapTotal: 30 * 1024 ** 2,
    heapUsed: 21 * 1024 ** 2,
    external: 0,
    arrayBuffers: 0,
  },
  downloadMbps: 42.5,
  uploadMbps: 8.25,
};

describe("ping status text", () => {
  it("starts with PONG and lists the requested host metrics", () => {
    const output = formatPingStatus(42, pingSnapshot);
    assert.match(output, /^PONG!\nWaktu: 42 ms/);
    assert.match(output, /Prosesor: Test CPU \(2\.40 GHz, 37% dipakai\)/);
    assert.match(output, /RAM: 12\.0 GB dipakai \/ 16\.0 GB total \(75%\)/);
    assert.match(output, /Penyimpanan C: 120\.0 GB sisa dari 500\.0 GB/);
    assert.match(output, /Penyimpanan D: 20\.0 GB sisa dari 41\.0 GB/);
    assert.match(output, /Flashdisk E: tidak terpasang/);
    assert.match(output, /Uptime laptop: 2 hari 3 jam 0 menit/);
    assert.match(output, /Uptime bot: 1 menit/);
    assert.match(output, /Node\.js: RSS 82\.0 MB, heap 21\.0 MB \/ 30\.0 MB/);
    assert.match(output, /Download: 42\.5 Mbps/);
    assert.match(output, /Upload: 8\.3 Mbps/);
  });

  it("marks unavailable network speeds without inventing a number", () => {
    const output = formatPingStatus(10, { ...pingSnapshot, downloadMbps: null, uploadMbps: null });
    assert.match(output, /Download: tidak tersedia/);
    assert.match(output, /Upload: tidak tersedia/);
  });

  it("collects host status without touching the network", async () => {
    const status = await getPingStatus({ measureSpeed: false });
    assert.ok(status.processor.length > 0);
    assert.ok(status.cpuUsage >= 0 && status.cpuUsage <= 100);
    assert.ok(status.totalMemory > 0);
    assert.ok(status.disks.length > 0);
    assert.equal(status.downloadMbps, null);
    assert.equal(status.uploadMbps, null);
  });

  it("shows durations under a minute in seconds", () => {
    assert.equal(formatDuration(9), "9 detik");
    assert.equal(formatDuration(59), "59 detik");
    assert.equal(formatDuration(60), "1 menit");
  });
});
