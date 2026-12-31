import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import { getPairingNumber, getWaAuthDir } from "../../lib/config.js";
import { logCommandError } from "../../lib/command-error.js";
import { lookupHost, runtimeOptions, trackRuntimeTelemetry, writeLog } from "../../lib/runtime.js";
import { installSoundStickerDecoder, rememberIncomingSoundSticker } from "./sound-sticker.js";
import { rememberContactNames } from "./contact-names.js";
import { extractIncoming } from "./message.js";
import { logger, installSessionLogRedaction } from "./logger.js";
import type { IncomingMessage, GroupParticipantsEvent } from "./types.js";
import { createMessageDeduper, formatUpsertCounts, shouldHandleUpsert } from "./upsert.js";

export interface ConnectionOptions {
  onIncoming: (message: IncomingMessage) => Promise<void>;
  onGroupParticipants?: (event: GroupParticipantsEvent) => Promise<void>;
  /** Called every time the socket reaches the "open" state (login complete). */
  onOpen?: (socket: WASocket) => void;
}

export interface WhatsAppConnection {
  close: () => Promise<void>;
}

const RECONNECT_DELAY_MS = 5000;

// Maps a disconnect status code to its DisconnectReason name for logging.
function reasonName(statusCode: number | undefined): string {
  if (statusCode === undefined) return "unknown";
  for (const [name, value] of Object.entries(DisconnectReason)) {
    if (value === statusCode) return name;
  }
  return "unknown";
}

