import { exec, type ExecOptions, type ExecResult } from "./exec.js";

export type TestExecutor = (command: string, args: string[], options?: ExecOptions) => Promise<ExecResult>;

export interface TestRunResult {
  code: number;
  output: string;
  durationMs: number;
}

const TEST_TIMEOUT_MS = 15 * 60_000;
const TEST_OUTPUT_LIMIT = 5 * 1024 * 1024;
const REPORT_OUTPUT_LIMIT = 16_000;

// Mirrors `npm test` without npm or a build, so a live bot can run it from the
// source tree while it keeps serving messages.
export async function runTestSuite(run: TestExecutor = exec): Promise<TestRunResult> {
  const started = Date.now();
  const result = await run(process.execPath, ["--import", "tsx", "--test", "tests/**/*.test.ts"], {
    cwd: process.cwd(),
    timeoutMs: TEST_TIMEOUT_MS,
    maxOutputBytes: TEST_OUTPUT_LIMIT,
  });
  const output = [result.stdout.trimEnd(), result.stderr.trimEnd()].filter(Boolean).join("\n");
  return { code: result.code, output, durationMs: Date.now() - started };
}

export function formatTestDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

export function formatTestReport(result: TestRunResult): string {
  const status = result.code === 0 ? "berhasil" : "gagal";
  const header = `Tes ${status} dalam ${formatTestDuration(result.durationMs)} (kode keluar ${result.code}).`;
  if (!result.output) return `${header}\nTidak ada output.`;
  if (result.output.length <= REPORT_OUTPUT_LIMIT) return `${header}\n${result.output}`;
  return `${header}\n… output awal dipotong.\n${result.output.slice(-REPORT_OUTPUT_LIMIT)}`;
}
