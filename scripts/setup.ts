// Interactive setup and re-auth helper, run with `npm run setup`.
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stdin as input, stdout as output } from "node:process";
import { createInterface, type Interface } from "node:readline/promises";
import { config } from "dotenv";
import { getOwnerNumbers, getWaAuthDir } from "../src/lib/config.js";
import {
  buildEnvFile,
  normalizePhoneNumber,
  validatePhoneNumber,
} from "../src/lib/envfile.js";

const ENV_PATH = join(process.cwd(), ".env");
const TEMPLATE_PATH = join(process.cwd(), ".env.example");
const WA_LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

config();

async function ask(
  rl: Interface,
  question: string,
  options: { defaultValue?: string } = {},
): Promise<string> {
  const suffix = options.defaultValue !== undefined ? ` [${options.defaultValue}]` : "";
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  return answer.length > 0 ? answer : (options.defaultValue ?? "");
}

async function confirm(rl: Interface, question: string, defaultYes = true): Promise<boolean> {
  const answer = (await rl.question(`${question} [${defaultYes ? "Y/n" : "y/N"}]: `))
    .trim()
    .toLowerCase();
  if (answer.length === 0) return defaultYes;
  return answer === "y" || answer === "yes";
}

async function readExistingEnv(): Promise<string> {
  if (!existsSync(ENV_PATH)) return "";
  return readFile(ENV_PATH, "utf8");
}

async function writeEnv(updates: Record<string, string>): Promise<void> {
  const template = await readFile(TEMPLATE_PATH, "utf8");
  const existing = await readExistingEnv();
  await writeFile(ENV_PATH, buildEnvFile({ template, existing, updates }), "utf8");
}

async function hasRegisteredSession(authDir: string): Promise<boolean> {
  const credsPath = join(authDir, "creds.json");
  if (!existsSync(credsPath)) return false;
  try {
    const creds = JSON.parse(await readFile(credsPath, "utf8")) as { registered?: boolean; account?: object; me?: { id?: string } };
    return creds.registered === true || (!!creds.account && !!creds.me?.id);
  } catch {
    return false;
  }
}

async function waitForLogin(pairing: boolean): Promise<void> {
  const { connectWhatsApp } = await import("../src/platform/whatsapp/connection.js");
  console.log(
    pairing
      ? "Meminta kode penautan… (masukkan di WhatsApp > Perangkat tertaut > Tautkan dengan nomor telepon)"
      : "Menunggu pemindaian QR… (WhatsApp > Perangkat tertaut > Tautkan perangkat)",
  );

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void connection.close().finally(() => {
        if (error) reject(error);
        else resolve();
      });
    };
    const timer = setTimeout(() => {
      console.log("Waktu tunggu login WhatsApp habis.");
      finish(new Error("Waktu tunggu login WhatsApp habis"));
    }, WA_LOGIN_TIMEOUT_MS);
    const connection = connectWhatsApp({
      onIncoming: async () => undefined,
      onOpen: () => finish(),
    });
  });
}

async function whatsappSetup(rl: Interface): Promise<void> {
  console.log("\n--- WhatsApp ---");
  const authDir = getWaAuthDir();

  const configuredNumber = getOwnerNumbers()[0];
  let number = configuredNumber ?? "";
  while (validatePhoneNumber(number) !== null) {
    if (number.length > 0) console.log(`  ${validatePhoneNumber(number)}`);
    number = normalizePhoneNumber(
      await ask(rl, "Nomor WhatsApp pemilik (format internasional, angka saja, contoh: 6281234567890)"),
    );
  }
  if (await hasRegisteredSession(authDir)) {
    console.log(`Sesi WhatsApp sudah tersedia di "${authDir}".`);
    if (!(await confirm(rl, "Masuk lagi? Sesi saat ini akan diganti.", false))) {
      if (number !== configuredNumber) await writeEnv({ OWNER_NUMBER: number });
      console.log("Sesi WhatsApp yang ada tetap digunakan.");
      return;
    }
    await rm(authDir, { recursive: true, force: true });
    console.log("Sesi lama dihapus.");
  }

  const mode = await ask(rl, "Metode login: 1) kode QR, 2) kode penautan", { defaultValue: "1" });
  const pairing = mode.trim() === "2";

  process.env.OWNER_NUMBER = number;
  if (pairing) {
    process.env.PAIRING_NUMBER = number;
    await writeEnv({ OWNER_NUMBER: number, PAIRING_NUMBER: number });
  } else {
    delete process.env.PAIRING_NUMBER;
    await writeEnv({ OWNER_NUMBER: number, PAIRING_NUMBER: "" });
  }

  await waitForLogin(pairing);
  console.log("Login WhatsApp selesai. Sesi tersimpan di folder auth.");
}

async function main(): Promise<void> {
  if (!existsSync(TEMPLATE_PATH)) {
    throw new Error("Jalankan perintah ini dari folder utama proyek (.env.example tidak ditemukan).");
  }

  const rl = createInterface({ input, output });
  rl.on("SIGINT", () => {
    console.log("\nDibatalkan.");
    process.exit(130);
  });

  try {
    console.log("=== Penyiapan Yuuri Bot ===");
    await whatsappSetup(rl);

    console.log("\nSelesai. Jalankan bot dengan `npm run dev` (atau `npm start` setelah `npm run build`).");
  } finally {
    rl.close();
  }
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
