import { arch, hostname as osHostname, platform as osPlatform } from "node:os";
import { probeGelbooru, probeDanbooru } from "./booru.js";
import {
  getPixivRefreshToken,
  getSpotifyClientId,
  getSpotifyClientSecret,
} from "./config.js";
import { getOpenRouterModel, probeOpenRouter } from "./gemini-chat.js";

export type HostDeviceLabel =
  | "Laptop/PC Windows"
  | "Hape Android (Termux)"
  | "Komputer Linux/macOS";

export interface HostDevice {
  label: HostDeviceLabel;
  hostname: string;
  os: string;
  arch: string;
  nodeVersion: string;
}

export interface HostSnapshot {
  platform?: string;
  arch?: string;
  hostname?: string;
  nodeVersion?: string;
  env?: NodeJS.ProcessEnv;
}

export type ServiceProbeKind =
  | "ok"
  | "not-configured"
  | "unauthorized"
  | "rate-limited"
  | "unavailable"
  | "timeout"
  | "unreachable";

export interface ServiceProbeStatus {
  kind: ServiceProbeKind;
  durationMs?: number;
}

export interface ServiceStatusReport {
  device: HostDevice;
  openRouter: ServiceProbeStatus;
  openRouterModel: string;
  gelbooru: ServiceProbeStatus;
  danbooru: ServiceProbeStatus;
  pixivConfigured: boolean;
  spotifyConfigured: boolean;
}

export interface ServiceStatusOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const DEFAULT_PROBE_TIMEOUT_MS = 5_000;

function isTermuxEnv(env: NodeJS.ProcessEnv): boolean {
  return Boolean(env.TERMUX_VERSION?.trim() || env.PREFIX?.includes("com.termux"));
}

export function describeHostDevice(snapshot: HostSnapshot = {}): HostDevice {
  const currentPlatform = snapshot.platform ?? osPlatform();
  const env = snapshot.env ?? process.env;
  const label: HostDeviceLabel =
    currentPlatform === "win32"
      ? "Laptop/PC Windows"
      : isTermuxEnv(env) || currentPlatform === "android"
        ? "Hape Android (Termux)"
        : "Komputer Linux/macOS";

  return {
    label,
    hostname: snapshot.hostname ?? osHostname(),
    os: currentPlatform,
    arch: snapshot.arch ?? arch(),
    nodeVersion: snapshot.nodeVersion ?? process.version,
  };
}

function errorName(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("name" in error)) return undefined;
  return typeof error.name === "string" ? error.name : undefined;
}

function classifyHttpStatus(status: number): ServiceProbeKind {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429) return "rate-limited";
  return "unavailable";
}

async function runProbe(
  request: (signal: AbortSignal) => Promise<number | null>,
  timeoutMs: number,
): Promise<ServiceProbeStatus> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const startedAt = performance.now();
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        const error = new Error("probe timeout");
        error.name = "TimeoutError";
        reject(error);
      }, timeoutMs);
    });
    const status = await Promise.race([request(controller.signal), timeout]);
    if (status === null) return { kind: "not-configured" };
    const kind = classifyHttpStatus(status);
    return kind === "ok"
      ? { kind, durationMs: Math.max(0, Math.round(performance.now() - startedAt)) }
      : { kind };
  } catch (error) {
    const name = errorName(error);
    if (controller.signal.aborted || name === "AbortError" || name === "TimeoutError") {
      return { kind: "timeout" };
    }
    return { kind: "unreachable" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function getServiceStatus(options: ServiceStatusOptions = {}): Promise<ServiceStatusReport> {
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);
  const fetchImpl = options.fetchImpl;
  const [openRouter, gelbooru, danbooru] = await Promise.all([
    runProbe((signal) => probeOpenRouter(signal, fetchImpl), timeoutMs),
    runProbe((signal) => probeGelbooru(signal, fetchImpl), timeoutMs),
    runProbe((signal) => probeDanbooru(signal, fetchImpl), timeoutMs),
  ]);

  return {
    device: describeHostDevice(),
    openRouter,
    openRouterModel: getOpenRouterModel(),
    gelbooru,
    danbooru,
    pixivConfigured: getPixivRefreshToken() !== null,
    spotifyConfigured: getSpotifyClientId() !== null && getSpotifyClientSecret() !== null,
  };
}

export function formatProbeStatus(status: ServiceProbeStatus): string {
  switch (status.kind) {
    case "ok":
      return `OK (${Math.max(0, Math.round(status.durationMs ?? 0))} ms)`;
    case "not-configured":
      return "belum diatur";
    case "unauthorized":
      return "kredensial ditolak";
    case "rate-limited":
      return "kena batas (429)";
    case "unavailable":
      return "gangguan layanan";
    case "timeout":
      return "timeout";
    case "unreachable":
      return "tidak terjangkau";
  }
}

function formatConfigStatus(configured: boolean): string {
  return configured ? "terkonfigurasi (tidak dicek langsung)" : "belum diatur";
}

export function formatServiceStatus(report: ServiceStatusReport): string {
  const { device } = report;
  return [
    "*Status Yuuri Bot*",
    `Perangkat: ${device.label}`,
    `Hostname: ${device.hostname}`,
    `OS: ${device.os} (${device.arch})`,
    `Node.js: ${device.nodeVersion}`,
    "",
    "*Layanan*",
    `OpenRouter: ${formatProbeStatus(report.openRouter)}`,
    `Model OpenRouter: ${report.openRouterModel}`,
    `Gelbooru: ${formatProbeStatus(report.gelbooru)}`,
    `Danbooru: ${formatProbeStatus(report.danbooru)}`,
    "",
    "*Konfigurasi*",
    `Pixiv: ${formatConfigStatus(report.pixivConfigured)}`,
    `Spotify: ${formatConfigStatus(report.spotifyConfigured)}`,
  ].join("\n");
}
