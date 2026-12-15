import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  postStatus,
  STATUS_JID,
  statusAudience,
  statusCaption,
} from "../src/platform/whatsapp/commands/swg.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

interface Content {
  text?: string;
  image?: Buffer;
  video?: Buffer;
  caption?: string;
  contextInfo?: { groupMentions?: Array<{ groupJid: string; groupSubject: string }> };
  react?: { text: string };
}

interface Sent {
  jid: string;
  content: Content;
  options?: { statusJidList?: string[] };
}

const GROUP = "120363000000000000@g.us";
const BOT_NUMBER = "628999999999";
const KEY = { remoteJid: GROUP, participant: "456@s.whatsapp.net", id: "command" };
const DOWNLOADED = Buffer.from("media");

function mediaContent(kind: "image" | "video" | null) {
  if (kind === "image") return { imageMessage: { caption: ".swg halo" } };
  if (kind === "video") return { videoMessage: { caption: ".swg halo" } };
  return {};
}

interface Options {
  media?: "image" | "video" | null;
  quoted?: "image" | "video" | null;
  participants?: Array<{ id: string; phoneNumber?: string | null }>;
  subject?: string;
  isGroup?: boolean;
  failStatus?: boolean;
}

function makeMessage(sent: Sent[], options: Options = {}): IncomingMessage {
  const {
    media = "image",
    quoted = null,
    participants = [
      { id: "111@lid", phoneNumber: "628111@s.whatsapp.net" },
      { id: "628222@s.whatsapp.net" },
      { id: "333@lid" },
      { id: `${BOT_NUMBER}@s.whatsapp.net` },
    ],
    subject = "Grup Uji",
    isGroup = true,
    failStatus = false,
  } = options;

  const sock = {
    user: { id: `${BOT_NUMBER}:15@s.whatsapp.net` },
    sendMessage: async (jid: string, content: Content, sendOptions?: { statusJidList?: string[] }) => {
      sent.push({ jid, content, options: sendOptions });
      if (failStatus && jid === STATUS_JID) throw new Error("upload gagal");
      return { key: { id: "sent" } };
    },
    groupMetadata: async () => ({ subject, participants }),
  };

  return {
    sock,
    chatId: GROUP,
    isGroup,
    senderJid: "456@s.whatsapp.net",
    senderAlt: null,
    userId: "456",
    phone: "456",
    name: "Tester",
    text: ".swg halo",
    message: { key: KEY, message: mediaContent(quoted ? null : media) },
    quoted: quoted ? { key: { ...KEY, id: "quoted" }, message: mediaContent(quoted) } : null,
  } as unknown as IncomingMessage;
}

const download = async () => DOWNLOADED;

function reactionTexts(sent: Sent[]): string[] {
  return sent.filter((item) => item.content.react).map((item) => item.content.react?.text ?? "");
}

describe("whatsapp status helpers", () => {
  it("puts the group mention token in the caption only when there is text", () => {
    assert.equal(statusCaption("halo", GROUP), `halo\n\n@${GROUP}`);
    assert.equal(statusCaption("", GROUP), "");
    assert.equal(statusCaption("   ", GROUP), "");
  });

  it("prefers phone-number jids, dedupes, and drops the bot", () => {
    const participants = [
      { id: "111@lid", phoneNumber: "628111@s.whatsapp.net" },
      { id: "628222@s.whatsapp.net" },
      { id: "333@lid" },
      { id: "628111@s.whatsapp.net" },
      { id: `${BOT_NUMBER}@s.whatsapp.net` },
    ];

    assert.deepEqual(statusAudience(participants, [`${BOT_NUMBER}:15@s.whatsapp.net`]), [
      "628111@s.whatsapp.net",
      "628222@s.whatsapp.net",
      "333@lid",
    ]);
  });
});

describe("whatsapp .swg", () => {
  it("posts an attached image to the group status with the group mention", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent), "halo", download);

    const status = sent.find((item) => item.jid === STATUS_JID);
    assert.ok(status, "expected a status send");
    assert.deepEqual(status.content.image, DOWNLOADED);
    assert.equal(status.content.caption, `halo\n\n@${GROUP}`);
    assert.deepEqual(status.content.contextInfo?.groupMentions, [
      { groupJid: GROUP, groupSubject: "Grup Uji" },
    ]);
    assert.deepEqual(status.options?.statusJidList, [
      "628111@s.whatsapp.net",
      "628222@s.whatsapp.net",
      "333@lid",
    ]);
    assert.ok(sent.some((item) => item.content.text === "Status sudah dikirim ke anggota grup."));
    assert.deepEqual(reactionTexts(sent), ["⌛", "✔️"]);
  });

  it("uses video from the replied message", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent, { media: null, quoted: "video" }), "", download);

    const status = sent.find((item) => item.jid === STATUS_JID);
    assert.ok(status, "expected a status send");
    assert.deepEqual(status.content.video, DOWNLOADED);
    assert.equal(status.content.image, undefined);
    assert.equal(status.content.caption, undefined);
  });

  it("asks for a photo or video when the message has no media", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent, { media: null }), "halo", download);

    assert.equal(sent.some((item) => item.jid === STATUS_JID), false);
    assert.match(sent[0]?.content.text ?? "", /\.swg/);
    assert.deepEqual(reactionTexts(sent), []);
  });

  it("refuses to post when no member can see the status", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent, { participants: [] }), "halo", download);

    assert.equal(sent.some((item) => item.jid === STATUS_JID), false);
    assert.ok(sent.some((item) => item.content.text === "Tidak ada anggota grup yang bisa melihat status ini."));
    assert.deepEqual(reactionTexts(sent), ["⌛", "❌"]);
  });

  it("reports a failed upload and marks the command failed", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent, { failStatus: true }), "halo", download);

    assert.ok(sent.some((item) => item.content.text === "Status tidak dapat dikirim: upload gagal"));
    assert.deepEqual(reactionTexts(sent), ["⌛", "❌"]);
  });

  it("stays inside groups", async () => {
    const sent: Sent[] = [];

    await postStatus(makeMessage(sent, { isGroup: false }), "halo", download);

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.content.text, "Fitur ini hanya untuk grup.");
  });
});