// Opens the WhatsApp socket and keeps it alive. On a dropped connection it
// reconnects automatically; on an explicit logout it stops and asks the user to
// clear the session folder. Login can be either a QR code in the terminal or a
// pairing code (when PAIRING_NUMBER is set).
export function connectWhatsApp(options: ConnectionOptions): WhatsAppConnection {
  installSessionLogRedaction();
  installSoundStickerDecoder();

  let socket: WASocket | null = null;
  let stopped = false;
  let opening = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  const rememberMessage = createMessageDeduper();

  const clearReconnectTimer = (): void => {
    if (!reconnectTimer) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  };

  const scheduleReconnect = (): void => {
    if (stopped || reconnectTimer) return;
    console.log("Mencoba menyambungkan kembali WhatsApp dalam 5 detik…");
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      open();
    }, RECONNECT_DELAY_MS);
  };

  const handleMessages = async (messages: IncomingMessage[]): Promise<void> => {
    for (const message of messages) {
      try {
        await options.onIncoming(message);
      } catch (error) {
        logCommandError("whatsapp pesan", error);
      }
    }
  };

  const open = (): void => {
    if (stopped) return;
    if (opening) {
      scheduleReconnect();
      return;
    }
    opening = true;
    if (runtimeOptions().log) {
      trackRuntimeTelemetry(lookupHost("web.whatsapp.com").then((dns) => {
        writeLog("WEBSOCKET_DNS", `platform=whatsapp host=web.whatsapp.com ips=${dns.ips.join(",") || "unavailable"} error=${dns.error ?? "none"} traffic_bytes=not_exposed_by_websocket_client`);
      }));
    }
    void (async () => {
      const { state, saveCreds } = await useMultiFileAuthState(getWaAuthDir());
      const { version } = await fetchLatestBaileysVersion();
      if (stopped) return;
      const pairingNumber = getPairingNumber();

      const sock = makeWASocket({
        version,
        logger,
        auth: state,
        browser: Browsers.ubuntu("Chrome"),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });
      socket = sock;

      sock.ev.on("creds.update", saveCreds);

      const handleContacts = (contacts: Parameters<typeof rememberContactNames>[0]): void => {
        if (socket !== sock) return;
        try {
          rememberContactNames(contacts);
        } catch (error) {
          logCommandError("whatsapp simpan nama kontak", error);
        }
      };
      sock.ev.on("contacts.upsert", handleContacts);
      sock.ev.on("contacts.update", handleContacts);

      sock.ev.on("messages.upsert", ({ messages, type }) => {
        if (socket !== sock) return;
        const incoming: IncomingMessage[] = [];
        let skippedOld = 0;
        let skippedDuplicate = 0;
        let skippedIgnored = 0;
        for (const raw of messages) {
          try {
            rememberIncomingSoundSticker(raw);
          } catch (error) {
            logCommandError("whatsapp simpan audio stiker", error);
          }
          if (!shouldHandleUpsert(raw, type)) {
            skippedOld += 1;
            continue;
          }
          if (!rememberMessage(raw)) {
            skippedDuplicate += 1;
            continue;
          }
          try {
            const message = extractIncoming(sock, raw);
            if (message) incoming.push(message);
            else skippedIgnored += 1;
          } catch (error) {
            skippedIgnored += 1;
            logCommandError("whatsapp baca pesan", error);
          }
        }
        writeLog(
          "WA_UPSERT",
          formatUpsertCounts(type, {
            received: messages.length,
            accepted: incoming.length,
            skippedOld,
            skippedDuplicate,
            skippedIgnored,
          }),
        );
        if (incoming.length > 0) void handleMessages(incoming);
      });

      sock.ev.on("group-participants.update", (update) => {
        if (socket !== sock) return;
        if (update.action !== "add" && update.action !== "remove") return;
        if (!update.id || update.participants.length === 0) return;
        const handler = options.onGroupParticipants;
        if (!handler) return;
        void handler({
          sock,
          groupId: update.id,
          action: update.action,
          participants: update.participants,
        }).catch((error) => logCommandError("whatsapp anggota grup", error));
      });

      sock.ev.on("connection.update", (update) => {
        if (socket !== sock) return;
        if (update.qr && !pairingNumber) {
          console.log("Pindai kode QR ini melalui WhatsApp (Perangkat tertaut):");
          qrcode.generate(update.qr, { small: true }, (output) => {
            process.stdout.write(`${output}\n`);
          });
          writeLog("AUTH", "WhatsApp pairing QR displayed; payload omitted from log");
        }
        if (update.receivedPendingNotifications === true) {
          console.log("Sinkronisasi pesan offline selesai.");
        }
        if (update.connection === "open") {
          clearReconnectTimer();
          console.log("WhatsApp terhubung. Menunggu sinkronisasi pesan offline…");
          options.onOpen?.(sock);
        }
        if (update.connection === "close") {
          const statusCode = (update.lastDisconnect?.error as { output?: { statusCode?: number } })
            ?.output?.statusCode;
          const reason = reasonName(statusCode);
          console.log(`Koneksi WhatsApp terputus (status ${statusCode ?? "tidak diketahui"}: ${reason}).`);
          socket = null;
          if (statusCode === DisconnectReason.loggedOut) {
            console.error(
              "WhatsApp telah keluar. Hapus folder sesi (WA_AUTH_DIR) lalu mulai ulang untuk masuk kembali.",
            );
            stopped = true;
            clearReconnectTimer();
            return;
          }
          scheduleReconnect();
        }
      });

      if (pairingNumber && !state.creds.registered) {
        setTimeout(() => {
          if (stopped || socket !== sock) return;
          sock
            .requestPairingCode(pairingNumber)
            .then((code) => {
              console.log(`Kode penautan WhatsApp untuk ${pairingNumber}: ${code}`);
            })
            .catch((error) => {
              logCommandError("whatsapp kode penautan", error);
            });
        }, 3000);
      }
    })()
      .catch((error) => {
        logCommandError("whatsapp koneksi", error);
        if (!stopped) scheduleReconnect();
      })
      .finally(() => {
        opening = false;
      });
  };

  open();

  return {
    close: async (): Promise<void> => {
      stopped = true;
      clearReconnectTimer();
      const current = socket;
      socket = null;
      if (current) await current.end(undefined);
    },
  };
}
