import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, getDb, initDatabase } from "../src/lib/db.js";
import {
  formatUlartanggaMove,
  resolveUlartanggaMove,
  rollUlartanggaDie,
} from "../src/lib/ulartangga.js";
import {
  awardUlartanggaWin,
  getUlartanggaSession,
  getUlartanggaStats,
  playUlartanggaTurn,
  startUlartanggaSession,
  surrenderUlartanggaSession,
} from "../src/lib/ulartangga-storage.js";
import { findCommand } from "../src/platform/whatsapp/commands/index.js";
import { ulartanggaCommand } from "../src/platform/whatsapp/commands/ulartangga.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function makeMessage(text: string): { message: IncomingMessage; sent: string[] } {
  const sent: string[] = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        sent.push(content.text ?? "");
        return { key: { id: "ulartangga" } };
      },
    },
    chatId: "111@s.whatsapp.net",
    isGroup: false,
    senderJid: "222@s.whatsapp.net",
    senderAlt: null,
    userId: "222",
    phone: "222",
    name: "Tester",
    text,
    message: { key: { id: "incoming" } },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

function rolls(...values: number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index] ?? 1;
    index += 1;
    return (value - 1) / 6;
  };
}

function setPositions(
  playerPos: number,
  botPos: number,
  chatId = "chat",
  userId = "user",
): void {
  getDb()!.prepare(
    "UPDATE ulartangga_sessions SET player_pos = ?, bot_pos = ? WHERE platform = ? AND chat_id = ? AND user_id = ?",
  ).run(playerPos, botPos, "whatsapp", chatId, userId);
}

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
});

afterEach(() => {
  closeDatabase();
});

describe("ulartangga board", () => {
  it("rolls only one to six", () => {
    assert.equal(rollUlartanggaDie(() => 0), 1);
    assert.equal(rollUlartanggaDie(() => 0.9999), 6);
    assert.equal(rollUlartanggaDie(() => Number.NaN), 1);
    assert.equal(rollUlartanggaDie(() => 42), 6);
  });

  it("moves normally, climbs ladders, and slides down snakes", () => {
    assert.deepEqual(resolveUlartanggaMove(3, 4), {
      from: 3, roll: 4, landed: 7, position: 7, special: null, blocked: false,
    });
    assert.deepEqual(resolveUlartanggaMove(0, 4), {
      from: 0, roll: 4, landed: 4, position: 14, special: "ladder", blocked: false,
    });
    assert.deepEqual(resolveUlartanggaMove(10, 6), {
      from: 10, roll: 6, landed: 16, position: 6, special: "snake", blocked: false,
    });
  });

  it("requires an exact roll and keeps a piece that would pass 100", () => {
    assert.deepEqual(resolveUlartanggaMove(98, 3), {
      from: 98, roll: 3, landed: 101, position: 98, special: null, blocked: true,
    });
    assert.equal(resolveUlartanggaMove(96, 4).position, 100);
    assert.equal(resolveUlartanggaMove(79, 1).position, 100);
  });

  it("formats rolls, ladders, snakes, and blocked moves", () => {
    assert.equal(
      formatUlartanggaMove("kamu", resolveUlartanggaMove(0, 4)),
      "Dadu kamu 4: 0 ke 4, naik tangga ke 14.",
    );
    assert.equal(
      formatUlartanggaMove("bot", resolveUlartanggaMove(10, 6)),
      "Dadu bot 6: 10 ke 16, kena ular ke 6.",
    );
    assert.equal(
      formatUlartanggaMove("kamu", resolveUlartanggaMove(98, 3)),
      "Dadu kamu 3: 98 + 3 lewat 100, pion tetap di 98.",
    );
  });
});

