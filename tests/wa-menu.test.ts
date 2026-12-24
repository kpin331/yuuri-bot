import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createCipheriv, createHmac } from "node:crypto";
import { getMediaKeys } from "@whiskeysockets/baileys";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { allCommands, findCommand } from "../src/platform/whatsapp/commands/index.js";
import { configureRuntime, runtimeOptions } from "../src/lib/runtime.js";
import { buildMenu, menuCommand } from "../src/platform/whatsapp/commands/menu.js";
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
const originalOwnerNumber = process.env.OWNER_NUMBER;
const originalOwnerNumbers = process.env.OWNER_NUMBERS;
const originalDonation = process.env.BOT_DONATION;

afterEach(() => {
  globalThis.fetch = originalFetch;
  configureRuntime(originalRuntime);
  if (originalAllowedGroups === undefined) delete process.env.ALLOWED_GROUPS;
  else process.env.ALLOWED_GROUPS = originalAllowedGroups;
  if (originalOwnerNumber === undefined) delete process.env.OWNER_NUMBER;
  else process.env.OWNER_NUMBER = originalOwnerNumber;
  if (originalOwnerNumbers === undefined) delete process.env.OWNER_NUMBERS;
  else process.env.OWNER_NUMBERS = originalOwnerNumbers;
  if (originalDonation === undefined) delete process.env.BOT_DONATION;
  else process.env.BOT_DONATION = originalDonation;
});

