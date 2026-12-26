import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { WASocket } from "@whiskeysockets/baileys";
import sharp from "sharp";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import {
  rememberContactNames,
  resolveParticipantName,
} from "../src/platform/whatsapp/contact-names.js";
import { handleGroupParticipants } from "../src/platform/whatsapp/group-participants.js";
import { handleIncoming } from "../src/platform/whatsapp/router.js";
import type { GroupParticipantsEvent, IncomingMessage } from "../src/platform/whatsapp/types.js";

interface SentMessage {
  jid: string;
  content: Record<string, unknown>;
}

interface SockOptions {
  photoUrl?: string;
  failImage?: boolean;
}

function makeSock(sent: SentMessage[], options: SockOptions = {}): WASocket {
  return {
    user: { id: "628000000000:5@s.whatsapp.net" },
    profilePictureUrl: async () => options.photoUrl,
    sendMessage: async (jid: string, content: Record<string, unknown>) => {
      if (content.image && options.failImage) throw new Error("upload failed");
      sent.push({ jid, content });
      return { key: { id: "sent" } };
    },
  } as unknown as WASocket;
}

function event(
  sock: WASocket,
  groupId: string,
  action: GroupParticipantsEvent["action"],
  participants: GroupParticipantsEvent["participants"],
): GroupParticipantsEvent {
  return { sock, groupId, action, participants };
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  closeDatabase();
  delete process.env.GROUP_ONLY;
  delete process.env.ALLOWED_GROUPS;
});

describe("whatsapp group participants handler", () => {
  it("sends a welcome card with the exact caption, mention, and profile photo", async () => {
    const photo = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#A63D24" },
    }).png().toBuffer();
    globalThis.fetch = (async () => new Response(photo, { status: 200 })) as typeof fetch;
    const sent: SentMessage[] = [];
    const sock = makeSock(sent, { photoUrl: "https://photo.test/avatar.png" });
    const groupId = "120363000000000001@g.us";

    await handleGroupParticipants(event(sock, groupId, "add", [
      { id: "999@lid", phoneNumber: "628111@s.whatsapp.net", notify: "Raka" },
    ]));

    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.jid, groupId);
    assert.ok(Buffer.isBuffer(sent[0]!.content.image));
    assert.equal(sent[0]!.content.caption, "selamat datang,@628111! semoga kamu betah disini ^^");
    assert.deepEqual(sent[0]!.content.mentions, ["628111@s.whatsapp.net"]);
  });

  it("sends a goodbye card for a removed member", async () => {
    const sent: SentMessage[] = [];
    const sock = makeSock(sent);
    const groupId = "120363000000000002@g.us";

    await handleGroupParticipants(event(sock, groupId, "remove", [
      { id: "628222@s.whatsapp.net", notify: "Sari" },
    ]));

    assert.equal(sent.length, 1);
    assert.ok(Buffer.isBuffer(sent[0]!.content.image));
    assert.equal(sent[0]!.content.caption, "bye-bye @628222, semoga harimu menyenangkan diluar sana :)");
    assert.deepEqual(sent[0]!.content.mentions, ["628222@s.whatsapp.net"]);
  });

  it("falls back to a text message when the card upload fails", async () => {
    const sent: SentMessage[] = [];
    const sock = makeSock(sent, { failImage: true });
    const groupId = "120363000000000003@g.us";

    await handleGroupParticipants(event(sock, groupId, "add", [
      { id: "628333@s.whatsapp.net", notify: "Bima" },
    ]));

    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.content.image, undefined);
    assert.equal(sent[0]!.content.text, "selamat datang,@628333! semoga kamu betah disini ^^");
    assert.deepEqual(sent[0]!.content.mentions, ["628333@s.whatsapp.net"]);
  });

  it("ignores a repeated event for the same member in the same group", async () => {
    const sent: SentMessage[] = [];
    const sock = makeSock(sent);
    const groupId = "120363000000000004@g.us";
    const participants = [{ id: "628444@s.whatsapp.net", notify: "Dewi" }];

    await handleGroupParticipants(event(sock, groupId, "add", participants));
    await handleGroupParticipants(event(sock, groupId, "add", participants));

    assert.equal(sent.length, 1);
  });

  it("skips the bot itself and groups blocked by GROUP_ONLY", async () => {
    const sent: SentMessage[] = [];
    const sock = makeSock(sent);

    await handleGroupParticipants(event(sock, "120363000000000005@g.us", "add", [
      { id: "628000000000@s.whatsapp.net", notify: "Yuuri Bot" },
    ]));
    assert.equal(sent.length, 0);

    process.env.GROUP_ONLY = "true";
    process.env.ALLOWED_GROUPS = "120363000000000099@g.us";
    await handleGroupParticipants(event(sock, "120363000000000005@g.us", "add", [
      { id: "628555@s.whatsapp.net", notify: "Eka" },
    ]));
    assert.equal(sent.length, 0);
  });

  it("resolves names stored from contact events for participants without a push name", () => {
    initDatabase(":memory:");
    rememberContactNames([
      { id: "999@lid", phoneNumber: "628111@s.whatsapp.net", notify: "Raka" },
    ]);

    assert.equal(resolveParticipantName({ id: "999@lid", phoneNumber: "628111@s.whatsapp.net" }), "Raka");
    assert.equal(resolveParticipantName({ id: "999@lid" }), "Raka");
    assert.equal(resolveParticipantName({ id: "628111@s.whatsapp.net" }), "Raka");
  });

  it("prefers the event name, then stored name, username, and the Member fallback", () => {
    initDatabase(":memory:");
    rememberContactNames([
      { id: "999@lid", phoneNumber: "628111@s.whatsapp.net", notify: "Raka" },
    ]);
    rememberContactNames([{ id: "999@lid", phoneNumber: "628111@s.whatsapp.net", username: "raka_user" }]);

    assert.equal(resolveParticipantName({ id: "999@lid", notify: "Raka Baru" }), "Raka Baru");
    assert.equal(resolveParticipantName({ id: "999@lid" }), "Raka");
    assert.equal(resolveParticipantName({ id: "777@lid", username: "sari" }), "sari");
    assert.equal(resolveParticipantName({ id: "888@lid" }), "Member");
  });

  it("stores push names from incoming messages for later participant events", async () => {
    initDatabase(":memory:");
    const message = {
      sock: { sendMessage: async () => ({}) },
      chatId: "628555@s.whatsapp.net",
      isGroup: false,
      senderJid: "555@lid",
      senderAlt: "628555@s.whatsapp.net",
      userId: "628555",
      phone: "628555",
      name: "Dewi",
      text: ".tidakada",
      message: {},
      quoted: null,
    } as unknown as IncomingMessage;

    await handleIncoming(message);

    assert.equal(resolveParticipantName({ id: "555@lid" }), "Dewi");
    assert.equal(resolveParticipantName({ id: "628555@s.whatsapp.net" }), "Dewi");
  });
});
