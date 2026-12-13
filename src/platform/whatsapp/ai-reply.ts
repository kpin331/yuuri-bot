import { checkRateLimit, consumeQuota, getQuota } from "../../core/access.js";
import type { Role } from "../../core/access.js";
import { formatWait } from "../../core/time.js";
import { generateGeminiReply, geminiChatErrorMessage, type GeminiImage } from "../../lib/gemini-chat.js";
import { consumeStickerExplanation, getStickerForName, getStickerOptions } from "../../lib/sticker-catalog.js";
import { replyTo, sendSticker, sendText } from "./reply.js";
import type { IncomingMessage } from "./types.js";

export interface AiReplyOptions {
  image?: GeminiImage;
  /** The router already spent a rate-limit slot before running the command. */
  skipRateLimit?: boolean;
  /** A direct command prompt is unrelated to a sticker the user is explaining. */
  skipStickerContext?: boolean;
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

  const pending = options.skipStickerContext
    ? null
    : consumeStickerExplanation("whatsapp", message.chatId, message.userId);
  const contextualPrompt = pending
    ? `Konteks: pengguna baru saja menjelaskan arti stiker yang belum dikenal. Gunakan penjelasan ini sekali saja.\nPenjelasan pengguna: ${prompt}`
    : prompt;
  try {
    const response = await generateGeminiReply(
      "whatsapp",
      message.userId,
      contextualPrompt,
      message.chatId,
      role === "owner",
      getStickerOptions("whatsapp"),
      message.name ?? "",
      options.image,
    );
    if (role !== "owner") consumeQuota("whatsapp", message.userId);
    await sendText(reply, response.text);
    if (response.stickerName) {
      const sticker = getStickerForName("whatsapp", response.stickerName);
      if (sticker?.stickerData) await sendSticker(reply, Buffer.from(sticker.stickerData)).catch(() => undefined);
    }
  } catch (error) {
    await sendText(reply, geminiChatErrorMessage(error));
  }
}
