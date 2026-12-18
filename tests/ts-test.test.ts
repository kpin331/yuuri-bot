import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { formatTestReport, runTestSuite, stripEnvFileKeys } from "../src/lib/test-runner.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { createTsTestCommand } from "../src/platform/whatsapp/commands/ts-test.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function captureWrite(stream: NodeJS.WriteStream): { output: () => string; restore: () => void } {
  const original = stream.write;
  let text = "";
  stream.write = ((chunk: string | Uint8Array) => {
    text += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof stream.write;
  return {
    output: () => text,
    restore: () => {
      stream.write = original;
    },
  };
}

function makeMessage(sent: string[]): IncomingMessage {
  return {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        if (content.text) sent.push(content.text);
        return {};
      },
    },
    chatId: "628111@s.whatsapp.net",
    isGroup: false,
    senderJid: "628111@s.whatsapp.net",
    senderAlt: null,
    userId: "628111",
    phone: "628111",
    name: "Owner",
    text: ".ts-test",
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
}

describe("owner .ts-test command", () => {
  it("sends the running notice, the report, and chunked long output", async () => {
    const sent: string[] = [];
    const command = createTsTestCommand(async () => ({
      code: 0,
      output: "x".repeat(8000),
      durationMs: 65_000,
    }));

    await command.run({ message: makeMessage(sent), args: "", role: "owner" });

    assert.equal(sent[0], "menjalankan tests...");
    assert.match(sent[1] ?? "", /^Tes berhasil dalam 1m 5s \(kode keluar 0\)\./);
    assert.ok(sent.length > 2);
    assert.ok(sent.slice(1).every((chunk) => chunk.length <= 3500));
    assert.equal((sent.slice(1).join("\n").match(/x/g) ?? []).length, 8000);
  });

  it("reports a runner failure after the running notice", async () => {
    const sent: string[] = [];
    const command = createTsTestCommand(async () => {
      throw new Error("spawn gagal");
    });
    const stderr = captureWrite(process.stderr);
    try {
      await command.run({ message: makeMessage(sent), args: "", role: "owner" });
    } finally {
      stderr.restore();
    }

    assert.deepEqual(sent, ["menjalankan tests...", "Tes gagal dijalankan: spawn gagal"]);
    assert.match(stderr.output(), /\[COMMAND ERROR\] whatsapp \.ts-test: Error: spawn gagal/);
  });

  it("registers as an owner-only free command", () => {
    const command = findCommand("ts-test");
    assert.equal(command?.name, "ts-test");
    assert.equal(command?.ownerOnly, true);
    assert.equal(command?.free, true);
  });

  it("runs the source tests directly and captures both streams", async () => {
    const calls: Array<{
      command: string;
      args: string[];
      options?: {
        cwd?: string;
        env?: NodeJS.ProcessEnv;
        replaceEnv?: boolean;
        timeoutMs?: number;
        maxOutputBytes?: number;
      };
    }> = [];

    const result = await runTestSuite(async (command, args, options) => {
      calls.push({ command, args, options });
      return { code: 1, stdout: "not ok 1 - gagal\n", stderr: "boom\n" };
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.command, process.execPath);
    assert.deepEqual(calls[0]?.args, ["--import", "tsx", "--test", "tests/**/*.test.ts"]);
    assert.equal(calls[0]?.options?.cwd, process.cwd());
    assert.equal(calls[0]?.options?.replaceEnv, true);
    assert.ok(calls[0]?.options?.env);
    assert.ok((calls[0]?.options?.timeoutMs ?? 0) >= 60_000);
    assert.equal(result.code, 1);
    assert.equal(result.output, "not ok 1 - gagal\nboom");
  });

  it("drops .env keys before spawning the test process", () => {
    const env = stripEnvFileKeys(
      { PATH: "C:\\bin", GROUP_ONLY: "true", AI_PROVIDER: "openrouter" },
      "GROUP_ONLY=true\nAI_PROVIDER=openrouter\n# OPENROUTER_API=commented-out\n",
    );

    assert.deepEqual(env, { PATH: "C:\\bin" });
  });

  it("formats the exit code, duration and clipped output", () => {
    const report = formatTestReport({ code: 0, output: "tests 382\npass 382", durationMs: 388_000 });
    assert.match(report, /^Tes berhasil dalam 6m 28s \(kode keluar 0\)\./);
    assert.match(report, /tests 382/);

    const failed = formatTestReport({ code: 2, output: "gagal", durationMs: 1_500 });
    assert.match(failed, /Tes gagal dalam 2s \(kode keluar 2\)\./);

    const long = formatTestReport({ code: 0, output: "a".repeat(20_000), durationMs: 1000 });
    assert.match(long, /output awal dipotong/);
    assert.ok(long.length < 20_000);
  });
});

describe("router gating for .ts-test", () => {
  const previous = {
    everyone: process.env.EVERYONE,
    owner: process.env.OWNER_NUMBER,
  };

  beforeEach(() => {
    process.env.EVERYONE = "true";
    process.env.OWNER_NUMBER = "628111";
  });

  afterEach(() => {
    if (previous.everyone === undefined) delete process.env.EVERYONE;
    else process.env.EVERYONE = previous.everyone;
    if (previous.owner === undefined) delete process.env.OWNER_NUMBER;
    else process.env.OWNER_NUMBER = previous.owner;
  });

  it("rejects non-owners before running any test process", async () => {
    const sent: Array<{ text?: string }> = [];
    const message = {
      sock: {
        sendMessage: async (_jid: string, content: { text?: string }) => {
          sent.push(content);
          return {};
        },
      },
      chatId: "628999@s.whatsapp.net",
      isGroup: false,
      senderJid: "628999@s.whatsapp.net",
      senderAlt: null,
      userId: "628999",
      phone: "628999",
      name: "Tester",
      text: ".ts-test",
      message: { messageTimestamp: Math.floor(Date.now() / 1000) },
      quoted: null,
    } as unknown as IncomingMessage;

    await handleIncoming(message);

    assert.match(sent[0]?.text ?? "", /hanya dapat digunakan pemilik bot/);
  });

  it("prints a command failure to the terminal and replies with the error", async () => {
    const command = findCommand("ts-test")!;
    const originalRun = command.run;
    command.run = async () => {
      throw new Error("router boom");
    };
    const sent: Array<{ text?: string }> = [];
    const message = {
      sock: {
        sendMessage: async (_jid: string, content: { text?: string }) => {
          sent.push(content);
          return {};
        },
      },
      chatId: "628111@s.whatsapp.net",
      isGroup: false,
      senderJid: "628111@s.whatsapp.net",
      senderAlt: null,
      userId: "628111",
      phone: "628111",
      name: "Owner",
      text: ".ts-test",
      message: { messageTimestamp: Math.floor(Date.now() / 1000) },
      quoted: null,
    } as unknown as IncomingMessage;
    const stderr = captureWrite(process.stderr);
    try {
      await handleIncoming(message);
    } finally {
      stderr.restore();
      command.run = originalRun;
    }

    assert.match(stderr.output(), /\[COMMAND ERROR\] whatsapp \.ts-test: Error: router boom/);
    assert.equal(sent[0]?.text ?? "", "Perintah gagal: router boom");
  });
});
