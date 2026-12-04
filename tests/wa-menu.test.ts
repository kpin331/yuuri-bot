import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createCipheriv } from "node:crypto";
import { getMediaKeys } from "@whiskeysockets/baileys";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { allCommands, findCommand } from "../src/platform/whatsapp/commands/index.js";
import { configureRuntime, runtimeOptions } from "../src/lib/runtime.js";
import { buildMenu, menuCommand, startCommand } from "../src/platform/whatsapp/commands/menu.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface Sent {
  jid: string;
  content: { text?: string; image?: Buffer; caption?: string };
}

function makeMessage(sock: object): IncomingMessage {
  return {
    sock,
    chatId: "111@s.whatsapp.net",
    isGroup: false,
    senderJid: "222@s.whatsapp.net",
    senderAlt: null,
    userId: "222",
    phone: "222",
    name: "Tester",
    text: ".menu",
    message: {},
    quoted: null,
  } as unknown as IncomingMessage;
}

const originalFetch = globalThis.fetch;
const originalRuntime = runtimeOptions();
const originalAllowedGroups = process.env.ALLOWED_GROUPS;

afterEach(() => {
  globalThis.fetch = originalFetch;
  configureRuntime(originalRuntime);
  if (originalAllowedGroups === undefined) delete process.env.ALLOWED_GROUPS;
  else process.env.ALLOWED_GROUPS = originalAllowedGroups;
});

