import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { WASocket } from "@whiskeysockets/baileys";
import { closeDatabase, initDatabase } from "../src/lib/db.js";
import { borrowLoan, getDueLoanReminders } from "../src/lib/loans.js";
import { isBalanceFrozen } from "../src/lib/casino-storage.js";
import { startWhatsApp } from "../src/whatsapp.js";

describe("WhatsApp-only runtime", () => {
  beforeEach(() => initDatabase(":memory:"));
  afterEach(() => closeDatabase());

  for (const token of [undefined, "unused-legacy-token"]) {
    it(`starts with ${token ? "a legacy" : "no"} Telegram token and handles only WhatsApp loans`, async (t) => {
      const originalToken = process.env.BOT_TOKEN;
      t.after(() => {
        if (originalToken === undefined) delete process.env.BOT_TOKEN;
        else process.env.BOT_TOKEN = originalToken;
      });
      if (token) process.env.BOT_TOKEN = token;
      else delete process.env.BOT_TOKEN;

      const now = Date.now();
      for (const platform of ["telegram", "whatsapp"]) {
        assert.ok(borrowLoan(platform, platform + "-user", 100, now - 1_200_000, now).ok);
      }
      const recipients: string[] = [];
      let closed = false;
      const bot = startWhatsApp(({ onOpen }) => {
        onOpen?.({
          ws: { isOpen: true },
          sendMessage: async (jid: string) => { recipients.push(jid); },
        } as unknown as WASocket);
        return { close: async () => { closed = true; } };
      });
      try {
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(recipients, ["whatsapp-user@s.whatsapp.net"]);
        assert.deepEqual(getDueLoanReminders().map(loan => loan.platform).sort(), ["telegram"]);
        assert.equal(isBalanceFrozen("telegram-user"), false);
      } finally {
        await bot.close();
      }
      assert.ok(closed);
    });
  }
});
