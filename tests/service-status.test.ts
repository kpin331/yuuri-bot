import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BOT_VERSION } from "../src/lib/bot-info.js";
import { probeDanbooru, probeGelbooru } from "../src/lib/booru.js";
import { getOpenRouterModel, probeOpenRouter } from "../src/lib/gemini-chat.js";
import {
  describeHostDevice,
  formatProbeStatus,
  formatServiceStatus,
  getServiceStatus,
  type ServiceStatusReport,
} from "../src/lib/service-status.js";

const ENV_KEYS = [
  "OPENROUTER_API",
  "OPENROUTER_MODEL",
  "GELBOORU_API_KEY",
  "GELBOORU_USER_ID",
  "DANBOORU_USERNAME",
  "DANBOORU_API_KEY",
  "PIXIV_REFRESH_TOKEN",
  "SPOTIFY_CLIENT_ID",
  "SPOTIFY_CLIENT_SECRET",
] as const;

const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function urlOf(input: Parameters<typeof fetch>[0]): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input);
  return new URL(input.url);
}

function okResponse(): Response {
  return new Response("{}", { status: 200 });
}

describe("host device detection", () => {
  it("labels Windows honestly without claiming laptop or desktop", () => {
    const device = describeHostDevice({
      platform: "win32",
      arch: "x64",
      hostname: "PC-UJI",
      nodeVersion: "v24.1.0",
      env: {},
    });
    assert.deepEqual(device, {
      label: "Laptop/PC Windows",
      hostname: "PC-UJI",
      os: "win32",
      arch: "x64",
      nodeVersion: "v24.1.0",
    });
  });

  it("detects Termux from its env markers or an Android platform", () => {
    assert.equal(describeHostDevice({ platform: "linux", env: { TERMUX_VERSION: "0.118" } }).label, "Hape Android (Termux)");
    assert.equal(
      describeHostDevice({ platform: "linux", env: { PREFIX: "/data/data/com.termux/files/usr" } }).label,
      "Hape Android (Termux)",
    );
    assert.equal(describeHostDevice({ platform: "android", env: {} }).label, "Hape Android (Termux)");
  });

  it("labels other platforms as Linux/macOS computers", () => {
    assert.equal(describeHostDevice({ platform: "linux", env: {} }).label, "Komputer Linux/macOS");
    assert.equal(describeHostDevice({ platform: "darwin", env: {} }).label, "Komputer Linux/macOS");
  });
});

