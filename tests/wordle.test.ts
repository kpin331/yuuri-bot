import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import {
  formatWordleBoard,
  normalizeWordleGuess,
  pickWordleWord,
  scoreWordleGuess,
  WORDLE_MAX_GUESSES,
} from "../src/lib/wordle.js";
import { loadWordleWords, parseWordleWords } from "../src/lib/wordle-words.js";
import {
  awardWordleWin,
  getWordleSession,
  getWordleStats,
  recordWordleGuess,
  startWordleSession,
  surrenderWordleSession,
} from "../src/lib/wordle-storage.js";
import { maybeHandleWordleReply, wordleCommand, wordleSurrenderCommand } from "../src/platform/whatsapp/commands/wordle.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function makeMessage(text: string): { message: IncomingMessage; sent: string[] } {
  const sent: string[] = [];
  const message = {
    sock: {
      sendMessage: async (_jid: string, content: { text?: string }) => {
        sent.push(content.text ?? "");
        return { key: { id: "wordle" } };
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

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
});

afterEach(() => {
  closeDatabase();
});

describe("wordle answers", () => {
  it("parses only five-letter lines and removes duplicates", () => {
    assert.deepEqual(
      parseWordleWords("\uFEFF rumah \nMAKAN\nbuku\nkucing\nrumah\r\n\n"),
      ["rumah", "makan"],
    );
  });

  it("loads answers from a file and returns nothing when it is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wordle-words-"));
    try {
      const path = join(dir, "answers.txt");
      await writeFile(path, "rumah\nMAKAN\nbuku\nkucing\nsurgi\n");
      assert.deepEqual(loadWordleWords(path), ["rumah", "makan", "surgi"]);
      assert.deepEqual(loadWordleWords(join(dir, "missing.txt")), []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads the bundled answer file", () => {
    const words = loadWordleWords();

    assert.ok(words.length > 0);
    assert.ok(words.every((word) => /^[a-z]{5}$/.test(word)));
  });

  it("picks from a provided list by index", () => {
    assert.equal(pickWordleWord(() => 0, ["abcde", "fghij"]), "abcde");
    assert.equal(pickWordleWord(() => 0.5, ["abcde", "fghij"]), "fghij");
    assert.equal(pickWordleWord(() => 0.9999999, ["abcde", "fghij"]), "fghij");
  });
});

describe("wordle scoring", () => {
  it("marks exact and misplaced letters, including duplicates", () => {
    assert.deepEqual(scoreWordleGuess("rumah", "murah"), ["present", "correct", "present", "correct", "correct"]);
    assert.deepEqual(scoreWordleGuess("makan", "aaaal"), ["absent", "correct", "absent", "correct", "absent"]);
    assert.deepEqual(scoreWordleGuess("rumah", "rumah"), ["correct", "correct", "correct", "correct", "correct"]);
  });

  it("renders the board with upper-case guesses and square marks", () => {
    assert.equal(formatWordleBoard("rumah", ["murah"]), "MURAH 🟨🟩🟨🟩🟩");
    assert.equal(formatWordleBoard("rumah", ["mobil", "rumah"]), "MOBIL 🟨⬛⬛⬛⬛\nRUMAH 🟩🟩🟩🟩🟩");
  });

  it("accepts any five letters and keeps answers as five-letter words", () => {
    assert.equal(normalizeWordleGuess("  RuMaH "), "rumah");
    assert.equal(normalizeWordleGuess("buku"), null);
    assert.equal(normalizeWordleGuess("kucing"), null);
    assert.match(pickWordleWord(), /^[a-z]{5}$/);
  });
});

