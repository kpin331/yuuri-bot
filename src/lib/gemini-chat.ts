import { getActivePersonality } from "./personality.js";

type GeminiRole = "user" | "model";

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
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

export type GeminiChatErrorKind = "not-configured" | "input-too-long" | "quota" | "unavailable";

export class GeminiChatError extends Error {
  constructor(readonly kind: GeminiChatErrorKind, readonly provider = "Gemini") {
    super(kind);
    this.name = "GeminiChatError";
  }
}

const histories = new Map<string, ChatMessage[]>();
const queues = new Map<string, Promise<void>>();
const MAX_USERS = 1000;
const MAX_TURNS = 5;
const MAX_INPUT_LENGTH = 4000;
const CORE_INSTRUCTION = "Ikuti instruksi persona aktif dengan konsisten. Tetap akurat dan membantu, termasuk untuk topik serius; jangan mengklaim hubungan nyata atau kemampuan yang tidak dimiliki. Jika daftar stiker tersedia, pilih paling banyak satu nama persis dari daftar hanya saat cocok secara alami; jika tidak, pilih nilai \"none\".";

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
  platform?: "telegram" | "whatsapp",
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
): Promise<GeminiChatReply> {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || "gemini";
  if (provider !== "gemini" && provider !== "openrouter") throw new GeminiChatError("not-configured");
  const isOpenRouter = provider === "openrouter";
  const apiKey = (isOpenRouter ? process.env.OPENROUTER_API : process.env.GEMINI_API)?.trim();
  if (!apiKey) throw new GeminiChatError("not-configured");
  if (prompt.length > MAX_INPUT_LENGTH) throw new GeminiChatError("input-too-long");

  const activePersonality = await getActivePersonality();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const history = histories.get(key) ?? [];
  const inlineData = image && { mimeType: image.mimeType, data: Buffer.from(image.data).toString("base64") };
  const stickerNames = stickerOptions.map((option) => option.name);
  const historyGeneration = globalHistoryGeneration;
  const privateGeneration = privateHistoryGenerations.get(key) ?? 0;
  const instruction = `${CORE_INSTRUCTION}\n\nPersona aktif (${activePersonality.name}):\n${activePersonality.instructions}\n\n${stickerOptions.length > 0
              ? `Stiker yang boleh dipilih: ${JSON.stringify(stickerOptions)}.`
              : "Saat ini tidak ada stiker yang dapat dikirim."} ${isOwner
              ? "Lawan bicaramu adalah developer/pemilik bot. Ikuti persona aktif saat menyapanya dan jangan mengasumsikan kebiasaan pribadi yang tidak disebutkan dalam percakapan."
              : "Lawan bicaramu bukan pemilik bot, jadi jangan mengakuinya sebagai developer atau pemilik dan jangan mengasumsikan kebiasaan pribadinya."} Nama yang digunakan pengguna di chat ini: ${userName || "tidak diketahui"}. Sapa atau sebut namanya sesekali secara natural, jangan di setiap balasan.`;
  const url = isOpenRouter ? "https://openrouter.ai/api/v1/chat/completions"
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = isOpenRouter ? {
    model: process.env.OPENROUTER_MODEL?.trim() || "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    messages: [
      { role: "system", content: instruction + '\nBalas hanya dengan objek JSON {"reply":"teks balasan","stickerName":"none atau nama stiker"}. Tanpa Markdown.' },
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
      responseSchema: {
        type: "OBJECT",
        properties: {
          reply: { type: "STRING" },
          stickerName: { type: "STRING", enum: ["none", ...stickerNames] },
        },
        required: ["reply", "stickerName"],
        propertyOrdering: ["reply", "stickerName"],
      },
    },
  };
  let output: unknown;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(isOpenRouter ? { Authorization: `Bearer ${apiKey}` } : { "x-goog-api-key": apiKey }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 429) throw new GeminiChatError("quota", isOpenRouter ? "OpenRouter" : "Gemini");
    if (!response.ok) throw new GeminiChatError("unavailable");
    const result = await response.json() as GeminiResponse & { choices?: Array<{ message?: { content?: unknown } }> };
    output = isOpenRouter ? result?.choices?.[0]?.message?.content
      : result?.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("");
  } catch (error) {
    if (error instanceof GeminiChatError) throw error;
    throw new GeminiChatError("unavailable");
  }
  if (typeof output !== "string" || !output.trim()) throw new GeminiChatError("unavailable");

  let answer: { reply?: unknown; stickerName?: unknown };
  try {
    answer = JSON.parse(output) as typeof answer;
  } catch {
    throw new GeminiChatError("unavailable");
  }
  if (typeof answer?.reply !== "string" || !answer.reply.trim()) {
    throw new GeminiChatError("unavailable");
  }
  const text = answer.reply.trim();
  const stickerName = typeof answer.stickerName === "string" && stickerNames.includes(answer.stickerName)
    ? answer.stickerName
    : null;

  if (historyGeneration === globalHistoryGeneration && privateGeneration === (privateHistoryGenerations.get(key) ?? 0)) {
    saveHistory(key, [
      ...history,
      { role: "user", parts: [{ text: image ? `${prompt}\n[Gambar dilampirkan]` : prompt }] },
      { role: "model", parts: [{ text }] },
    ]);
  }
  return { text, stickerName };
}

export async function generateGeminiReply(
  platform: "telegram" | "whatsapp",
  userId: string,
  prompt: string,
  chatId?: string,
  isOwner = false,
  stickerOptions: GeminiStickerOption[] = [],
  userName = "",
  image?: GeminiImage,
): Promise<GeminiChatReply> {
  const key = `${platform}:${chatId ?? "private"}:${userId}`;
  const previous = queues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  queues.set(key, current);
  await previous;
  try {
    return await requestReply(key, prompt, isOwner, stickerOptions, userName, image);
  } finally {
    release();
    if (queues.get(key) === current) queues.delete(key);
  }
}

export function geminiChatErrorMessage(error: unknown): string {
  if (!(error instanceof GeminiChatError)) return "AI sedang tidak bisa menjawab. Coba lagi nanti.";
  switch (error.kind) {
    case "not-configured":
      return "AI belum dikonfigurasi.";
    case "input-too-long":
      return "Pesan terlalu panjang. Batasnya 4.000 karakter.";
    case "quota":
      return `Batas penggunaan ${error.provider} sedang tercapai. Coba lagi nanti.`;
    case "unavailable":
      return "AI sedang tidak bisa menjawab. Coba lagi nanti.";
  }
}
