import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  closeDatabase,
  getWaRegistration,
  initDatabase,
  isWaRegistered,
  recordWaIncoming,
} from "../src/lib/db.js";
import { configureRuntime, runtimeOptions } from "../src/lib/runtime.js";
import { bratStore } from "../src/platform/whatsapp/commands/brat.js";
import { daftarStore, DaftarSessionStore } from "../src/platform/whatsapp/commands/daftar.js";
import { playStore } from "../src/platform/whatsapp/commands/play.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const REGISTER_REQUIRED_MESSAGE =
  "🚫kamu belum daftar. silahkan pakai .daftar untuk melanjutkan";

const originalRuntime = runtimeOptions();
const previous = {
  everyone: process.env.EVERYONE,
  owner: process.env.OWNER_NUMBER,
  admins: process.env.ADMIN_NUMBERS,
  registerOnly: process.env.REGISTER_ONLY,
  rateLimit: process.env.RATE_LIMIT,
};

interface Sent {
  text?: string;
  mentions?: string[];
}

function createMessage(
  text: string,
  phone: string,
  options: {
    name?: string;
    isGroup?: boolean;
    groupId?: string;
    innerMessage?: Record<string, unknown>;
    groupAdmins?: string[];
  } = {},
) {
  const sent: Sent[] = [];
  let counter = 0;
  const isGroup = options.isGroup ?? false;
  const groupAdmins = options.groupAdmins ?? [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    profilePictureUrl: async () => undefined,
    groupMetadata: async () => ({
      id: options.groupId ?? "9999@g.us",
      subject: "Grup Uji",
      participants: groupAdmins.map((adminPhone) => ({
        id: `${adminPhone}@s.whatsapp.net`,
        phoneNumber: adminPhone,
        admin: "admin",
      })),
    }),
    sendMessage: async (_jid: string, content: Sent) => {
      counter += 1;
      sent.push(content);
      return { key: { id: `sent-${counter}` } };
    },
  };
  const message = {
    sock,
    chatId: isGroup ? (options.groupId ?? "9999@g.us") : `${phone}@s.whatsapp.net`,
    isGroup,
    senderJid: `${phone}@s.whatsapp.net`,
    senderAlt: null,
    userId: phone,
    phone,
    name: options.name ?? "Tester",
    text,
    message: {
      key: { id: `incoming-${phone}-${counter}` },
      ...(options.innerMessage ? { message: options.innerMessage } : {}),
    },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

async function send(
  text: string,
  phone: string,
  options?: Parameters<typeof createMessage>[2],
): Promise<string[]> {
  const { message, sent } = createMessage(text, phone, options);
  await handleIncoming(message);
  return sent.map((item) => item.text ?? "");
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  daftarStore.clear();
  process.env.EVERYONE = "true";
  process.env.OWNER_NUMBER = "628111";
  process.env.RATE_LIMIT = "100";
  delete process.env.ADMIN_NUMBERS;
  delete process.env.REGISTER_ONLY;
  configureRuntime({ ...originalRuntime, dev: false });
});

afterEach(() => {
  daftarStore.clear();
  closeDatabase();
  configureRuntime(originalRuntime);
  if (previous.everyone === undefined) delete process.env.EVERYONE;
  else process.env.EVERYONE = previous.everyone;
  if (previous.owner === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = previous.owner;
  if (previous.admins === undefined) delete process.env.ADMIN_NUMBERS;
  else process.env.ADMIN_NUMBERS = previous.admins;
  if (previous.registerOnly === undefined) delete process.env.REGISTER_ONLY;
  else process.env.REGISTER_ONLY = previous.registerOnly;
  if (previous.rateLimit === undefined) delete process.env.RATE_LIMIT;
  else process.env.RATE_LIMIT = previous.rateLimit;
});

describe("WhatsApp .daftar registration", () => {
  it("walks through gender, validates age, stores data, and sends the welcome message", async () => {
    process.env.REGISTER_ONLY = "true";
    const phone = "628201";
    const name = "Budi Santoso";

    const start = createMessage(".daftar", phone, { name });
    await handleIncoming(start.message);
    assert.equal(
      start.sent[0]?.text,
      "Pilih gender:\n1. Pria\n2. Wanita\n3. Custom\n\nBalas dengan angka 1, 2, atau 3.",
    );
    assert.equal(isWaRegistered(phone), false);

    assert.deepEqual(await send("1", phone, { name }), ["Masukkan umur kamu (angka 1-120):"]);
    for (const invalid of ["dua puluh", "0", "121"]) {
      assert.deepEqual(await send(invalid, phone, { name }), [
        "Umur harus berupa angka 1 sampai 120.",
      ]);
      assert.equal(isWaRegistered(phone), false);
    }

    const finished = createMessage("25", phone, { name });
    await handleIncoming(finished.message);
    assert.equal(
      finished.sent[0]?.text,
      [
        "selamat datang,@628201 ! kamu sudah didaftarkan ke bot ini.",
        "",
        "nama: Budi Santoso",
        "umur: 25",
        "gender: Pria",
        "",
        "dan semua fitur sudah tidak digate lagi",
      ].join("\n"),
    );
    assert.deepEqual(finished.sent[0]?.mentions, ["628201@s.whatsapp.net"]);

    const registration = getWaRegistration(phone);
    assert.equal(registration?.displayName, name);
    assert.equal(registration?.age, 25);
    assert.equal(registration?.gender, "Pria");
    assert.equal(isWaRegistered(phone), true);

    assert.deepEqual(await send(".daftar", phone, { name }), [
      "Kamu sudah terdaftar.\n\nnama: Budi Santoso\numur: 25\ngender: Pria",
    ]);
    assert.deepEqual(await send(".calc 2+2", phone, { name }), ["Hasil: 4"]);
  });

  it("supports custom gender, rejects oversized custom input, and falls back to the stored name", async () => {
    process.env.REGISTER_ONLY = "true";
    const phone = "628202";
    recordWaIncoming({ userId: phone, displayName: "Nama Tersimpan" });

    const start = createMessage(".daftar", phone, { name: "" });
    await handleIncoming(start.message);
    assert.match(start.sent[0]?.text ?? "", /Pilih gender:/);

    assert.deepEqual(await send("3", phone, { name: "" }), ["Tulis gender kamu:"]);
    assert.deepEqual(await send("x".repeat(41), phone, { name: "" }), [
      "Gender terlalu panjang. Tulis maksimal 40 karakter.",
    ]);
    assert.deepEqual(await send("  Non   biner  ", phone, { name: "" }), [
      "Masukkan umur kamu (angka 1-120):",
    ]);

    const finished = createMessage("17", phone, { name: "" });
    await handleIncoming(finished.message);
    assert.equal(
      finished.sent[0]?.text,
      [
        "selamat datang,@628202 ! kamu sudah didaftarkan ke bot ini.",
        "",
        "nama: Nama Tersimpan",
        "umur: 17",
        "gender: Non biner",
        "",
        "dan semua fitur sudah tidak digate lagi",
      ].join("\n"),
    );
    assert.deepEqual(finished.sent[0]?.mentions, ["628202@s.whatsapp.net"]);

    const registration = getWaRegistration(phone);
    assert.equal(registration?.displayName, "Nama Tersimpan");
    assert.equal(registration?.gender, "Non biner");
    assert.equal(registration?.age, 17);
  });

  it("expires pending registration sessions", () => {
    let now = 1000;
    const store = new DaftarSessionStore(2000, () => now);
    store.create({ chatId: "c1", userId: "u1", stage: "gender" });
    now = 2999;
    assert.ok(store.get("c1", "u1"));
    now = 3000;
    assert.equal(store.get("c1", "u1"), null);
  });
});

describe("WhatsApp registration gating", () => {
  it("blocks gated commands, AI text, jarvis, stickers, and active sessions with the exact notice", async () => {
    process.env.REGISTER_ONLY = "true";
    const phone = "628301";
    const expected = [REGISTER_REQUIRED_MESSAGE];

    assert.deepEqual(await send(".calc 2+2", phone), expected);
    assert.deepEqual(await send(".brat tes", phone), expected);
    assert.deepEqual(await send("halo", phone), expected);
    assert.deepEqual(await send("jarvis", phone), expected);
    assert.deepEqual(
      await send("", phone, {
        innerMessage: { stickerMessage: { mimetype: "image/webp", url: "https://example.test/s.webp" } },
      }),
      expected,
    );

    const chatId = `${phone}@s.whatsapp.net`;
    bratStore.create({ chatId, userId: phone, text: "tes" });
    assert.deepEqual(await send("1", phone), expected);
    bratStore.delete(chatId, phone);

    playStore.create({ chatId, userId: phone, stage: "choose", results: [] });
    assert.deepEqual(await send("1", phone), expected);
    playStore.delete(chatId, phone);
  });

  it("still allows .daftar and active onboarding replies while gating is on", async () => {
    process.env.REGISTER_ONLY = "true";
    const phone = "628302";

    const start = createMessage(".daftar", phone);
    await handleIncoming(start.message);
    assert.match(start.sent[0]?.text ?? "", /Pilih gender:/);

    const pick = createMessage("2", phone);
    await handleIncoming(pick.message);
    assert.deepEqual(
      pick.sent.map((item) => item.text),
      ["Masukkan umur kamu (angka 1-120):"],
    );
  });

  it("exempts the owner, admins, and group admins", async () => {
    process.env.REGISTER_ONLY = "true";
    process.env.ADMIN_NUMBERS = "628333";

    assert.deepEqual(await send(".calc 2+2", "628111"), ["Hasil: 4"]);
    assert.deepEqual(await send(".calc 2+2", "628333"), ["Hasil: 4"]);

    const groupAdmin = await send(".calc 2+2", "628444", {
      isGroup: true,
      groupId: "7777@g.us",
      groupAdmins: ["628444"],
    });
    assert.deepEqual(groupAdmin, ["Hasil: 4"]);

    const member = await send(".calc 2+2", "628555", {
      isGroup: true,
      groupId: "7777@g.us",
      groupAdmins: ["628444"],
    });
    assert.deepEqual(member, [REGISTER_REQUIRED_MESSAGE]);
  });

  it("keeps existing behavior when REGISTER_ONLY is off", async () => {
    const phone = "628305";
    assert.deepEqual(await send(".calc 2+2", phone), ["Hasil: 4"]);
  });
});