describe("wordle sessions", () => {
  it("starts, records guesses, and finishes a winning round", () => {
    startWordleSession("whatsapp", "chat", "user", "rumah");
    assert.deepEqual(getWordleSession("whatsapp", "chat", "user"), { solution: "rumah", guesses: [] });

    const first = recordWordleGuess("whatsapp", "chat", "user", "murah");
    assert.equal(first?.finished, false);
    assert.equal(first?.session.guesses.length, 1);

    const second = recordWordleGuess("whatsapp", "chat", "user", "rumah");
    assert.equal(second?.finished, true);
    assert.equal(second?.won, true);
    assert.deepEqual(second?.stats, { games: 1, wins: 1 });
    assert.equal(getWordleSession("whatsapp", "chat", "user"), null);
  });

  it("ends a losing round after the maximum number of guesses", () => {
    startWordleSession("whatsapp", "chat", "user", "rumah");
    let result = null;
    for (let index = 0; index < WORDLE_MAX_GUESSES; index += 1) {
      result = recordWordleGuess("whatsapp", "chat", "user", "mobil");
      if (index < WORDLE_MAX_GUESSES - 1) assert.equal(result?.finished, false);
    }
    assert.equal(result?.finished, true);
    assert.equal(result?.won, false);
    assert.deepEqual(getWordleStats("whatsapp", "chat", "user"), { games: 1, wins: 0 });
  });

  it("counts a surrender as a loss and clears the round", () => {
    startWordleSession("whatsapp", "chat", "user", "rumah");
    recordWordleGuess("whatsapp", "chat", "user", "mobil");

    const result = surrenderWordleSession("whatsapp", "chat", "user");

    assert.equal(result?.session.solution, "rumah");
    assert.deepEqual(result?.session.guesses, ["mobil"]);
    assert.deepEqual(result?.stats, { games: 1, wins: 0 });
    assert.equal(getWordleSession("whatsapp", "chat", "user"), null);
    assert.equal(surrenderWordleSession("whatsapp", "chat", "user"), null);
  });

  it("awards the win once per day", async () => {
    const first = await awardWordleWin({
      platform: "whatsapp",
      chatId: "chat",
      userId: "user",
      displayName: "Tester",
      at: Date.UTC(2026, 0, 5, 3, 0, 0),
    });
    const second = await awardWordleWin({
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

describe("whatsapp wordle command", () => {
  it("accepts a common word that is missing from the answer list", async () => {
    startWordleSession("whatsapp", "111@s.whatsapp.net", "222", "besar");
    const { message, sent } = makeMessage("rumah");

    assert.equal(await maybeHandleWordleReply(message), true);
    assert.match(sent[0] ?? "", /Tebakan 1\/6/);
    assert.doesNotMatch(sent[0] ?? "", /kamus/i);
  });

  it("starts a round without the Alpha notice", async () => {
    const { message, sent } = makeMessage(".wordle");

    await wordleCommand.run({ message, args: "", role: "member" });

    assert.match(sent[0] ?? "", /Wordle dimulai\./);
    assert.match(sent[0] ?? "", /Ketik \.nyerah untuk lihat jawaban\./);
    assert.match(sent[0] ?? "", /Kirim satu kata sebagai pesan biasa\./);
    assert.doesNotMatch(sent[0] ?? "", /Alpha/);
    assert.notEqual(getWordleSession("whatsapp", message.chatId, message.userId), null);
  });

  it("ends an active round with the answer and a loss", async () => {
    startWordleSession("whatsapp", "111@s.whatsapp.net", "222", "rumah");
    recordWordleGuess("whatsapp", "111@s.whatsapp.net", "222", "mobil");
    const { message, sent } = makeMessage(".nyerah");

    await wordleSurrenderCommand.run({ message, args: "", role: "member" });

    assert.match(sent[0] ?? "", /Kamu menyerah\. Kata: RUMAH\./);
    assert.match(sent[0] ?? "", /Statistik: 1 permainan, 0 menang/);
    assert.equal(getWordleSession("whatsapp", message.chatId, message.userId), null);
  });

  it("explains when there is no round to surrender", async () => {
    const { message, sent } = makeMessage(".nyerah");

    await wordleSurrenderCommand.run({ message, args: "", role: "member" });

    assert.match(sent[0] ?? "", /Tidak ada ronde Wordle/);
  });
});
