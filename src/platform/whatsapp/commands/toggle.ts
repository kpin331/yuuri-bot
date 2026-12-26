import type { Role } from "../../../core/access.js";
import { isKnownCommand } from "../../../lib/command.js";
import { applyCommandToggle, parseToggleInput } from "../../../lib/commandcontrol.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage } from "../types.js";

function toggleTarget(raw: string): string {
  const token = raw.trim().split(/\s+/)[0] ?? "";
  return token.replace(/^[/$!]/, "").toLowerCase();
}

// Handles the administrative "!<command> on|off" syntax. This deliberately runs
// outside the quota and disabled-state checks so it can turn commands back on.
export async function runToggle(message: IncomingMessage, raw: string, role: Role): Promise<void> {
  if (!isKnownCommand(toggleTarget(raw))) {
    return;
  }
  const reply = replyTo(message);
  const parsed = parseToggleInput(raw);

  if (!parsed.ok) {
    // Only guide administrators; never spam ordinary chat that starts with "!".
    if (role !== "member") await sendText(reply, parsed.error);
    return;
  }

  if (role === "member") {
    await sendText(reply, "🚫 Hanya admin dan pemilik bot yang dapat mengubah status perintah.");
    return;
  }

  const result = applyCommandToggle(parsed.command, parsed.state, null);
  await sendText(reply, result.ok ? result.message : result.error);
}

export async function runOwnerToggle(message: IncomingMessage, raw: string, role: Role): Promise<void> {
  const reply = replyTo(message);
  if (role !== "owner") {
    await sendText(reply, "🚫 Hanya pemilik bot yang dapat menggunakan $toggle.");
    return;
  }
  if (!raw.trim()) {
    await sendText(reply, "Cara pakai: $toggle <perintah> on|off");
    return;
  }

  const parsed = parseToggleInput(raw);
  if (!parsed.ok) {
    await sendText(reply, parsed.error.replace("!<perintah> on|off", "$toggle <perintah> on|off"));
    return;
  }

  const result = applyCommandToggle(parsed.command, parsed.state, null);
  await sendText(reply, result.ok ? result.message : result.error);
}
