import { config } from "dotenv";
import { InputFile } from "grammy";
import { registerPanelBridge } from "./lib/panel-bridge.js";
import { getAllowedGroups, getAllowedTelegramGroupIds } from "./lib/config.js";
import { createBot } from "./bot.js";
import { closeDatabase, initDatabase } from "./lib/db.js";
import { checkRequiredTools, TOOLS } from "./lib/tools.js";
import { startWhatsApp } from "./whatsapp.js";
import type { WASocket } from "@whiskeysockets/baileys";
import { startLoanReminderScheduler } from "./lib/loans.js";
import { configureRuntime, flushRuntimeLogs, flushRuntimeMedia, logRuntimeEnvironment, parseRuntimeArgs, runtimeOptions, writeLog } from "./lib/runtime.js";

config();

try {
  configureRuntime(parseRuntimeArgs(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
writeLog("STARTUP", "bot starting");
if (runtimeOptions().saveMedia) {
  console.log(`Media disimpan di: ${runtimeOptions().mediaDirectory}`);
}

const token = process.env.BOT_TOKEN;

if (!token) {
  console.error(
    "BOT_TOKEN belum diisi. Salin .env.example menjadi .env lalu masukkan token dari @BotFather.",
  );
  process.exit(1);
}

const missingTools = await checkRequiredTools();
logRuntimeEnvironment(
  Object.fromEntries(Object.keys(TOOLS).map((name) => [name, !missingTools.includes(name as keyof typeof TOOLS)])),
);
if (missingTools.length > 0) {
  console.warn(
    `Peringatan: alat yang diperlukan belum tersedia: ${missingTools.join(", ")}. ` +
      "Perintah stiker dan unduhan tidak akan berfungsi sebelum alat tersebut dipasang.",
  );
}

try {
  initDatabase();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`Peringatan: basis data penyimpanan tidak dapat dibuka (${reason}). Statistik pengguna tidak tersedia.`);
}

const bot = createBot(token);

await bot.init();
console.log(`Bot berjalan sebagai @${bot.botInfo.username}`);

let whatsappSocket: WASocket | null = null;
const stopLoanReminders = startLoanReminderScheduler({
  telegram: async (userId, text) => { await bot.api.sendMessage(Number(userId), text); },
  whatsapp: async (userId, text) => {
    if (!whatsappSocket) throw new Error("WhatsApp belum tersambung.");
    const jid = userId.startsWith("lid:") ? `${userId.slice(4)}@lid` : `${userId}@s.whatsapp.net`;
    await whatsappSocket.sendMessage(jid, { text });
  },
});
const whatsapp = startWhatsApp((socket) => { whatsappSocket = socket; });
const stopPanelBridge = registerPanelBridge({
  targets: () => [
    ...getAllowedTelegramGroupIds().map(id => ({ platform: "telegram" as const, id: String(id), ready: bot.isRunning() })),
    ...getAllowedGroups().filter(id => id.endsWith("@g.us")).map(id => ({ platform: "whatsapp" as const, id, ready: !!whatsappSocket?.ws.isOpen })),
  ],
  send: async ({ platform, id, text, media }) => {
    if (platform === "telegram") {
      if (!media) return bot.api.sendMessage(Number(id), text);
      if (media.mime.startsWith("image/")) return bot.api.sendPhoto(Number(id), new InputFile(media.path), { caption: text });
      return bot.api.sendVideo(Number(id), new InputFile(media.path), { caption: text });
    }
    if (!whatsappSocket?.ws.isOpen) throw new Error("WhatsApp belum tersambung.");
    if (!media) return whatsappSocket.sendMessage(id, { text });
    if (media.mime.startsWith("image/")) return whatsappSocket.sendMessage(id, { image: { url: media.path }, caption: text });
    return whatsappSocket.sendMessage(id, { video: { url: media.path }, mimetype: media.mime, caption: text });
  },
});

let shuttingDown = false;
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  writeLog("SHUTDOWN", "bot stopping");
  stopLoanReminders();
  stopPanelBridge();
  await Promise.allSettled([bot.stop(), whatsapp?.close()]);
  await flushRuntimeMedia();
  closeDatabase();
  await flushRuntimeLogs();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

await bot.start({
  onStart: (botInfo) => {
    console.log(`Menunggu pembaruan... (@${botInfo.username})`);
  },
});