describe("whatsapp menu", () => {
  it("shows coming-soon finance entries and the new daftar, booru, and nsfw entries", () => {
    const normal = buildMenu("teman", "member");
    const owner = buildMenu("teman", "owner", true);

    assert.ok(normal.includes(".inv, alias .investasi - Pilih broker lalu investasi saldo virtual"));
    assert.ok(normal.includes(".trading — Trading virtual (COMING SOON)"));
    assert.ok(normal.includes(".info — Info dan statistik bot"));
    assert.ok(normal.includes(".daftar — Daftar nama, umur, dan gender"));
    assert.ok(
      normal.includes(".gelbooru <tag,comma,separated> <aman|moderate|explicit>"),
    );
    assert.ok(
      normal.includes(".danbooru <tag,comma,separated> <aman|moderate|explicit>"),
    );
    assert.ok(
      normal.includes(".pixiv — Ilustrasi Pixiv; NSFW mengikuti pengaturan global $nsfw"),
    );
    assert.equal(normal.includes("- $nsfw on|off|true|false"), false);
    assert.ok(owner.includes("- $nsfw on|off|true|false - Atur mode NSFW global (pemilik)"));

    assert.ok(findCommand("inv"), "inv command should be registered");
    assert.ok(findCommand("investasi"), "investasi alias should be registered");
    assert.equal(findCommand("trading"), undefined, "trading should remain undefined (COMING SOON)");
    assert.ok(findCommand("daftar"));
    assert.ok(findCommand("info"));
    assert.ok(findCommand("gelbooru"));
    assert.ok(findCommand("danbooru"));
    assert.equal(findCommand("nsfw")?.ownerOnly, true);
  });

  it("uses the owner's saved header before requesting a profile photo", async () => {
    initDatabase(":memory:");
    try {
      assert.equal(findCommand("picheader")?.ownerOnly, true);
      const photo = Buffer.from("custom header");
      const mediaKey = Buffer.alloc(32, 1);
      const { cipherKey, iv, macKey } = await getMediaKeys(mediaKey, "image");
      const cipher = createCipheriv("aes-256-cbc", cipherKey, iv);
      const body = Buffer.concat([cipher.update(photo), cipher.final()]);
      const mac = createHmac("sha256", macKey).update(iv).update(body).digest().subarray(0, 10);
      const encrypted = Buffer.concat([body, mac]);
      globalThis.fetch = async () => new Response(new Uint8Array(encrypted));
      const sent: Sent[] = [];
      const message = makeMessage({ sendMessage: async (jid: string, content: Sent["content"]) => { sent.push({ jid, content }); } });
      const image = { key: { id: "photo" }, message: { imageMessage: { url: "https://mmg.whatsapp.net/image", mediaKey } } };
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
      assert.match(sent[0]?.content.caption ?? "", /Daftar perintah/);
      // Owner-only commands must not leak into a regular member's menu.
      assert.doesNotMatch(sent[0]?.content.caption ?? "", /\$picheader/);
    } finally {
      closeDatabase();
    }
  });
  it("sends the bot's profile picture with the menu as its caption", async () => {
    delete process.env.OWNER_NUMBER;
    delete process.env.OWNER_NUMBERS;
    delete process.env.BOT_DONATION;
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
    const menuLines = menu.split("\n");
    assert.equal(menuLines[0], "*Yuuri Bot V1.2.0✨*");
    assert.equal(menuLines[1], "YuuriBot adalah bot open-source. Bisa dikunjungi di https://github.com/kpin331/yuuri-bot");
    assert.match(menuLines[2] ?? "", /^Selamat (pagi|siang|sore|malam), Tester!$/);
    assert.equal(menuLines[3], "_Daftar perintah yang tersedia_");
    assert.ok(menu.includes(".tukar [jumlah Point 1-50]"));
    assert.ok(menu.includes(".bank [deposit|tarik jumlah]"));
    assert.ok(menu.includes(".quota — Lihat kuota dan paket isi ulang minimum, basic, max"));
    assert.ok(menu.includes(".wordle - Tebak kata 5 huruf"));
    assert.doesNotMatch(menu, /\.wordle .*Alpha/i);
    assert.doesNotMatch(menu, /\.wordle .*COMING SOON/i);
    assert.ok(menu.includes(".ulartangga (Alpha) - Ular tangga lawan bot"));
    assert.doesNotMatch(menu, /\.ulartangga .*COMING SOON/i);
    assert.ok(menu.includes(".tt — Unduh dari TikTok"));
    const financeStart = menu.indexOf("<💰 Keuangan virtual>");
    const financeEnd = menu.indexOf("<📥 Pengunduh>", financeStart);
    const financeMenu = menu.slice(financeStart, financeEnd);
    assert.match(financeMenu, /\.tf <target> <jumlah> .*Transfer saldo wallet/);
    assert.match(financeMenu, /\.pinjam <jumlah> .*Pinjaman virtual, bunga 10%/);
    assert.ok(financeMenu.includes(".lunas - Lunasi semua pinjaman aktif"));
    assert.doesNotMatch(menu.slice(0, financeStart), /\.tf |\.pinjam |\.lunas/);

    const aiStart = menu.indexOf("<🤖 AI & Persona>");
    const aiEnd = menu.indexOf("<🎬 Multimedia>", aiStart);
    const aiMenu = menu.slice(aiStart, aiEnd);
    assert.match(aiMenu, /!ai on\|off/);
    // Owner-only commands must not appear for a regular member.
    assert.doesNotMatch(aiMenu, /\$aireset/);
    assert.doesNotMatch(aiMenu, /\$add-personality/);
    assert.doesNotMatch(aiMenu, /\$switch-personality/);
    assert.doesNotMatch(menu, /\$SHELL/);
    assert.doesNotMatch(menu, /\$addmoney/);
    assert.doesNotMatch(menu, /\$bc /);
    assert.doesNotMatch(menu, /#git/);
    assert.doesNotMatch(menu, /POWERSHELL:/);
    assert.doesNotMatch(menu, /\$purge/);
    assert.doesNotMatch(menu, /\$stickeradd/);
    assert.doesNotMatch(menu, /\$stickerremove/);
    assert.doesNotMatch(menu, /\$aireset/);
    const systemStart = menu.indexOf("<⚙️ Sistem>");
    assert.ok(systemStart >= 0);
    assert.match(menu.slice(systemStart), /!<perintah> on\|off/);
    assert.doesNotMatch(menu.slice(0, systemStart), /\.chance /);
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
    const normalMenu = buildMenu("teman", "member");
    const ownerMenu = buildMenu("teman", "owner", true);

    const tokensFrom = (menu: string): Set<string> =>
      new Set(
        menu
          .split("\n")
          .filter((line) => line.startsWith("- "))
          .map((line) => /^- [^\w#]*([\w#-]+)/.exec(line)?.[1]?.toLowerCase())
          .filter((token): token is string => Boolean(token)),
      );

    const normalTokens = tokensFrom(normalMenu);
    const ownerTokens = tokensFrom(ownerMenu);

    // Every command appears in at least one of the two menu variants.
    for (const command of allCommands()) {
      assert.ok(
        normalTokens.has(command.name.toLowerCase()) || ownerTokens.has(command.name.toLowerCase()),
        `${command.name} is missing from both menu variants`,
      );
    }

    // Owner-only commands must not leak into the regular member menu.
    for (const command of allCommands()) {
      if (command.ownerOnly) {
        assert.ok(!normalTokens.has(command.name.toLowerCase()), `${command.name} must not appear in member menu`);
        assert.ok(ownerTokens.has(command.name.toLowerCase()), `${command.name} must appear in owner menu`);
      }
    }

    // Owner menu must show the Owner section header and start each command with "- ".
    assert.ok(ownerMenu.includes("<👑 Owner>"));
    assert.ok(
      ownerMenu.split("\n").some((line) => line.startsWith("- $stickeradd")),
      "owner menu commands must start with '- '",
    );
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

  it("shows the DANA/GoPay line from the owner number", () => {
    process.env.OWNER_NUMBER = "6281234567890";
    process.env.OWNER_NUMBERS = "6289876543210";
    delete process.env.BOT_DONATION;

    const menu = buildMenu("teman", "member");

    assert.ok(menu.includes("Donasi: DANA/GoPay 081234567890 / 089876543210"));
    assert.ok(menu.indexOf("Donasi:") < menu.indexOf("YuuriBot adalah bot open-source"));
    assert.ok(menu.indexOf("*Yuuri Bot V1.2.0✨*") < menu.indexOf("Donasi:"));
  });

  it("prefers the BOT_DONATION text and hides the line when nothing is set", () => {
    process.env.OWNER_NUMBER = "6281234567890";
    process.env.BOT_DONATION = "Dukung bot lewat Saweria: https://saweria.co/example";

    assert.ok(buildMenu("teman", "member").includes(process.env.BOT_DONATION));

    delete process.env.OWNER_NUMBER;
    delete process.env.OWNER_NUMBERS;
    delete process.env.BOT_DONATION;
    assert.doesNotMatch(buildMenu("teman", "member"), /Donasi:|Dukung bot/);
  });
});
