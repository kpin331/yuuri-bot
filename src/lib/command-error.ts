import { inspect } from "node:util";
import { redactSensitiveText, writeLog } from "./runtime.js";

const SECRET_ENV_KEY = /(?:API(?:_KEY)?|TOKEN|SECRET|PASSWORD)$/i;

function formatError(error: unknown, seen = new Set<unknown>()): string {
  if (error instanceof Error) {
    if (seen.has(error)) return "[circular]";
    seen.add(error);
    const lines = [error.stack ?? `${error.name}: ${error.message}`];
    const extra = Object.entries(error)
      .filter(([key, value]) => !["name", "message", "stack", "cause"].includes(key) && value !== undefined)
      .map(([key, value]) => `${key}=${typeof value === "string" ? value : inspect(value, { depth: 2, breakLength: Infinity })}`);
    if (extra.length > 0) lines.push(`Details: ${extra.join(", ")}`);
    if (error.cause !== undefined) lines.push(`Caused by: ${formatError(error.cause, seen)}`);
    return lines.join("\n");
  }
  return typeof error === "string" ? error : inspect(error, { depth: 4, breakLength: 120 });
}

function redactErrorSecrets(value: string): string {
  let result = redactSensitiveText(value);
  for (const [key, secret] of Object.entries(process.env)) {
    if (!SECRET_ENV_KEY.test(key)) continue;
    const trimmed = secret?.trim();
    if (!trimmed || trimmed.length < 6) continue;
    result = result.split(trimmed).join("[redacted]");
  }
  return result;
}

export function logCommandError(label: string, error: unknown): void {
  const detail = redactErrorSecrets(formatError(error));
  // The runtime console wrapper omits error details when --log is active, so write to stderr directly.
  process.stderr.write(`[COMMAND ERROR] ${label}: ${detail}\n`);
  const summary = detail.replace(/\s+/g, " ").trim().slice(0, 1000);
  writeLog("ERROR", `command=${label} status=failed error=${summary}`);
}
