import { checkRateLimit, consumeQuota, getQuota } from "../../core/access.js";
import type { Role } from "../../core/access.js";
import { formatWait } from "../../core/time.js";
import { logCommandError } from "../../lib/command-error.js";
import { generateGeminiReply, geminiChatErrorMessage, type GeminiImage, type GeminiReplyMode } from "../../lib/gemini-chat.js";
import { getStickerForName, getStickerOptions } from "../../lib/sticker-catalog.js";
import { replyTo, sendSticker, sendText } from "./reply.js";
import type { IncomingMessage } from "./types.js";

export interface AiReplyOptions {
  image?: GeminiImage;
  /** The router already spent a rate-limit slot before running the command. */
  skipRateLimit?: boolean;
  mode?: GeminiReplyMode;
}

export async function runWhatsAppAiReply(
  message: IncomingMessage,
  role: Role,
  prompt: string,
  options: AiReplyOptions = {},
): Promise<void> {
  const reply = replyTo(message);
  const quota = getQuota("whatsapp", message.userId, role, message.name);
  if (role !== "owner" && quota.quotaLeft < 1) {
    await sendText(reply, `Kuota harian habis. Diatur ulang dalam ${formatWait(quota.resetInSeconds)}.`);
    return;
  }
  if (!options.skipRateLimit) {
    const rate = checkRateLimit("whatsapp", message.userId);
    if (!rate.allowed) {
      await sendText(reply, `Terlalu banyak permintaan. Coba lagi dalam ${formatWait(rate.retryAfterSeconds)}.`);
      return;
    }
  }

  const mode = options.mode ?? "chat";
  try {
    const response = await generateGeminiReply(
      "whatsapp",
      message.userId,
      prompt,
      message.chatId,
      role === "owner",
      mode === "qa" ? [] : getStickerOptions("whatsapp"),
      message.name ?? "",
      options.image,
      { mode },
    );
    if (role !== "owner") consumeQuota("whatsapp", message.userId);
    await sendText(reply, response.text);
    if (mode !== "qa" && response.stickerName) {
      const sticker = getStickerForName("whatsapp", response.stickerName);
      if (sticker?.stickerData) {
        await sendSticker(reply, Buffer.from(sticker.stickerData))
          .catch((error) => logCommandError("whatsapp AI sticker", error));
      }
    }
  } catch (error) {
    logCommandError("whatsapp AI", error);
    await sendText(reply, geminiChatErrorMessage(error));
  }
}
