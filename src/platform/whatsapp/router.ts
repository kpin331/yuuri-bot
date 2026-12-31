import { checkRateLimit, consumeQuota, getQuota, resolveRole, type Role } from "../../core/access.js";
import { recordPanelCommand } from "../../lib/panel-bridge.js";
import { formatWait } from "../../core/time.js";
import {
  getAdminPrefix,
  getCommandPrefix,
  getOwnerPrefix,
  isEveryoneAllowed,
  isGroupAllowed,
  isRegisterOnly,
} from "../../lib/config.js";
import {
  getDb,
  isCommandEnabled,
  isDatabaseReady,
  isWaBanned,
  isWaRegistered,
  recordWaAliases,
  recordWaGroup,
  recordWaIncoming,
  resolveWaUserId,
} from "../../lib/db.js";
import { addXp } from "../../lib/xp-storage.js";
import { isBalanceFrozen } from "../../lib/casino-storage.js";
import { ACHIEVEMENTS, hasAchievement } from "../../lib/achievements.js";
import { notifyAchievementKey } from "./achievements.js";
import {
  getActiveJob,
  isWorkAllowedCommand,
  jobCompletionText,
  settleDueJob,
  workingLockMessage,
} from "../../lib/jobs.js";
import { rollXp } from "../../lib/xp.js";
import { getWordleSession } from "../../lib/wordle-storage.js";
import { findCommand } from "./commands/index.js";
import { bratStore, maybeHandleBratReply } from "./commands/brat.js";
import { maybeHandleDaftarReply } from "./commands/daftar.js";
import { maybeHandleInvestReply } from "./commands/invest.js";
import { menuCommand } from "./commands/menu.js";
import { maybeHandlePlayReply, playStore } from "./commands/play.js";
import { maybeHandleStickerAlbumImage } from "./commands/sticker.js";
import { maybeHandleWordleReply } from "./commands/wordle.js";
import { runWhatsAppAiReply } from "./ai-reply.js";
import { findCatalogSticker, whatsappStickerId } from "../../lib/sticker-catalog.js";
import { runOwnerToggle, runToggle } from "./commands/toggle.js";
import { runAiProviderCommand } from "./commands/ai-provider.js";
import { normalizeMessageContent } from "@whiskeysockets/baileys";
import { logCommandError } from "../../lib/command-error.js";
import { runtimeOptions, writeLog } from "../../lib/runtime.js";
import { isMediaSendTimeout, replyTo, sendText, wasSentByBot } from "./reply.js";
import type { IncomingMessage } from "./types.js";
import { readFile } from "node:fs/promises";
import { handleShellMessage, isBotPaused, isShellResumeCommand } from "../shell.js";
import { downloadMedia, extractMentionedJids } from "./message.js";
import { identityKeys, rememberIncomingName } from "./contact-names.js";

const MAX_AI_IMAGE_BYTES = 8 * 1024 * 1024;
const SULTAN_BALANCE = 100_000_000;

function walletBalance(userId: string): number {
  const row = getDb()?.prepare("SELECT balance FROM casino_wallets WHERE user_id = ?").get(userId) as
    | { balance?: unknown }
    | undefined;
  return Number(row?.balance ?? 0);
}
const REGISTER_REQUIRED_MESSAGE = "🚫kamu belum daftar. silahkan pakai .daftar untuk melanjutkan";

interface ParsedCommand {
  prefix: string;
  name: string;
  args: string;
}

