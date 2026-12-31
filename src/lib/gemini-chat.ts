import { getAiProvider } from "./ai-provider.js";
import { getActivePersonality } from "./personality.js";

type GeminiRole = "user" | "model";

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface ChatMessage {
  role: GeminiRole;
  parts: GeminiPart[];
}

export interface GeminiImage {
  mimeType: string;
  data: Uint8Array;
}

export interface GeminiStickerOption {
  name: string;
  description: string;
}

export interface GeminiChatReply {
  text: string;
  stickerName: string | null;
}

export type GeminiReplyMode = "chat" | "qa";

export interface GeminiReplyOptions {
  mode?: GeminiReplyMode;
}

export type GeminiChatErrorKind = "not-configured" | "input-too-long" | "quota" | "unavailable";

export class GeminiChatError extends Error {
  constructor(
    readonly kind: GeminiChatErrorKind,
    readonly provider = "OpenRouter",
    readonly detail?: string,
  ) {
    super(kind);
    this.name = "GeminiChatError";
  }
}

const histories = new Map<string, ChatMessage[]>();
const queues = new Map<string, Promise<void>>();
const MAX_USERS = 1000;
const MAX_TURNS = 5;
const MAX_INPUT_LENGTH = 4000;
const MAX_ERROR_DETAIL_LENGTH = 300;
const INVALID_REPLY_DETAIL = "balasan provider tidak valid";
const CORE_INSTRUCTION = "Ikuti instruksi persona aktif dengan konsisten. Tetap akurat dan membantu, termasuk untuk topik serius; jangan mengklaim hubungan nyata atau kemampuan yang tidak dimiliki. Jika daftar stiker tersedia, pilih paling banyak satu nama persis dari daftar hanya saat cocok secara alami; jika tidak, pilih nilai \"none\".";
const QA_INSTRUCTION = "Jawab pertanyaan pengguna secara langsung, akurat, dan ringkas. Jangan memakai persona, roleplay, atau gaya peran tertentu. Jika kamu tidak tahu, katakan tidak tahu.";

function cleanErrorDetail(value: string, apiKey: string): string | null {
  const detail = value
    .split(apiKey)
    .join("[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_ERROR_DETAIL_LENGTH);
  return detail || null;
}

function readErrorMessage(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return null;
}

function extractProviderError(raw: string, apiKey: string): string | null {
  const body = raw.trim();
  if (!body) return null;

  let detail = body;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (typeof parsed === "string") {
      detail = parsed;
    } else if (parsed && typeof parsed === "object") {
      const payload = parsed as {
        error?: unknown;
        message?: unknown;
        choices?: Array<{ error?: unknown }>;
      };
      const choiceError = payload.choices?.find((choice) => choice?.error)?.error;
      detail = readErrorMessage(payload.error)
        ?? readErrorMessage(choiceError)
        ?? (typeof payload.message === "string" ? payload.message : "");
      if (!detail) return null;
    } else {
      return null;
    }
  } catch {
    // Plain text error body.
  }
  return cleanErrorDetail(detail, apiKey);
}

function saveHistory(key: string, history: ChatMessage[]): void {
  if (!histories.has(key) && histories.size >= MAX_USERS) {
    const oldest = histories.keys().next().value;
    if (oldest !== undefined) histories.delete(oldest);
  }
  histories.delete(key);
  histories.set(key, history.slice(-MAX_TURNS * 2));
}

let globalHistoryGeneration = 0;
const privateHistoryGenerations = new Map<string, number>();

export async function resetGeminiHistory(
  scope: "global" | "private",
  platform?: "whatsapp",
  userId?: string,
  chatId?: string,
): Promise<void> {
  if (scope === "global") {
    globalHistoryGeneration++;
    histories.clear();
    await Promise.all([...queues.values()]);
    return;
  }
  if (!platform || !userId || !chatId) return;
  const key = `${platform}:${chatId}:${userId}`;
  privateHistoryGenerations.set(key, (privateHistoryGenerations.get(key) ?? 0) + 1);
  histories.delete(key);
  await queues.get(key);
}