describe("service API probes", () => {
  it("probes OpenRouter with bearer auth and exposes the configured model", async () => {
    process.env.OPENROUTER_API = "or-secret";
    process.env.OPENROUTER_MODEL = "vendor/model-test";
    let requested = "";
    let method = "";
    let headers: HeadersInit | undefined;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requested = urlOf(input).toString();
      method = init?.method ?? "";
      headers = init?.headers;
      return okResponse();
    }) as typeof fetch;

    assert.equal(await probeOpenRouter(new AbortController().signal, fetchImpl), 200);
    assert.equal(requested, "https://openrouter.ai/api/v1/key");
    assert.equal(method, "GET");
    assert.equal(new Headers(headers).get("authorization"), "Bearer or-secret");
    assert.equal(new Headers(headers).get("accept"), "application/json");
    assert.equal(getOpenRouterModel(), "vendor/model-test");
  });

  it("skips the OpenRouter request when no key is set and keeps the default model", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return okResponse();
    }) as typeof fetch;

    assert.equal(await probeOpenRouter(new AbortController().signal, fetchImpl), null);
    assert.equal(called, false);
    assert.equal(getOpenRouterModel(), "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
  });

  it("probes Gelbooru with limit 1 and adds optional credentials as query params", async () => {
    process.env.GELBOORU_API_KEY = "gel-secret";
    process.env.GELBOORU_USER_ID = "42";
    let requested: URL | null = null;
    let headers: HeadersInit | undefined;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requested = urlOf(input);
      headers = init?.headers;
      return okResponse();
    }) as typeof fetch;

    assert.equal(await probeGelbooru(new AbortController().signal, fetchImpl), 200);
    assert.ok(requested);
    assert.equal(requested.hostname, "gelbooru.com");
    assert.equal(requested.searchParams.get("page"), "dapi");
    assert.equal(requested.searchParams.get("s"), "post");
    assert.equal(requested.searchParams.get("q"), "index");
    assert.equal(requested.searchParams.get("json"), "1");
    assert.equal(requested.searchParams.get("tags"), "rating:general");
    assert.equal(requested.searchParams.get("limit"), "1");
    assert.equal(requested.searchParams.get("api_key"), "gel-secret");
    assert.equal(requested.searchParams.get("user_id"), "42");
    assert.equal(new Headers(headers).get("accept"), "application/json");
    assert.match(new Headers(headers).get("user-agent") ?? "", /^Mozilla\/5\.0/);

    delete process.env.GELBOORU_API_KEY;
    delete process.env.GELBOORU_USER_ID;
    let withoutCredentials: URL | null = null;
    await probeGelbooru(new AbortController().signal, (async (input: Parameters<typeof fetch>[0]) => {
      withoutCredentials = urlOf(input);
      return okResponse();
    }) as typeof fetch);
    assert.ok(withoutCredentials);
    assert.equal(withoutCredentials.searchParams.has("api_key"), false);
    assert.equal(withoutCredentials.searchParams.has("user_id"), false);
  });

  it("probes Danbooru with limit 1 and sends Basic Auth only when both credentials exist", async () => {
    process.env.DANBOORU_USERNAME = "booru-user";
    process.env.DANBOORU_API_KEY = "booru-key";
    let requested: URL | null = null;
    let headers: HeadersInit | undefined;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      requested = urlOf(input);
      headers = init?.headers;
      return okResponse();
    }) as typeof fetch;

    assert.equal(await probeDanbooru(new AbortController().signal, fetchImpl), 200);
    assert.ok(requested);
    assert.equal(requested.hostname, "danbooru.donmai.us");
    assert.equal(requested.pathname, "/posts.json");
    assert.equal(requested.searchParams.get("tags"), "rating:g");
    assert.equal(requested.searchParams.get("limit"), "1");
    const requestHeaders = new Headers(headers);
    assert.equal(requestHeaders.get("accept"), "application/json");
    assert.equal(requestHeaders.get("user-agent"), `YuuriBot/${BOT_VERSION} (user booru-user)`);
    assert.equal(
      requestHeaders.get("authorization"),
      `Basic ${Buffer.from("booru-user:booru-key").toString("base64")}`,
    );

    delete process.env.DANBOORU_API_KEY;
    let headersWithoutKey: HeadersInit | undefined;
    await probeDanbooru(new AbortController().signal, (async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      headersWithoutKey = init?.headers;
      return okResponse();
    }) as typeof fetch);
    assert.equal(new Headers(headersWithoutKey).get("authorization"), null);
  });
});

