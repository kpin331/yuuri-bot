import { statfs } from "node:fs/promises";
import { parse } from "node:path";
import { cpus, freemem, totalmem, uptime } from "node:os";
import { exec } from "./exec.js";
import { formatBytes, formatDuration } from "./system.js";

export interface SystemDiagnostics {
  processor: string;
  logicalCores: number;
  totalMemory: number;
  freeMemory: number;
  wifiSpeed: string;
  totalNodeMemory: number | null;
  nodeMemory: NodeJS.MemoryUsage;
}

const POWERSHELL_DIAGNOSTICS = [
  "$wifi = Get-NetAdapter -Physical -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and ($_.Name -match 'Wi-?Fi|Wireless' -or $_.NdisPhysicalMedium -eq 9) } | Sort-Object LinkSpeed -Descending | Select-Object -First 1 -ExpandProperty LinkSpeed",
  "$nodeMemory = [long]0; Get-Process -Name node -ErrorAction SilentlyContinue | ForEach-Object { $nodeMemory += $_.WorkingSet64 }",
  "$wifiValue = if ($wifi) { [string]$wifi } else { 'tidak terdeteksi' }",
  "@{ wifi = $wifiValue; nodeMemory = $nodeMemory } | ConvertTo-Json -Compress -Depth 3",
].join("; ");

export async function getSystemDiagnostics(): Promise<SystemDiagnostics> {
  const cores = cpus();
  let wifiSpeed = "tidak terdeteksi";
  let totalNodeMemory: number | null = null;

  if (process.platform === "win32") {
    try {
      const result = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", POWERSHELL_DIAGNOSTICS], {
        timeoutMs: 10_000,
        maxOutputBytes: 2 * 1024 * 1024,
      });
      const data = JSON.parse(result.stdout) as {
        wifi?: unknown;
        nodeMemory?: unknown;
      };
      if (typeof data.wifi === "string") wifiSpeed = data.wifi;
      if (typeof data.nodeMemory === "number" && Number.isFinite(data.nodeMemory)) totalNodeMemory = data.nodeMemory;
    } catch {
      // The ping reply still includes OS memory and Node.js memory if PowerShell is unavailable.
    }
  }

  return {
    processor: cores[0]?.model.trim() || process.arch,
    logicalCores: cores.length,
    totalMemory: totalmem(),
    freeMemory: freemem(),
    wifiSpeed,
    totalNodeMemory,
    nodeMemory: process.memoryUsage(),
  };
}

function formatGigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatSystemDiagnostics(responseMs: number, diagnostics: SystemDiagnostics): string {
  const lines = [
    `Waktu respons: ${responseMs} ms`,
    `Prosesor: ${diagnostics.processor} (${diagnostics.logicalCores} core logis)`,
    `RAM: ${formatGigabytes(diagnostics.totalMemory - diagnostics.freeMemory)} dipakai / ${formatGigabytes(diagnostics.totalMemory)} total`,
    `Wi-Fi speed: ${diagnostics.wifiSpeed}`,
    `Node.js memakai memori: ${diagnostics.totalNodeMemory === null ? "total proses tidak tersedia" : `total RSS ${formatGigabytes(diagnostics.totalNodeMemory)}`}; proses bot RSS ${formatGigabytes(diagnostics.nodeMemory.rss)}, heap ${formatGigabytes(diagnostics.nodeMemory.heapUsed)} / ${formatGigabytes(diagnostics.nodeMemory.heapTotal)}`,
  ];
  return lines.join("\n");
}

export interface PingDisk {
  label: string;
  total: number;
  free: number;
  mounted: boolean;
}

export interface PingStatus {
  processor: string;
  cpuGhz: number | null;
  cpuUsage: number;
  totalMemory: number;
  freeMemory: number;
  disks: PingDisk[];
  systemUptime: number;
  botUptime: number;
  nodeMemory: NodeJS.MemoryUsage;
  downloadMbps: number | null;
  uploadMbps: number | null;
}

export interface PingStatusOptions {
  measureSpeed?: boolean;
}

const SPEEDTEST_DOWNLOAD_URL = "https://speed.cloudflare.com/__down";
const SPEEDTEST_UPLOAD_URL = "https://speed.cloudflare.com/__up";
const SPEEDTEST_DOWNLOAD_BYTES = 8_000_000;
const SPEEDTEST_UPLOAD_BYTES = 2_000_000;
const SPEEDTEST_TIMEOUT_MS = 5_000;
const CPU_SAMPLE_MS = 250;

interface CpuSample {
  idle: number;
  total: number;
}

function cpuSample(): CpuSample {
  return cpus().reduce<CpuSample>((sample, cpu) => {
    const times = cpu.times;
    sample.idle += times.idle;
    sample.total += times.user + times.nice + times.sys + times.idle + times.irq;
    return sample;
  }, { idle: 0, total: 0 });
}

async function measureCpuUsage(): Promise<number> {
  const first = cpuSample();
  await new Promise((resolve) => setTimeout(resolve, CPU_SAMPLE_MS));
  const second = cpuSample();
  const total = second.total - first.total;
  if (total <= 0) return 0;
  const idle = second.idle - first.idle;
  return Math.min(100, Math.max(0, Math.round(((total - idle) / total) * 100)));
}

