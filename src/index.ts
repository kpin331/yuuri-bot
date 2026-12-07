import { config } from "dotenv";
import { getBackupDirectory, getBackupRetentionDays, getOwnerNumbers } from "./lib/config.js";
import { closeDatabase, initDatabase, isDatabaseReady } from "./lib/db.js";
import { startDatabaseBackupScheduler } from "./lib/db-backup.js";
import { checkRequiredTools, TOOLS } from "./lib/tools.js";
import { startWhatsApp } from "./whatsapp.js";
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

if (getOwnerNumbers().length === 0) {
  console.error("Isi nomor pemilik WhatsApp melalui `npm run setup` sebelum menjalankan bot.");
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

let stopDatabaseBackups: (() => Promise<void>) | null = null;
if (isDatabaseReady()) {
  stopDatabaseBackups = startDatabaseBackupScheduler();
  console.log(
    `Backup basis data otomatis: ${getBackupDirectory()} (setiap 10-20 menit, simpan ${getBackupRetentionDays()} hari).`,
  );
}

const whatsapp = startWhatsApp();

let shuttingDown = false;
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  writeLog("SHUTDOWN", "bot stopping");
  try {
    await whatsapp.close();
  } finally {
    await flushRuntimeMedia();
    if (stopDatabaseBackups) await stopDatabaseBackups();
    closeDatabase();
    await flushRuntimeLogs();
  }
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