describe("ulartangga sessions", () => {
  it("moves both pieces and keeps the session", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(3, 2));

    assert.equal(turn?.finished, false);
    assert.equal(turn?.won, false);
    assert.equal(turn?.bot?.position, 2);
    assert.deepEqual(turn?.session, { playerPos: 3, botPos: 2 });
    assert.equal(turn?.stats, null);
    assert.deepEqual(getUlartanggaSession("whatsapp", "chat", "user"), { playerPos: 3, botPos: 2 });
  });

  it("lets both pieces climb the same ladder", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(1, 1));

    assert.equal(turn?.player.special, "ladder");
    assert.equal(turn?.bot?.special, "ladder");
    assert.deepEqual(turn?.session, { playerPos: 38, botPos: 38 });
  });

  it("ends the game and records a win when the player reaches 100", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    setPositions(96, 10);

    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(4, 6));

    assert.equal(turn?.finished, true);
    assert.equal(turn?.won, true);
    assert.equal(turn?.bot, null);
    assert.deepEqual(turn?.session, { playerPos: 100, botPos: 10 });
    assert.deepEqual(turn?.stats, { games: 1, wins: 1 });
    assert.equal(getUlartanggaSession("whatsapp", "chat", "user"), null);
  });

  it("wins from a ladder that lands exactly on 100", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    setPositions(79, 10);

    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(1, 1));

    assert.equal(turn?.player.landed, 80);
    assert.equal(turn?.player.special, "ladder");
    assert.equal(turn?.won, true);
    assert.deepEqual(turn?.stats, { games: 1, wins: 1 });
  });

  it("ends the game and records a loss when the bot reaches 100", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    setPositions(10, 99);

    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(1, 1));

    assert.equal(turn?.bot?.position, 100);
    assert.equal(turn?.finished, true);
    assert.equal(turn?.won, false);
    assert.deepEqual(turn?.stats, { games: 1, wins: 0 });
    assert.equal(getUlartanggaSession("whatsapp", "chat", "user"), null);
  });

  it("keeps a player who would pass 100, then lets the bot move", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    setPositions(98, 30);

    const turn = playUlartanggaTurn("whatsapp", "chat", "user", rolls(3, 1));

    assert.equal(turn?.player.blocked, true);
    assert.deepEqual(turn?.session, { playerPos: 98, botPos: 31 });
    assert.equal(turn?.finished, false);
  });

  it("counts a surrender as a loss and clears the session", () => {
    startUlartanggaSession("whatsapp", "chat", "user");
    setPositions(40, 20);

    const result = surrenderUlartanggaSession("whatsapp", "chat", "user");

    assert.deepEqual(result?.session, { playerPos: 40, botPos: 20 });
    assert.deepEqual(result?.stats, { games: 1, wins: 0 });
    assert.equal(getUlartanggaSession("whatsapp", "chat", "user"), null);
    assert.equal(surrenderUlartanggaSession("whatsapp", "chat", "user"), null);
  });

  it("awards the win once per day", async () => {
    const first = await awardUlartanggaWin({
      platform: "whatsapp",
      chatId: "chat",
      userId: "user",
      displayName: "Tester",
      at: Date.UTC(2026, 0, 5, 3, 0, 0),
    });
    const second = await awardUlartanggaWin({
      platform: "whatsapp",
      chatId: "chat",
      userId: "user",
      displayName: "Tester",
      at: Date.UTC(2026, 0, 5, 4, 0, 0),
    });

    assert.equal(first, true);
    assert.equal(second, false);
  });
});

describe("whatsapp ulartangga command", () => {
  it("starts a round with the Alpha notice and registers the alias", async () => {
    const { message, sent } = makeMessage(".ulartangga");

    await ulartanggaCommand.run({ message, args: "", role: "member" });

    assert.match(sent[0] ?? "", /Ular Tangga \(Alpha\) dimulai/);
    assert.notEqual(getUlartanggaSession("whatsapp", message.chatId, message.userId), null);
    assert.equal(findCommand("ular")?.name, "ulartangga");
  });

  it("shows the active positions instead of starting a second round", async () => {
    startUlartanggaSession("whatsapp", "111@s.whatsapp.net", "222");
    setPositions(3, 2, "111@s.whatsapp.net", "222");
    const { message, sent } = makeMessage(".ulartangga");

    await ulartanggaCommand.run({ message, args: "", role: "member" });

    assert.match(sent[0] ?? "", /sedang berjalan/);
    assert.match(sent[0] ?? "", /Kamu 3\/100, bot 2\/100/);
  });

  it("rolls for the player and then for the bot", async () => {
    startUlartanggaSession("whatsapp", "111@s.whatsapp.net", "222");
    const { message, sent } = makeMessage(".ular lempar");
    const originalRandom = Math.random;
    Math.random = () => 0;

    try {
      await ulartanggaCommand.run({ message, args: "lempar", role: "member" });
    } finally {
      Math.random = originalRandom;
    }

    assert.match(sent[0] ?? "", /Dadu kamu 1: 0 ke 1, naik tangga ke 38\./);
    assert.match(sent[0] ?? "", /Dadu bot 1: 0 ke 1, naik tangga ke 38\./);
    assert.match(sent[0] ?? "", /Kamu 38\/100, bot 38\/100/);
    assert.deepEqual(getUlartanggaSession("whatsapp", message.chatId, message.userId), { playerPos: 38, botPos: 38 });
  });

  it("asks for a new round when no session exists", async () => {
    const { message, sent } = makeMessage(".ular lempar");

    await ulartanggaCommand.run({ message, args: "lempar", role: "member" });

    assert.match(sent[0] ?? "", /Belum ada permainan\. Mulai dengan \.ular\./);
  });

  it("ends an active round as a loss", async () => {
    startUlartanggaSession("whatsapp", "111@s.whatsapp.net", "222");
    setPositions(40, 20, "111@s.whatsapp.net", "222");
    const { message, sent } = makeMessage(".ular nyerah");

    await ulartanggaCommand.run({ message, args: "nyerah", role: "member" });

    assert.match(sent[0] ?? "", /Kamu menyerah\./);
    assert.match(sent[0] ?? "", /Kamu 40\/100, bot 20\/100/);
    assert.match(sent[0] ?? "", /Statistik: 1 permainan, 0 menang/);
    assert.equal(getUlartanggaSession("whatsapp", message.chatId, message.userId), null);
    assert.deepEqual(getUlartanggaStats("whatsapp", message.chatId, message.userId), { games: 1, wins: 0 });
  });

  it("shows the subcommand help", async () => {
    const { message, sent } = makeMessage(".ular bantuan");

    await ulartanggaCommand.run({ message, args: "bantuan", role: "member" });

    assert.match(sent[0] ?? "", /\.ular lempar/);
    assert.match(sent[0] ?? "", /\.ular nyerah/);
    assert.match(sent[0] ?? "", /20 XP sekali sehari/);
  });
});
