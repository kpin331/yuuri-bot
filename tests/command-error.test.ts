import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { logCommandError } from "../src/lib/command-error.js";
import { configureRuntime, flushRuntimeLogs, runtimeOptions } from "../src/lib/runtime.js";
import { handleShellMessage, type ShellMessageContext } from "../src/platform/shell.js";

const originalRuntime = runtimeOptions();
const originalCwd = process.cwd();
const originalFetch = globalThis.fetch;
const originalConsole = {
  log: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error,
};
const originalToken = process.env.COMMAND_ERROR_TEST_TOKEN;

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

function restoreState(): void {
  configureRuntime(originalRuntime);
  process.chdir(originalCwd);
  globalThis.fetch = originalFetch;
  console.log = originalConsole.log;
  console.info = originalConsole.info;
  console.warn = originalConsole.warn;
  console.error = originalConsole.error;
  if (originalToken === undefined) delete process.env.COMMAND_ERROR_TEST_TOKEN;
  else process.env.COMMAND_ERROR_TEST_TOKEN = originalToken;
}

afterEach(restoreState);

describe("command error logging", () => {
  it("prints details, extra fields, and causes with secrets redacted", () => {
    process.env.COMMAND_ERROR_TEST_TOKEN = "rahasia-token-12345";
    const stderr = captureWrite(process.stderr);
    try {
      const cause = new Error("akar /bot123:abc Bearer rahasia-bearer");
      const error = Object.assign(new Error("gagal rahasia-token-12345"), { cause, code: "E_UJI" });

      logCommandError("whatsapp .uji", error);

      const output = stderr.output();
      assert.match(output, /^\[COMMAND ERROR\] whatsapp \.uji: Error: gagal \[redacted\]/);
      assert.match(output, /Details: code=E_UJI/);
      assert.match(output, /Caused by: Error: akar \/bot\[redacted\] Bearer \[redacted\]/);
      assert.doesNotMatch(output, /rahasia-token-12345|rahasia-bearer|\/bot123:abc/);
    } finally {
      stderr.restore();
      delete process.env.COMMAND_ERROR_TEST_TOKEN;
    }
  });

  it("prints plain values that are not Error instances", () => {
    const stderr = captureWrite(process.stderr);
    try {
      logCommandError("shell", "boom mentah");
      logCommandError("shell objek", { code: "E_OBJ", detail: "rusak" });
      const output = stderr.output();
      assert.match(output, /\[COMMAND ERROR\] shell: boom mentah/);
      assert.match(output, /\[COMMAND ERROR\] shell objek: \{ code: 'E_OBJ', detail: 'rusak' \}/);
    } finally {
      stderr.restore();
    }
  });

  it("keeps error details on stderr and writes a redacted line when --log is active", async () => {
    const root = await mkdtemp(join(tmpdir(), "yuuri-command-error-"));
    process.env.COMMAND_ERROR_TEST_TOKEN = "rahasia-log-999";
    process.chdir(root);
    configureRuntime({
      saveMedia: false,
      mediaDirectory: join(root, "Media"),
      log: true,
      changelog: false,
      dev: false,
    });
    const stderr = captureWrite(process.stderr);
    const stdout = captureWrite(process.stdout);
    try {
      logCommandError("whatsapp .uji", new Error("meledak rahasia-log-999"));
      await flushRuntimeLogs();

      assert.match(
        stderr.output(),
        /\[COMMAND ERROR\] whatsapp \.uji: Error: meledak \[redacted\]/,
      );
      assert.doesNotMatch(stderr.output(), /rahasia-log-999/);
      assert.match(
        stdout.output(),
        /\[ERROR\] command=whatsapp \.uji status=failed error=Error: meledak \[redacted\]/,
      );
      const content = await readFile(join(root, "bot.log"), "utf8");
      assert.match(
        content,
        /\[ERROR\] command=whatsapp \.uji status=failed error=Error: meledak \[redacted\]/,
      );
      assert.doesNotMatch(content, /rahasia-log-999/);
    } finally {
      stderr.restore();
      stdout.restore();
      process.chdir(originalCwd);
      await rm(root, { recursive: true, force: true });
    }
  });

  it("prints shell handler errors to the terminal", async () => {
    const replies: string[] = [];
    let fail = true;
    const context: ShellMessageContext = {
      platform: "whatsapp",
      userId: "1",
      chatId: "10",
      isOwner: true,
      isPrivate: true,
      text: "$SHELL -E tidak-dikenal",
      reply: async (text) => {
        if (fail) {
          fail = false;
          throw new Error("reply boom");
        }
        replies.push(text);
      },
      sendSecretPhoto: async () => undefined,
    };
    const stderr = captureWrite(process.stderr);
    try {
      assert.equal(await handleShellMessage(context), true);
      assert.match(stderr.output(), /\[COMMAND ERROR\] SHELL: Error: reply boom/);
      assert.deepEqual(replies, ["Perintah SHELL gagal dijalankan."]);
    } finally {
      stderr.restore();
    }
  });
});