describe("service status collection and formatting", () => {
  it("runs the three live probes in parallel and keeps their HTTP outcomes", async () => {
    process.env.OPENROUTER_API = "or-secret";
    let active = 0;
    let maxActive = 0;
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const url = urlOf(input);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      if (url.hostname === "openrouter.ai") return okResponse();
      if (url.hostname === "gelbooru.com") return new Response("{}", { status: 429 });
      return new Response("{}", { status: 403 });
    }) as typeof fetch;

    const report = await getServiceStatus({ fetchImpl });

    assert.equal(maxActive, 3);
    assert.equal(report.openRouter.kind, "ok");
    assert.ok((report.openRouter.durationMs ?? -1) >= 0);
    assert.equal(report.gelbooru.kind, "rate-limited");
    assert.equal(report.danbooru.kind, "unauthorized");
  });

  it("maps errors, timeouts, and missing credentials without exposing details", async () => {
    process.env.OPENROUTER_API = "or-secret";
    const timeoutFetch = ((_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        }, { once: true });
      })) as typeof fetch;

    const timedOut = await getServiceStatus({ fetchImpl: timeoutFetch, timeoutMs: 20 });
    assert.deepEqual(
      [timedOut.openRouter.kind, timedOut.gelbooru.kind, timedOut.danbooru.kind],
      ["timeout", "timeout", "timeout"],
    );

    const failingFetch = (async () => {
      throw new TypeError("fetch failed for or-secret");
    }) as typeof fetch;
    const unreachable = await getServiceStatus({ fetchImpl: failingFetch });
    assert.deepEqual(
      [unreachable.openRouter.kind, unreachable.gelbooru.kind, unreachable.danbooru.kind],
      ["unreachable", "unreachable", "unreachable"],
    );
    assert.doesNotMatch(formatServiceStatus(unreachable), /or-secret|fetch failed/);

    delete process.env.OPENROUTER_API;
    const requestedHosts: string[] = [];
    const okFetch = (async (input: Parameters<typeof fetch>[0]) => {
      requestedHosts.push(urlOf(input).hostname);
      return okResponse();
    }) as typeof fetch;
    const unconfigured = await getServiceStatus({ fetchImpl: okFetch });
    assert.equal(unconfigured.openRouter.kind, "not-configured");
    assert.equal(requestedHosts.includes("openrouter.ai"), false);
    assert.deepEqual([unconfigured.gelbooru.kind, unconfigured.danbooru.kind], ["ok", "ok"]);
  });

  it("reports Pixiv and Spotify configuration without leaking credentials", async () => {
    process.env.OPENROUTER_API = "or-secret-value";
    process.env.GELBOORU_API_KEY = "gel-secret-value";
    process.env.GELBOORU_USER_ID = "gel-user-value";
    process.env.DANBOORU_USERNAME = "dan-user-value";
    process.env.DANBOORU_API_KEY = "dan-key-value";
    process.env.PIXIV_REFRESH_TOKEN = "pixiv-secret-value";
    process.env.SPOTIFY_CLIENT_ID = "spotify-id-value";
    process.env.SPOTIFY_CLIENT_SECRET = "spotify-secret-value";
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = urlOf(input);
      return new Response("private-body-value", { status: url.hostname === "danbooru.donmai.us" ? 500 : 200 });
    }) as typeof fetch;

    const report = await getServiceStatus({ fetchImpl });
    assert.equal(report.pixivConfigured, true);
    assert.equal(report.spotifyConfigured, true);
    assert.equal(report.danbooru.kind, "unavailable");
    const text = formatServiceStatus(report);
    assert.match(text, /Pixiv: terkonfigurasi \(tidak dicek langsung\)/);
    assert.match(text, /Spotify: terkonfigurasi \(tidak dicek langsung\)/);
    assert.match(text, /Danbooru: gangguan layanan/);
    for (const secret of [
      "or-secret-value",
      "gel-secret-value",
      "gel-user-value",
      "dan-user-value",
      "dan-key-value",
      "pixiv-secret-value",
      "spotify-id-value",
      "spotify-secret-value",
      "private-body-value",
    ]) {
      assert.equal(text.includes(secret), false);
    }

    delete process.env.SPOTIFY_CLIENT_SECRET;
    const partial = await getServiceStatus({ fetchImpl });
    assert.equal(partial.spotifyConfigured, false);
    assert.match(formatServiceStatus(partial), /Spotify: belum diatur/);
  });

  it("maps every probe outcome to a fixed label", () => {
    assert.equal(formatProbeStatus({ kind: "ok", durationMs: 123.4 }), "OK (123 ms)");
    assert.equal(formatProbeStatus({ kind: "not-configured" }), "belum diatur");
    assert.equal(formatProbeStatus({ kind: "unauthorized" }), "kredensial ditolak");
    assert.equal(formatProbeStatus({ kind: "rate-limited" }), "kena batas (429)");
    assert.equal(formatProbeStatus({ kind: "unavailable" }), "gangguan layanan");
    assert.equal(formatProbeStatus({ kind: "timeout" }), "timeout");
    assert.equal(formatProbeStatus({ kind: "unreachable" }), "tidak terjangkau");
  });

  it("formats the device, API, model, and configuration sections", () => {
    const report: ServiceStatusReport = {
      device: {
        label: "Hape Android (Termux)",
        hostname: "android-host",
        os: "linux",
        arch: "arm64",
        nodeVersion: "v24.1.0",
      },
      openRouter: { kind: "ok", durationMs: 45 },
      openRouterModel: "vendor/model-test",
      gelbooru: { kind: "not-configured" },
      danbooru: { kind: "unreachable" },
      pixivConfigured: false,
      spotifyConfigured: true,
    };
    const text = formatServiceStatus(report);
    assert.match(text, /^\*Status Yuuri Bot\*/);
    assert.match(text, /Perangkat: Hape Android \(Termux\)/);
    assert.match(text, /Hostname: android-host/);
    assert.match(text, /OS: linux \(arm64\)/);
    assert.match(text, /Node\.js: v24\.1\.0/);
    assert.match(text, /OpenRouter: OK \(45 ms\)/);
    assert.match(text, /Model OpenRouter: vendor\/model-test/);
    assert.match(text, /Gelbooru: belum diatur/);
    assert.match(text, /Danbooru: tidak terjangkau/);
    assert.match(text, /Pixiv: belum diatur/);
    assert.match(text, /Spotify: terkonfigurasi \(tidak dicek langsung\)/);
  });
});
