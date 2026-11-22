export interface PanelCommand {
  platform: "telegram" | "whatsapp";
  messageId: string;
  chatId: string;
  userId: string;
  name: string | null;
  phone: string | null;
  groupId: string | null;
  groupName: string | null;
  command: string;
  text: string;
}

export function redactPanelText(text: string): string {
  const sensitive = /^\s*([/.$!#](?:secret|password|passwd|token|login|auth|otp|pin))(?:\s|$)/i.exec(text);
  if (sensitive) return `${sensitive[1]} [argumen disamarkan]`;
  return text.replace(/\d{5,}:[A-Za-z0-9_-]{15,}/g, "[token disamarkan]")
    .replace(/(Bearer\s+)\S+/gi, "$1[disamarkan]")
    .replace(/(["']?(?:password|passwd|token|api[_-]?key|secret|authorization|pin)["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1[disamarkan]");
}

export function recordPanelCommand(event: PanelCommand): void {
  if (!process.connected || !process.send) return;
  process.send({ type: "panel-command", event: { ...event, text: redactPanelText(event.text) } }, () => {});
}

export interface PanelTarget { platform: "telegram" | "whatsapp"; id: string; ready: boolean }
export interface PanelSend { platform: "telegram" | "whatsapp"; id: string; text: string; media: { path: string; mime: string } | null }
export function registerPanelBridge(adapter: { targets: () => PanelTarget[]; send: (input: PanelSend) => Promise<unknown> }): () => void {
  if (!process.connected) return () => {};
  const listener = async (message: unknown): Promise<void> => {
    if (!message || typeof message !== "object") return;
    const request = message as { type?: string; id?: string; method?: string; params?: PanelSend };
    if (request.type !== "panel-request" || typeof request.id !== "string") return;
    let attempted = false;
    try {
      let result: unknown;
      if (request.method === "broadcast.targets") result = adapter.targets();
      else if (request.method === "broadcast.send") {
        const input = request.params;
        if (!input || !adapter.targets().some(target => target.id === input.id && target.platform === input.platform && target.ready)) throw new Error("Grup tidak diizinkan atau platform belum tersambung.");
        if (typeof input.text !== "string" || input.text.length > (input.media ? 1024 : 4096)) throw new Error("Panjang pesan tidak valid.");
        if (input.media && !["image/jpeg", "image/png", "video/mp4"].includes(input.media.mime)) throw new Error("Format media tidak didukung.");
        attempted = true; await adapter.send(input); result = { sent: true };
      } else throw new Error("Metode panel tidak dikenal.");
      if (process.connected) process.send?.({ type: "panel-response", id: request.id, result }, () => {});
    } catch (error) {
      const detail = error as { error_code?: number; parameters?: { retry_after?: number } };
      if (process.connected) process.send?.({ type: "panel-response", id: request.id,
        error: redactPanelText(error instanceof Error ? error.message : "Pengiriman gagal."),
        retryAfter: detail.parameters?.retry_after,
        definitive: !attempted || (typeof detail.error_code === "number" && detail.error_code >= 400 && detail.error_code < 500) }, () => {});
    }
  };
  process.on("message", listener);
  return () => { process.off("message", listener); };
}
