import type { Role } from "../../../core/access.js";
import { getAiProvider, isAiProvider, setAiProvider, type AiProvider } from "../../../lib/ai-provider.js";
import { replyTo, sendText } from "../reply.js";
import type { IncomingMessage } from "../types.js";

function providerLabel(provider: AiProvider): string {
  return provider === "gemini" ? "Gemini" : "OpenRouter";
}

export async function runAiProviderCommand(message: IncomingMessage, args: string, role: Role): Promise<void> {
  const reply = replyTo(message);
  if (role !== "owner") {
    await sendText(reply, "🚫 Hanya pemilik bot yang dapat mengganti provider AI.");
    return;
  }

  const tokens = args.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const target = tokens[0] === "set" && tokens.length === 2 ? tokens[1] : null;
  if (!isAiProvider(target)) {
    await sendText(reply, `Provider AI saat ini: ${providerLabel(getAiProvider())}. Format: !ai set gemini|openrouter.`);
    return;
  }

  if (!setAiProvider(target)) {
    await sendText(reply, "Penyimpanan belum siap. Provider AI belum diubah.");
    return;
  }

  const keyName = target === "gemini" ? "GEMINI_API" : "OPENROUTER_API";
  const keyMissing = !process.env[keyName]?.trim();
  const warning = keyMissing ? ` ${keyName} belum diisi, jadi AI belum bisa menjawab.` : "";
  await sendText(reply, `Provider AI diubah ke ${providerLabel(target)}.${warning}`);
}
