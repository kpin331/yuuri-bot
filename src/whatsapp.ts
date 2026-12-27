import type { WASocket } from "@whiskeysockets/baileys";
import { getAllowedGroups } from "./lib/config.js";
import { startJobScheduler } from "./lib/jobs.js";
import { startLoanReminderScheduler } from "./lib/loans.js";
import { registerPanelBridge } from "./lib/panel-bridge.js";
import { connectWhatsApp, type WhatsAppConnection } from "./platform/whatsapp/connection.js";
import { handleGroupParticipants } from "./platform/whatsapp/group-participants.js";
import { handleIncoming } from "./platform/whatsapp/router.js";

export function startWhatsApp(connect = connectWhatsApp): WhatsAppConnection {
  let socket: WASocket | undefined;
  const connection = connect({
    onIncoming: handleIncoming,
    onGroupParticipants: handleGroupParticipants,
    onOpen: (opened) => { socket = opened; },
  });
  const stopReminders = startLoanReminderScheduler({
    whatsapp: async (userId, text) => {
      if (!socket?.ws.isOpen) throw new Error("WhatsApp belum tersambung.");
      const jid = userId.startsWith("lid:") ? `${userId.slice(4)}@lid` : `${userId}@s.whatsapp.net`;
      await socket.sendMessage(jid, { text });
    },
  });
  const stopJobs = startJobScheduler(
    async (chatId, text) => {
      if (!socket?.ws.isOpen) throw new Error("WhatsApp belum tersambung.");
      await socket.sendMessage(chatId, { text });
    },
    5_000,
    () => socket?.ws.isOpen === true,
  );
  const stopPanel = registerPanelBridge({
    targets: () => getAllowedGroups().map(id => ({
      platform: "whatsapp", id, ready: !!socket?.ws.isOpen,
    })),
    send: async ({ id, text, media }) => {
      if (!socket?.ws.isOpen) throw new Error("WhatsApp belum tersambung.");
      if (!media) return socket.sendMessage(id, { text });
      if (media.mime.startsWith("image/")) return socket.sendMessage(id, { image: { url: media.path }, caption: text });
      return socket.sendMessage(id, { video: { url: media.path }, mimetype: media.mime, caption: text });
    },
  });

  return {
    close: async () => {
      stopReminders();
      stopJobs();
      stopPanel();
      await connection.close();
    },
  };
}
