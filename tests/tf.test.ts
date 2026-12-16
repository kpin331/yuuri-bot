import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { changeBalance, getWallet } from "../src/lib/casino-storage.js";
import {
  closeDatabase,
  getDb,
  initDatabase,
  recordWaAlias,
  recordWaIncoming,
  upsertWaRegistration,
} from "../src/lib/db.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

const tf = findCommand("tf")!;
const SENDER = "628100";
const NEW_WALLET_BALANCE = 100_000;

interface Sent {
  text?: string;
}

function makeMessage(input: {
  args: string;
  quotedParticipant?: string;
  innerMessage?: Record<string, unknown>;
  isGroup?: boolean;
  chatId?: string;
}) {
  const sent: Sent[] = [];
  const sock = {
    sendMessage: async (_jid: string, content: Sent) => {
      sent.push(content);
      return { key: { id: `sent-${sent.length}` } };
    },
  };
  const isGroup = input.isGroup ?? true;
  const chatId = input.chatId ?? (isGroup ? "group@g.us" : `${SENDER}@s.whatsapp.net`);
  const quoted = input.quotedParticipant
    ? {
        key: {
          remoteJid: chatId,
          participant: input.quotedParticipant,
          id: "quoted-1",
        },
        message: {},
      }
    : null;
  const message = {
    sock,
    chatId,
    isGroup,
    senderJid: `${SENDER}@s.whatsapp.net`,
    senderAlt: null,
    userId: SENDER,
    phone: SENDER,
    name: "Pengirim",
    text: `.tf ${input.args}`,
    message: {
      key: { id: "incoming-1" },
      ...(input.innerMessage ? { message: input.innerMessage } : {}),
    },
    quoted,
  } as unknown as IncomingMessage;
  return { message, sent };
}

async function runTf(input: Parameters<typeof makeMessage>[0]): Promise<string> {
  const { message, sent } = makeMessage(input);
  await tf.run({ message, args: input.args, role: "member" });
  return sent.map((item) => item.text ?? "").join("\n");
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
  changeBalance(SENDER, 1_000_000);
  getDb()?.prepare("UPDATE casino_wallets SET balance = ? WHERE user_id = ?").run(1_000_000, SENDER);
});

afterEach(() => {
  closeDatabase();
});

describe("WhatsApp .tf target resolution", () => {
  it("transfers to the participant of a replied message", async () => {
    recordWaIncoming({ userId: "628222", displayName: "Target" });
    const reply = await runTf({ args: "50000", quotedParticipant: "628222@s.whatsapp.net" });
    assert.match(reply, /Transfer .*berhasil/);
    assert.equal(getWallet("628222")?.balance, NEW_WALLET_BALANCE + 50_000);
    assert.equal(getWallet(SENDER)?.balance, 950_000);
  });

  it("resolves mentions from any content type, including images", async () => {
    recordWaIncoming({ userId: SENDER, displayName: "Pengirim" });
    const reply = await runTf({
      args: "@628333 25000",
      innerMessage: {
        imageMessage: {
          caption: ".tf @628333 25000",
          contextInfo: { mentionedJid: ["628333@s.whatsapp.net"] },
        },
      },
    });
    assert.match(reply, /Transfer .*berhasil/);
    assert.equal(getWallet("628333")?.balance, NEW_WALLET_BALANCE + 25_000);
  });

  it("resolves mentioned LID aliases and allows valid wallets not in wa_users", async () => {
    recordWaAlias("lid:999", "628444");
    const reply = await runTf({
      args: "@999 15000",
      innerMessage: {
        extendedTextMessage: {
          text: ".tf @999 15000",
          contextInfo: { mentionedJid: ["999@lid"] },
        },
      },
    });
    assert.match(reply, /Transfer .*berhasil/);
    assert.equal(getWallet("628444")?.balance, NEW_WALLET_BALANCE + 15_000);
  });

  it("matches typed names after trimming and collapsing whitespace", async () => {
    recordWaIncoming({ userId: "628555", displayName: "  Budi   Santoso " });
    const reply = await runTf({ args: "budi santoso 12000" });
    assert.match(reply, /Transfer .*berhasil/);
    assert.equal(getWallet("628555")?.balance, NEW_WALLET_BALANCE + 12_000);
  });

  it("matches names from saved registrations", async () => {
    upsertWaRegistration({ userId: "628666", displayName: "Siti Aminah", age: 20, gender: "Wanita" });
    const reply = await runTf({ args: "SITI AMINAH 15000" });
    assert.match(reply, /Transfer .*berhasil/);
    assert.equal(getWallet("628666")?.balance, NEW_WALLET_BALANCE + 15_000);
  });

  it("allows typed numeric IDs only for known users", async () => {
    recordWaIncoming({ userId: "628777", displayName: "Kenal" });
    const known = await runTf({ args: "628777 10000" });
    assert.match(known, /Transfer .*berhasil/);
    assert.equal(getWallet("628777")?.balance, NEW_WALLET_BALANCE + 10_000);

    const unknown = await runTf({ args: "628888 10000" });
    assert.match(unknown, /Cara pakai: balas pesan target/);
    assert.equal(getWallet(SENDER)?.balance, 990_000);
  });

  it("lists ambiguous name matches instead of returning usage", async () => {
    recordWaIncoming({ userId: "628901", displayName: "Kembar" });
    recordWaIncoming({ userId: "628902", displayName: "kembar" });
    const reply = await runTf({ args: "Kembar 10000" });
    assert.match(reply, /cocok dengan lebih dari satu pengguna/);
    assert.match(reply, /628901/);
    assert.match(reply, /628902/);
    assert.doesNotMatch(reply, /Cara pakai/);
    assert.equal(getWallet(SENDER)?.balance, 1_000_000);
  });
});