async function readDisk(label: string, root: string): Promise<PingDisk> {
  try {
    const stats = await statfs(root);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    if (total <= 0) return { label, total: 0, free: 0, mounted: false };
    return { label, total, free, mounted: true };
  } catch {
    return { label, total: 0, free: 0, mounted: false };
  }
}

async function measureDownloadMbps(): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPEEDTEST_TIMEOUT_MS);
  let bytes = 0;
  let started = performance.now();
  try {
    const response = await fetch(`${SPEEDTEST_DOWNLOAD_URL}?bytes=${SPEEDTEST_DOWNLOAD_BYTES}`, {
      signal: controller.signal,
    });
    if (!response.ok || !response.body) return null;
    started = performance.now();
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
    }
  } catch {
    // Abort or network error: keep whatever arrived before the stream stopped.
  } finally {
    clearTimeout(timer);
  }
  const seconds = (performance.now() - started) / 1000;
  if (bytes <= 0 || seconds <= 0) return null;
  return (bytes * 8) / seconds / 1_000_000;
}

async function measureUploadMbps(): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPEEDTEST_TIMEOUT_MS);
  const started = performance.now();
  try {
    const response = await fetch(SPEEDTEST_UPLOAD_URL, {
      method: "POST",
      body: new Uint8Array(SPEEDTEST_UPLOAD_BYTES),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const seconds = (performance.now() - started) / 1000;
    if (seconds <= 0) return null;
    return (SPEEDTEST_UPLOAD_BYTES * 8) / seconds / 1_000_000;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getPingStatus(options: PingStatusOptions = {}): Promise<PingStatus> {
  const cores = cpus();
  const first = cores[0];
  const cpuUsage = await measureCpuUsage();
  const disks: PingDisk[] = [];

  if (process.platform === "win32") {
    const systemRoot = `${(process.env.SystemDrive || "C:").replace(/[\\/:]+$/, "")}:\\`;
    const botRoot = parse(process.cwd()).root || systemRoot;
    disks.push(await readDisk(`Penyimpanan ${systemRoot.replace(/[\\/:]+$/, "")}`, systemRoot));
    if (botRoot.toLowerCase() !== systemRoot.toLowerCase()) {
      disks.push(await readDisk(`Penyimpanan ${botRoot.replace(/[\\/:]+$/, "")}`, botRoot));
    }
    disks.push(await readDisk("Flashdisk E", "E:\\"));
  } else {
    const root = parse(process.cwd()).root || "/";
    disks.push(await readDisk("Penyimpanan sistem", root));
  }

  let downloadMbps: number | null = null;
  let uploadMbps: number | null = null;
  if (options.measureSpeed !== false) {
    downloadMbps = await measureDownloadMbps();
    uploadMbps = await measureUploadMbps();
  }

  return {
    processor: first?.model.trim() || process.arch,
    cpuGhz: first && first.speed > 0 ? first.speed / 1000 : null,
    cpuUsage,
    totalMemory: totalmem(),
    freeMemory: freemem(),
    disks,
    systemUptime: uptime(),
    botUptime: process.uptime(),
    nodeMemory: process.memoryUsage(),
    downloadMbps,
    uploadMbps,
  };
}

function formatCpu(status: PingStatus): string {
  const details = [`${status.cpuUsage}% dipakai`];
  if (status.cpuGhz !== null) details.unshift(`${status.cpuGhz.toFixed(2)} GHz`);
  return `${status.processor} (${details.join(", ")})`;
}

function formatSpeed(mbps: number | null): string {
  if (mbps === null || !Number.isFinite(mbps) || mbps < 0) return "tidak tersedia";
  return `${mbps.toFixed(1)} Mbps`;
}

export function formatPingStatus(responseMs: number, status: PingStatus): string {
  const usedMemory = status.totalMemory - status.freeMemory;
  const memoryPercent = status.totalMemory > 0 ? Math.round((usedMemory / status.totalMemory) * 100) : 0;
  const lines = [
    "PONG!",
    `Waktu: ${responseMs} ms`,
    `Prosesor: ${formatCpu(status)}`,
    `RAM: ${formatBytes(usedMemory)} dipakai / ${formatBytes(status.totalMemory)} total (${memoryPercent}%)`,
    ...status.disks.map((disk) =>
      disk.mounted
        ? `${disk.label}: ${formatBytes(disk.free)} sisa dari ${formatBytes(disk.total)}`
        : `${disk.label}: tidak terpasang`,
    ),
    `Uptime laptop: ${formatDuration(status.systemUptime)}`,
    `Uptime bot: ${formatDuration(status.botUptime)}`,
    `Node.js: RSS ${formatBytes(status.nodeMemory.rss)}, heap ${formatBytes(status.nodeMemory.heapUsed)} / ${formatBytes(status.nodeMemory.heapTotal)}`,
    `Download: ${formatSpeed(status.downloadMbps)}`,
    `Upload: ${formatSpeed(status.uploadMbps)}`,
  ];
  return lines.join("\n");
}

export function splitStatusMessage(text: string, maxLength = 3500): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (line.length > maxLength) {
      if (current) chunks.push(current);
      current = "";
      for (let index = 0; index < line.length; index += maxLength) {
        chunks.push(line.slice(index, index + maxLength));
      }
      continue;
    }
    if (current && current.length + line.length + 1 > maxLength) {
      chunks.push(current);
      current = "";
    }
    current += `${current ? "\n" : ""}${line}`;
  }
  if (current) chunks.push(current);
  return chunks;
}