// Splits ".<name> <args>" (or "$"/"!") into its parts. Returns null when the
// text is not a command, so ordinary chat is never answered.
function parseCommand(text: string): ParsedCommand | null {
  const trimmed = text.trim();
  if (/^help$/i.test(trimmed)) return { prefix: getCommandPrefix(), name: "help", args: "" };
  const first = trimmed.charAt(0);
  const prefixes = [getCommandPrefix(), getOwnerPrefix(), getAdminPrefix()];
  if (!prefixes.includes(first)) return null;

  const rest = trimmed.slice(1).trim();
  const match = /^([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(rest);
  if (!match) return null;

  return { prefix: first, name: (match[1] ?? "").toLowerCase(), args: (match[2] ?? "").trim() };
}

function whatsappMentionsBot(message: IncomingMessage): boolean {
  const mentioned = extractMentionedJids(message.message).map(normalizeJid);
  const botIds = [message.sock.user?.id, message.sock.user?.lid]
    .filter((id): id is string => typeof id === "string")
    .map(normalizeJid);
  return mentioned.some((id) => botIds.includes(id));
}

function removeWhatsAppBotMention(text: string, message: IncomingMessage): string {
  const botId = message.sock.user?.id ?? message.sock.user?.lid;
  const number = botId?.split("@")[0]?.split(":")[0];
  const mention = number && /^\d+$/.test(number)
    ? new RegExp(`(^|\\s)@${number}(?=$|[\\s,.:!?])`, "g")
    : /(^|\s)@[\d.()+ -]+(?=$|[\s,.:!?])/g;
  return text.replace(mention, "$1").trim();
}

async function handleWhatsAppSticker(message: IncomingMessage): Promise<void> {
  const content = normalizeMessageContent(message.message.message);
  if (!content?.stickerMessage) return;
  let stickerId = whatsappStickerId(message.message);
  let stickerData: Uint8Array | undefined;
  if (!stickerId) {
    stickerData = await downloadMedia(message.message, message.sock);
    stickerId = whatsappStickerId(message.message, stickerData);
  }
  const entry = stickerId ? findCatalogSticker("whatsapp", stickerId) : null;
  if (!entry) return;

  await runWhatsAppAiReply(
    message,
    resolveRole(message.phone, false),
    `Pengguna mengirim stiker bernama “${entry.name}”. Deskripsi: ${entry.description}. Tanggapi makna atau reaksinya secara alami.`,
  );
}

async function handleWhatsAppImage(message: IncomingMessage, prompt: string): Promise<void> {
  const imageMessage = normalizeMessageContent(message.message.message)?.imageMessage;
  if (!imageMessage) return;
  try {
    const data = await downloadMedia(message.message, message.sock);
    if (data.byteLength > MAX_AI_IMAGE_BYTES) {
      await sendText(replyTo(message), "Gambarnya terlalu besar untuk Mommy lihat. Coba kirim gambar yang lebih kecil, ya?");
      return;
    }
    await runWhatsAppAiReply(
      message,
      resolveRole(message.phone, false),
      prompt || "Lihat gambar yang kukirim dan tanggapi secara alami.",
      { image: { mimeType: imageMessage.mimetype || "image/jpeg", data } },
    );
  } catch (error) {
    logCommandError("whatsapp gambar AI", error);
    await sendText(replyTo(message), "Mommy gagal membuka gambarnya. Coba kirim ulang, ya?");
  }
}

// Group admin status, cached briefly because we only need it to grant the admin
// role and fetching metadata on every message would be wasteful.
const groupAdminCache = new Map<string, { value: boolean; expires: number }>();
const GROUP_ADMIN_CACHE_MS = 5 * 60 * 1000;

async function isGroupAdmin(message: IncomingMessage): Promise<boolean> {
  if (!message.isGroup) return false;

  const key = `${message.chatId}:${message.senderJid}`;
  const now = Date.now();
  const cached = groupAdminCache.get(key);
  if (cached && cached.expires > now) return cached.value;

  let value = false;
  try {
    const metadata = await message.sock.groupMetadata(message.chatId);
    const wanted = new Set(
      [message.senderJid, message.senderAlt].filter((id): id is string => typeof id === "string"),
    );
    for (const participant of metadata.participants) {
      const ids = [participant.id, participant.phoneNumber, participant.lid].filter(
        (id): id is string => typeof id === "string",
      );
      if (ids.some((id) => wanted.has(id))) {
        value = participant.admin === "admin" || participant.admin === "superadmin";
        break;
      }
    }
  } catch (error) {
    logCommandError("whatsapp metadata grup", error);
  }

  groupAdminCache.set(key, { value, expires: now + GROUP_ADMIN_CACHE_MS });
  return value;
}

function recordIdentity(message: IncomingMessage): void {
  const aliases = identityKeys(message.userId, message.phone, message.senderJid, message.senderAlt);
  recordWaAliases(message.userId, aliases);
  rememberIncomingName(aliases, message.name);
}

function isRegisteredIdentity(userId: string): boolean {
  return isWaRegistered(userId) || isWaRegistered(resolveWaUserId(userId));
}

async function gateUnregisteredMember(message: IncomingMessage, role: Role): Promise<boolean> {
  if (!isRegisterOnly() || role !== "member") return false;
  if (isRegisteredIdentity(message.userId)) return false;
  await sendText(replyTo(message), REGISTER_REQUIRED_MESSAGE);
  return true;
}

async function gateCurrentMember(message: IncomingMessage, baseRole: Role): Promise<boolean> {
  if (baseRole !== "member") return false;
  if (!isRegisterOnly()) return false;
  if (isRegisteredIdentity(message.userId)) return false;
  const role = message.isGroup ? resolveRole(message.phone, await isGroupAdmin(message)) : baseRole;
  return gateUnregisteredMember(message, role);
}

export async function settleDueJobForMessage(message: IncomingMessage): Promise<void> {
  const settled = settleDueJob(message.userId);
  if (!settled) return;
  try {
    await sendText({ sock: message.sock, jid: settled.job.chatId }, jobCompletionText(settled));
  } catch (error) {
    logCommandError("whatsapp pengiriman hasil pekerjaan", error);
  }
}

// The main entry point: decides the sender's role, applies the shared anti-abuse
// rules (ban, rate limit, daily quota), then runs the matching command.
export async function handleIncoming(message: IncomingMessage): Promise<void> {
  const panelCommand = parseCommand(message.text);
  const panelName = panelCommand ? `${panelCommand.prefix}${panelCommand.name}` : /^\s*(#git|POWERSHELL\s*:)/i.exec(message.text)?.[1];
  if (panelName && message.message?.key?.id) recordPanelCommand({ platform: "whatsapp", messageId: message.message.key.id,
    chatId: message.chatId, userId: message.userId, name: message.name, phone: message.phone,
    groupId: message.isGroup ? message.chatId : null, groupName: null, command: panelName, text: message.text });
  const commandName = parseCommand(message.text)?.name ?? "none";
  const sender = message.phone ? `+${message.phone}` : message.userId;
  writeLog(
    "INTERACTION",
    `platform=whatsapp message_id=${message.message?.key?.id ?? "unknown"} sender=${sender} sender_ip=not_exposed_by_platform chat_id=${message.chatId}${message.isGroup ? ` group_id=${message.chatId}` : ""} chat_type=${message.isGroup ? "group" : "private"} command=${commandName}`,
  );
  recordIdentity(message);
  if (message.isGroup) recordWaGroup(message.chatId);
  const hasSticker = Boolean(normalizeMessageContent(message.message.message)?.stickerMessage);
  const hasImage = Boolean(normalizeMessageContent(message.message.message)?.imageMessage);

  // We use the number-based role for these cheap, offline gates (the group-admin
  // role needs a metadata lookup and cannot be banned anyway).
  const baseRole = resolveRole(message.phone, false);
  // Development runs are for the owner only, so other users cannot interfere with tests.
  if (runtimeOptions().dev && baseRole !== "owner") return;
  if (isBotPaused() && !(baseRole === "owner" && isShellResumeCommand(message.text))) return;

  if (baseRole === "member" && isWaBanned(message.userId)) {
    const messageKey = message.message.key;
    if (message.isGroup && messageKey.id) {
      await message.sock.sendMessage(message.chatId, {
        delete: { ...messageKey, participant: message.senderJid, fromMe: false },
      }).catch((error) => logCommandError("whatsapp hapus pesan banned", error));
    }
    return;
  }
  if (!message.text && !hasSticker && !hasImage) return;

  const shellHandled = message.text ? await handleShellMessage({
    platform: "whatsapp",
    userId: message.userId,
    chatId: message.chatId,
    isOwner: baseRole === "owner",
    isPrivate: !message.isGroup,
    text: message.text,
    reply: (text) => sendText(replyTo(message), text),
    sendSecretPhoto: async (path, index, total) => {
      await message.sock.sendMessage(message.chatId, {
        image: await readFile(path),
        caption: `Foto ${index}/${total}`,
      });
    },
  }) : false;
  if (shellHandled) return;

  // Group allowlist: with GROUP_ONLY on, members may only use the bot in listed
  // groups. Owner and admins (by number) are never restricted, which also lets
  // them run ".userinfo" in a group to read its id and add it later. Ignored
  // groups are dropped silently so the bot never replies where it is not wanted.
  if (message.isGroup && baseRole === "member" && !isGroupAllowed(message.chatId)) return;

  const reply = replyTo(message);

  if (await maybeHandleDaftarReply(message)) return;
  if (await maybeHandleInvestReply(message)) return;

  if (message.text.trim().toLowerCase() === "jarvis") {
    if (!isEveryoneAllowed() && baseRole === "member") {
      return;
    }
    if (await gateCurrentMember(message, baseRole)) return;
    await sendText(reply, "siap,pak");
    await menuCommand.run({ message, args: "", role: baseRole });
    return;
  }

  // Let an in-progress ".brat" or ".play" consume a plain format reply first.
  if (bratStore.get(message.chatId, message.userId) || playStore.get(message.chatId, message.userId)) {
    if (await gateCurrentMember(message, baseRole)) return;
  }
  if (await maybeHandleBratReply(message)) return;
  if (await maybeHandlePlayReply(message)) return;
  if (await maybeHandleStickerAlbumImage(message)) return;

  const parsed = parseCommand(message.text);
  if (!parsed) {
    if (message.text.trim() === ".") {
      if (!isEveryoneAllowed() && baseRole === "member") return;
      if (await gateCurrentMember(message, baseRole)) return;
      await notifyAchievementKey(message, "dot");
      return;
    }
    if (!isEveryoneAllowed() && baseRole === "member") return;
    if (
      message.text &&
      isDatabaseReady() &&
      getWordleSession("whatsapp", message.chatId, message.userId)
    ) {
      if (await gateCurrentMember(message, baseRole)) return;
    }
    if (message.text && await maybeHandleWordleReply(message)) return;
    if (message.isGroup) {
      if (!whatsappMentionsBot(message)) return;
      if (await gateCurrentMember(message, baseRole)) return;
      if (!isCommandEnabled("ai")) return;
      const prompt = message.text ? removeWhatsAppBotMention(message.text, message) : "";
      if (hasImage) await handleWhatsAppImage(message, prompt);
      else if (prompt) await runWhatsAppAiReply(message, baseRole, prompt);
      return;
    }
    if (await gateCurrentMember(message, baseRole)) return;
    if (!isCommandEnabled("ai")) return;
    if (hasImage) {
      await handleWhatsAppImage(message, message.text.trim());
      return;
    }
    if (hasSticker) {
      await handleWhatsAppSticker(message);
      return;
    }
    if (message.text.trim()) await runWhatsAppAiReply(message, baseRole, message.text.trim());
    return;
  }

  await settleDueJobForMessage(message);

  const invoked = findCommand(parsed.name);
  if (!isWorkAllowedCommand(parsed.name) && !(invoked && isWorkAllowedCommand(invoked.name))) {
    const activeJob = getActiveJob(message.userId);
    if (activeJob) {
      await sendText(reply, workingLockMessage(activeJob));
      return;
    }
  }

  const adminUtility =
    parsed.prefix === getAdminPrefix() &&
    parsed.args === "" &&
    (parsed.name === "ping" || parsed.name === "neoping" || parsed.name === "groupinfo");
  let groupAdmin = adminUtility ? await isGroupAdmin(message) : false;

  // Private-bot mode still lets verified group admins use the admin utilities.
  if (!isEveryoneAllowed() && baseRole === "member" && !(adminUtility && message.isGroup && groupAdmin)) {
    return;
  }

  if (!adminUtility) groupAdmin = await isGroupAdmin(message);

  // Group admins gain the admin role for command gating.
  const role = resolveRole(message.phone, groupAdmin);

  const isDaftarCommand = parsed.prefix === getCommandPrefix() && parsed.name === "daftar";
  if (!isDaftarCommand && await gateUnregisteredMember(message, role)) return;

  if (parsed.prefix === getOwnerPrefix() && parsed.name === "toggle") {
    await runOwnerToggle(message, parsed.args, role);
    return;
  }

  if (parsed.prefix === getCommandPrefix() && parsed.name === "d") {
    await deleteRepliedMessage(message, parsed.args);
    return;
  }

  if (isDatabaseReady()) {
    try {
      recordWaIncoming({
        userId: message.userId,
        displayName: message.name,
        command: parsed.name,
      });
    } catch (error) {
      logCommandError("whatsapp aktivitas", error);
    }
  }

  let command = findCommand(parsed.name);
  let adminPrefixCommand = false;

  // Keep command toggles separate from admin utilities.
  if (parsed.prefix === getAdminPrefix()) {
    if (parsed.args === "" && (parsed.name === "ping" || parsed.name === "neoping" || parsed.name === "groupinfo")) {
      adminPrefixCommand = true;
    } else if (parsed.name === "ai" && /^set(?:\s|$)/i.test(parsed.args)) {
      await runAiProviderCommand(message, parsed.args, role);
      return;
    } else {
      await runToggle(message, `${parsed.name} ${parsed.args}`.trim(), role);
      return;
    }
  }

  if (adminPrefixCommand && role !== "owner" && (!message.isGroup || !groupAdmin)) {
    await sendText(reply, "🚫 Perintah ini hanya untuk admin grup dan pemilik bot.");
    return;
  }
  if (adminPrefixCommand && parsed.name === "groupinfo" && !message.isGroup) {
    await sendText(reply, "Perintah ini hanya dapat digunakan di grup.");
    return;
  }

  // "$command" - explicit owner-only invocation.
  if (parsed.prefix === getOwnerPrefix()) {
    if (!command || (!command.ownerOnly && !command.groupOnly)) {
      return;
    }
    if (role !== "owner") {
      await sendText(reply, "Perintah ini hanya dapat digunakan pemilik bot.");
      return;
    }
  } else if (!command) {
    return;
  }

  if (!command) return;

  if (command.ownerOnly && role !== "owner") {
    await sendText(reply, "Perintah ini hanya dapat digunakan pemilik bot.");
    return;
  }
  if (command.adminOnly && role === "member") {
    await sendText(reply, "Hanya admin dan pemilik bot yang dapat menggunakan perintah ini.");
    return;
  }

  if (command.groupOnly && !message.isGroup && !(parsed.prefix === getOwnerPrefix() && role === "owner")) {
    await sendText(reply, "Fitur ini hanya untuk grup.");
    return;
  }

  if (!isCommandEnabled(command.name)) {
    await sendText(reply, "Perintah ini sedang dinonaktifkan.");
    return;
  }

  if (command.validate) {
    const validationError = command.validate(parsed.args, message.userId);
    if (validationError) {
      await sendText(reply, validationError);
      return;
    }
  }

  if (command.quotaCost && isBalanceFrozen(message.userId)) {
    await sendText(reply, "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.");
    return;
  }

  if (command.quotaCost && role !== "owner") {
    const quota = getQuota("whatsapp", message.userId, role, message.name);
    if (quota.quotaLeft < command.quotaCost) {
      await sendText(reply, `⚠️ Kuota harian tidak cukup. Kasino memakai ${command.quotaCost} kuota per aksi.`);
      return;
    }
  }

  const rate = checkRateLimit("whatsapp", message.userId);
  if (!rate.allowed) {
    await sendText(reply, `Terlalu banyak permintaan. Coba lagi dalam ${formatWait(rate.retryAfterSeconds)}.`);
    return;
  }

  const quotaFree = command.free === true;
  if (!quotaFree && !command.quotaCost && role !== "owner") {
    const quota = getQuota("whatsapp", message.userId, role, message.name);
    if (quota.quotaLeft < (command.quotaCost ?? 1)) {
      await sendText(reply, `Kuota harian habis. Diatur ulang dalam ${formatWait(quota.resetInSeconds)}.`);
      return;
    }
  }

  try {
    writeLog("COMMAND", `whatsapp ${parsed.prefix}${parsed.name} started`);
    if (command.quotaCost && role !== "owner") consumeQuota("whatsapp", message.userId, command.quotaCost);
    await command.run({
      message,
      args: parsed.args,
      role,
      ownerOverride: parsed.prefix === getOwnerPrefix() && role === "owner" && command.groupOnly === true,
    });
    if (command.awardXp !== false) {
      await addXp({
        platform: "whatsapp",
        chatId: message.chatId,
        userId: message.userId,
        displayName: message.name,
        amount: rollXp(),
      });
    }
    if (!hasAchievement(message.userId, ACHIEVEMENTS.sultan.id) && walletBalance(message.userId) >= SULTAN_BALANCE) {
      await notifyAchievementKey(message, "sultan");
    }
    writeLog("COMMAND", `whatsapp ${parsed.prefix}${parsed.name} status=success`);
  } catch (error) {
    writeLog("ERROR", `whatsapp ${parsed.prefix}${command.name} status=failed`);
    logCommandError(`whatsapp ${parsed.prefix}${command.name}`, error);
    if (!isMediaSendTimeout(error)) {
      await sendText(
        reply,
        `Perintah gagal: ${error instanceof Error ? error.message : String(error)}`,
      ).catch((sendError) => logCommandError(`whatsapp ${parsed.prefix}${command.name} balasan`, sendError));
    }
  }

  if (!quotaFree && !command.quotaCost && role !== "owner") consumeQuota("whatsapp", message.userId);
}

function normalizeJid(jid: string): string {
  const [user, server] = jid.split("@");
  return `${user?.split(":")[0] ?? ""}@${server ?? ""}`;
}

async function isWhatsAppBotGroupAdmin(message: IncomingMessage): Promise<boolean> {
  if (!message.isGroup) return false;
  try {
    const botIds = [message.sock.user?.id, message.sock.user?.lid]
      .filter((id): id is string => typeof id === "string")
      .map(normalizeJid);
    const metadata = await message.sock.groupMetadata(message.chatId);
    return metadata.participants.some((participant) => {
      const ids = [participant.id, participant.phoneNumber, participant.lid]
        .filter((id): id is string => typeof id === "string")
        .map(normalizeJid);
      return ids.some((id) => botIds.includes(id)) &&
        (participant.admin === "admin" || participant.admin === "superadmin");
    });
  } catch (error) {
    logCommandError("whatsapp cek admin grup", error);
    return false;
  }
}

async function deleteRepliedMessage(message: IncomingMessage, args: string): Promise<void> {
  const reply = replyTo(message);
  if (args) {
    await sendText(reply, "Format: balas pesan dengan .d tanpa argumen.");
    return;
  }
  if (!isCommandEnabled("d")) {
    await sendText(reply, "Perintah ini sedang dinonaktifkan.");
    return;
  }

  const target = message.quoted;
  if (!target?.key.id) {
    await sendText(reply, "Balas pesan yang ingin dihapus dengan .d.");
    return;
  }

  const isBotMessage = target.key.fromMe === true || wasSentByBot(message.chatId, target.key.id);

  if (!isBotMessage) {
    if (!message.isGroup) {
      await sendText(reply, "Perintah ini hanya bisa menghapus pesan bot di chat pribadi.");
      return;
    }
    if (!(await isWhatsAppBotGroupAdmin(message))) {
      await sendText(reply, "Bot ini hanya bisa hapus pesan yang dikirim bot, untuk hapus pesan anggota, jadikan bot ini sebagai admin");
      return;
    }
  }

  await message.sock.sendMessage(message.chatId, {
    delete: { ...target.key, fromMe: isBotMessage },
  });
  writeLog("COMMAND", `whatsapp .d deleted_message_id=${target.key.id} bot_message=${isBotMessage}`);
}