async function requestReply(
  key: string,
  prompt: string,
  isOwner: boolean,
  stickerOptions: GeminiStickerOption[],
  userName: string,
  image?: GeminiImage,
  mode: GeminiReplyMode = "chat",
): Promise<GeminiChatReply> {
  const provider = getAiProvider();
  const providerName = provider === "openrouter" ? "OpenRouter" : "Gemini";
  const apiKey = (provider === "openrouter" ? process.env.OPENROUTER_API : process.env.GEMINI_API)?.trim();
  if (!apiKey) throw new GeminiChatError("not-configured", providerName);
  if (prompt.length > MAX_INPUT_LENGTH) throw new GeminiChatError("input-too-long");

  const isQa = mode === "qa";
  const activePersonality = isQa ? null : await getActivePersonality();
  const history = isQa ? [] : histories.get(key) ?? [];
  const inlineData = image && { mimeType: image.mimeType, data: Buffer.from(image.data).toString("base64") };
  const stickerNames = stickerOptions.map((option) => option.name);
  const historyGeneration = globalHistoryGeneration;
  const privateGeneration = privateHistoryGenerations.get(key) ?? 0;
  const instruction = activePersonality
    ? `${CORE_INSTRUCTION}\n\nPersona aktif (${activePersonality.name}):\n${activePersonality.instructions}\n\n${stickerOptions.length > 0
              ? `Stiker yang boleh dipilih: ${JSON.stringify(stickerOptions)}.`
              : "Saat ini tidak ada stiker yang dapat dikirim."} ${isOwner
              ? "Lawan bicaramu adalah developer/pemilik bot. Ikuti persona aktif saat menyapanya dan jangan mengasumsikan kebiasaan pribadi yang tidak disebutkan dalam percakapan."
              : "Lawan bicaramu bukan pemilik bot, jadi jangan mengakuinya sebagai developer atau pemilik dan jangan mengasumsikan kebiasaan pribadinya."} Nama yang digunakan pengguna di chat ini: ${userName || "tidak diketahui"}. Sapa atau sebut namanya sesekali secara natural, jangan di setiap balasan.`
    : QA_INSTRUCTION;
  const responseFormat = isQa
    ? 'Balas hanya dengan objek JSON {"reply":"teks jawaban"}. Tanpa Markdown.'
    : 'Balas hanya dengan objek JSON {"reply":"teks balasan","stickerName":"none atau nama stiker"}. Tanpa Markdown.';
  const isOpenRouter = provider === "openrouter";
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const url = isOpenRouter
    ? "https://openrouter.ai/api/v1/chat/completions"
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = isOpenRouter ? {
    model: getOpenRouterModel(),
    messages: [
      { role: "system", content: `${instruction}\n${responseFormat}` },
      ...history.map(message => ({
        role: message.role === "model" ? "assistant" : "user",
        content: message.parts.map(part => part.text).join(""),
      })),
      { role: "user", content: inlineData ? [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: `data:${inlineData.mimeType};base64,${inlineData.data}` } },
      ] : prompt },
    ],
    max_tokens: 600,
  } : {
    systemInstruction: { parts: [{ text: instruction }] },
    contents: [...history, { role: "user", parts: [{ text: prompt }, ...(inlineData ? [{ inlineData }] : [])] }],
    generationConfig: {
      maxOutputTokens: 600,
      responseMimeType: "application/json",
      responseSchema: isQa
        ? {
          type: "OBJECT",
          properties: { reply: { type: "STRING" } },
          required: ["reply"],
          propertyOrdering: ["reply"],
        }
        : {
          type: "OBJECT",
          properties: {
            reply: { type: "STRING" },
            stickerName: { type: "STRING", enum: [...new Set(["none", ...stickerNames])] },
          },
          required: ["reply", "stickerName"],
          propertyOrdering: ["reply", "stickerName"],
        },
    },
  };
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(isOpenRouter ? { Authorization: `Bearer ${apiKey}` } : { "x-goog-api-key": apiKey }),
  };
  let raw: string;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 429) throw new GeminiChatError("quota", providerName);
    raw = await response.text();
    if (!response.ok) {
      const detail = extractProviderError(raw, apiKey) ?? `HTTP ${response.status}`;
      throw new GeminiChatError("unavailable", providerName, detail);
    }
  } catch (error) {
    if (error instanceof GeminiChatError) throw error;
    const detail = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
      ? "timeout"
      : "koneksi gagal";
    throw new GeminiChatError("unavailable", providerName, detail);
  }

  let result: {
    choices?: Array<{ message?: { content?: unknown }; error?: unknown }>;
    candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
  };
  try {
    result = JSON.parse(raw) as typeof result;
  } catch {
    throw new GeminiChatError("unavailable", providerName, INVALID_REPLY_DETAIL);
  }
  let output: unknown;
  if (isOpenRouter) {
    const choice = result?.choices?.[0];
    if (choice?.error) {
      throw new GeminiChatError("unavailable", providerName, extractProviderError(raw, apiKey) ?? INVALID_REPLY_DETAIL);
    }
    output = choice?.message?.content;
  } else {
    output = result?.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("");
  }
  if (typeof output !== "string" || !output.trim()) {
    throw new GeminiChatError("unavailable", providerName, extractProviderError(raw, apiKey) ?? INVALID_REPLY_DETAIL);
  }

  let answer: { reply?: unknown; stickerName?: unknown };
  try {
    answer = JSON.parse(output) as typeof answer;
  } catch {
    throw new GeminiChatError("unavailable", providerName, INVALID_REPLY_DETAIL);
  }
  if (typeof answer?.reply !== "string" || !answer.reply.trim()) {
    throw new GeminiChatError("unavailable", providerName, INVALID_REPLY_DETAIL);
  }
  const text = answer.reply.trim();
  const stickerName = !isQa && typeof answer.stickerName === "string" && stickerNames.includes(answer.stickerName)
    ? answer.stickerName
    : null;

  if (!isQa && historyGeneration === globalHistoryGeneration && privateGeneration === (privateHistoryGenerations.get(key) ?? 0)) {
    saveHistory(key, [
      ...history,
      { role: "user", parts: [{ text: image ? `${prompt}\n[Gambar dilampirkan]` : prompt }] },
      { role: "model", parts: [{ text }] },
    ]);
  }
  return { text, stickerName };
}

const DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export function getOpenRouterModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
}

export async function probeOpenRouter(
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  const apiKey = process.env.OPENROUTER_API?.trim();
  if (!apiKey) return null;
  const response = await fetchImpl("https://openrouter.ai/api/v1/key", {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
  });
  await response.body?.cancel().catch(() => undefined);
  return response.status;
}

export async function generateGeminiReply(
  platform: "whatsapp",
  userId: string,
  prompt: string,
  chatId?: string,
  isOwner = false,
  stickerOptions: GeminiStickerOption[] = [],
  userName = "",
  image?: GeminiImage,
  options: GeminiReplyOptions = {},
): Promise<GeminiChatReply> {
  const key = `${platform}:${chatId ?? "private"}:${userId}`;
  const mode = options.mode ?? "chat";
  if (mode === "qa") {
    return requestReply(key, prompt, isOwner, stickerOptions, userName, image, mode);
  }
  const previous = queues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(key, current);
  await previous;
  try {
    return await requestReply(key, prompt, isOwner, stickerOptions, userName, image, mode);
  } finally {
    release();
    if (queues.get(key) === current) queues.delete(key);
  }
}

export function geminiChatErrorMessage(error: unknown): string {
  if (!(error instanceof GeminiChatError)) return "AI tidak menjawab. ERR: (kesalahan internal)";
  switch (error.kind) {
    case "not-configured":
      return "AI belum dikonfigurasi.";
    case "input-too-long":
      return "Pesan terlalu panjang. Batasnya 4.000 karakter.";
    case "quota":
      return `Batas penggunaan ${error.provider} sedang tercapai. Coba lagi nanti.`;
    case "unavailable":
      return `AI tidak menjawab. ERR: (${error.detail ?? "tanpa detail dari provider"})`;
  }
}