describe("whatsapp menu", () => {
  it("uses the owner's saved header before requesting a profile photo", async () => {
    initDatabase(":memory:");
    try {
      assert.equal(findCommand("picheader")?.ownerOnly, true);
      const photo = Buffer.from("custom header");
      const mediaKey = Buffer.alloc(32, 1);
      const { cipherKey, iv } = await getMediaKeys(mediaKey, "image");
      const cipher = createCipheriv("aes-256-cbc", cipherKey, iv);
      const encrypted = Buffer.concat([cipher.update(photo), cipher.final(), Buffer.alloc(10)]);
      globalThis.fetch = async () => new Response(new Uint8Array(encrypted));
      const sent: Sent[] = [];
      const message = makeMessage({ sendMessage: async (jid: string, content: Sent["content"]) => { sent.push({ jid, content }); } });
      const image = { key: { id: "photo" }, message: { imageMessage: { url: "https://example.invalid/image", mediaKey } } };
      const command = findCommand("picheader")!;
      for (const quoted of [false, true]) {
        const input = { ...message, message: quoted ? { key: {}, message: { conversation: ".picheader" } } : image, quoted: quoted ? image : null };
        await command.run({ message: input, args: "", role: "owner" });
        assert.ok(sent.some(item => item.content.text?.includes("berhasil diganti")));
        sent.length = 0;
      }
      await menuCommand.run({ message, args: "", role: "member" });
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0]?.content.image, photo);
      assert.match(sent[0]?.content.caption ?? "", /picheader/);
    } finally {
      closeDatabase();
    }
  });
  it("keeps the bot photo on start and replaces the menu with a greeting", async () => {
    const sent: Sent[] = [];
    const sock = {
      user: { id: "bot@s.whatsapp.net" },
      profilePictureUrl: async (id: string) => {
        assert.equal(id, "bot@s.whatsapp.net");
        return "https://example.test/pp.jpg";
      },
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    };
    globalThis.fetch = (async () => new Response(Buffer.from([1, 2, 3]))) as typeof fetch;
    await startCommand.run({ message: makeMessage(sock), args: "", role: "member" });
    assert.equal(sent.length, 1);
    assert.ok(Buffer.isBuffer(sent[0]?.content.image));
    assert.match(sent[0]?.content.caption ?? "", /Selamat .*Tester\.[\s\S]*Jumlah command tersedia: \d+[\s\S]*Level kamu: 1[\s\S]*Ketik help/);
    assert.doesNotMatch(sent[0]?.content.caption ?? "", /Daftar perintah/);
  });
  it("sends the bot's profile picture with the menu as its caption", async () => {
    const sent: Sent[] = [];
    const sock = {
      user: { id: "6285297384286:15@s.whatsapp.net" },
      profilePictureUrl: async () => "https://example.test/pp.jpg",
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    };
    globalThis.fetch = (async () =>
      new Response(Buffer.from([1, 2, 3]), { status: 200 })) as unknown as typeof fetch;

    await menuCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.ok(Buffer.isBuffer(sent[0]?.content.image), "expected an image message");
    assert.ok(sent[0]?.content.caption?.includes("Yuuri Bot V1.2.0"));
    const menu = sent[0]?.content.caption ?? "";
    assert.ok(menu.includes("POWERSHELL:"));
    assert.ok(menu.includes("$purge"));
    assert.ok(menu.includes(".tukar [jumlah Point 1-50]"));
    assert.ok(menu.includes(".bank [deposit|tarik jumlah]"));
    assert.ok(menu.includes(".quota — Lihat kuota dan paket isi ulang minimum, basic, max"));
    assert.ok(menu.includes(".wordle - Tebak kata 5 huruf"));
    assert.doesNotMatch(menu, /\.wordle .*COMING SOON/i);
    assert.ok(menu.includes(".tt — Unduh dari TikTok"));
    const financeStart = menu.indexOf("<💰 Keuangan virtual>");
    const financeEnd = menu.indexOf("<📥 Pengunduh>", financeStart);
    const financeMenu = menu.slice(financeStart, financeEnd);
    assert.match(financeMenu, /\.tf <target> <jumlah> .*Transfer saldo wallet/);
    assert.match(financeMenu, /\.pinjam <jumlah> .*Pinjaman virtual, bunga 10%/);
    assert.ok(financeMenu.includes(".lunas - Lunasi semua pinjaman aktif"));
    assert.match(financeMenu, /\$addmoney <target> <jumlah>/);
    assert.doesNotMatch(menu.slice(0, financeStart), /\.tf |\.pinjam |\.lunas/);

    const stickerStart = menu.indexOf("<🏷️ Stiker>");
    const stickerEnd = menu.indexOf("<🤖 AI & Persona>", stickerStart);
    const stickerMenu = menu.slice(stickerStart, stickerEnd);
    assert.match(stickerMenu, /\$stickeradd <nama> \| <deskripsi>/);
    assert.match(stickerMenu, /\$stickerremove <nama>/);

    const aiStart = menu.indexOf("<🤖 AI & Persona>");
    const aiEnd = menu.indexOf("<🎬 Multimedia>", aiStart);
    const aiMenu = menu.slice(aiStart, aiEnd);
    assert.match(aiMenu, /!ai on\|off/);
    assert.match(aiMenu, /\$aireset global\|private/);
    assert.match(aiMenu, /\$add-personality <nama>/);
    assert.match(aiMenu, /\$switch-personality <nama>/);
    assert.ok(menu.includes("$SHELL -E pause|resume|SetQuota <angka>|secret"));
    assert.ok(menu.includes("$addmoney <target> <jumlah>"));
    assert.ok(menu.includes("$bc <pesan>"));
    assert.ok(menu.includes("#git"));
    for (const title of [
      "📋 Umum", "🎮 Game", "🏷️ Stiker", "🤖 AI & Persona", "🛠️ Alat", "🎬 Multimedia",
      "🎲 Kasino virtual", "💰 Keuangan virtual", "📥 Pengunduh", "🖼️ Pencarian Gambar", "🛡️ Moderasi", "⚙️ Sistem",
    ]) {
      assert.ok(menu.includes(`<${title}>`), title);
    }
    assert.ok(menu.includes("================"));
    assert.ok(menu.split("\n").some((line) => line.startsWith("- .menu")));
  });

  it("lists every registered command somewhere in the menu", () => {
    const tokens = new Set(
      buildMenu()
        .split("\n")
        .filter((line) => line.startsWith("- "))
        .map((line) => /^- [^\w#]*([\w#-]+)/.exec(line)?.[1]?.toLowerCase())
        .filter((token): token is string => Boolean(token)),
    );
    for (const command of allCommands()) {
      assert.ok(tokens.has(command.name.toLowerCase()), `${command.name} is missing from the menu`);
    }
  });

  it("falls back to a text menu when no profile picture is available", async () => {
    const sent: Sent[] = [];
    const sock = {
      user: { id: "6285297384286:15@s.whatsapp.net" },
      profilePictureUrl: async () => undefined,
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    };

    await menuCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.length, 1);
    assert.ok(sent[0]?.content.text?.includes("Yuuri Bot V1.2.0"));
    assert.equal(sent[0]?.content.image, undefined);
  });

  it("sends CHANGELOG.txt to allowlisted WhatsApp groups when the owner opens the menu with the flag", async () => {
    process.env.ALLOWED_GROUPS = "12345@g.us, -100987654321";
    configureRuntime({ ...originalRuntime, changelog: true });
    const sent: Sent[] = [];
    const sock = {
      user: { id: "6285297384286:15@s.whatsapp.net" },
      profilePictureUrl: async () => undefined,
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    };

    await menuCommand.run({ message: makeMessage(sock), args: "", role: "owner" });

    const changelog = sent.find((item) => item.jid === "12345@g.us");
    assert.match(changelog?.content.text ?? "", /^changelog\r?\nubah:/i);
    assert.equal(sent.some((item) => item.jid === "-100987654321@g.us"), false);
    assert.ok(sent.some((item) => item.jid === "111@s.whatsapp.net"), "the owner still receives the menu");
  });

  it("does not broadcast the changelog when a non-owner opens the menu", async () => {
    process.env.ALLOWED_GROUPS = "12345@g.us";
    configureRuntime({ ...originalRuntime, changelog: true });
    const sent: Sent[] = [];
    const sock = {
      user: { id: "6285297384286:15@s.whatsapp.net" },
      profilePictureUrl: async () => undefined,
      sendMessage: async (jid: string, content: Sent["content"]) => {
        sent.push({ jid, content });
        return {};
      },
    };

    await menuCommand.run({ message: makeMessage(sock), args: "", role: "member" });

    assert.equal(sent.some((item) => item.jid === "12345@g.us"), false);
  });
});
