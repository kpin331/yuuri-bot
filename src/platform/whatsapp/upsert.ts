export const APPEND_MAX_AGE_MS = 5 * 60 * 1000;
const SEEN_LIMIT = 1000;

function secondsOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  if (value && typeof value === "object") {
    const text = String(value);
    if (text !== "[object Object]") return Number(text);
  }
  return Number.NaN;
}

// Baileys marks offline catch-up messages as "append". Only recent ones are
// accepted so a reconnect cannot replay old commands; history sync stays out.
export function shouldHandleUpsert(
  message: { messageTimestamp?: unknown },
  type: string,
  now = Date.now(),
): boolean {
  if (type === "notify") return true;
  if (type !== "append") return false;
  const seconds = secondsOf(message.messageTimestamp);
  if (!Number.isFinite(seconds) || seconds <= 0) return false;
  return now - seconds * 1000 <= APPEND_MAX_AGE_MS;
}

export interface UpsertCounts {
  received: number;
  accepted: number;
  skippedOld: number;
  skippedDuplicate: number;
  skippedIgnored: number;
}

export function formatUpsertCounts(type: string, counts: UpsertCounts): string {
  return `type=${type} received=${counts.received} accepted=${counts.accepted} skipped_old=${counts.skippedOld} skipped_duplicate=${counts.skippedDuplicate} skipped_ignored=${counts.skippedIgnored}`;
}

export function createMessageDeduper(
  limit = SEEN_LIMIT,
): (message: { key?: { id?: string | null; remoteJid?: string | null } }) => boolean {
  const seen = new Set<string>();
  return (message) => {
    const id = message.key?.id;
    if (!id) return true;
    const key = `${message.key?.remoteJid ?? ""}:${id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > limit) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
    return true;
  };
}
