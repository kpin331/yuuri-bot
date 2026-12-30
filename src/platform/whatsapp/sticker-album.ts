import { normalizeMessageContent, proto, type WAMessage } from "@whiskeysockets/baileys";

export const STICKER_ALBUM_TTL_MS = 60_000;

// WhatsApp marks the extra photos of an album through
// messageContextInfo.messageAssociation, so only real album children join a batch.
export function albumParentIdOf(message: WAMessage): string | null {
  const content = normalizeMessageContent(message.message);
  const association =
    content?.messageContextInfo?.messageAssociation ??
    message.message?.messageContextInfo?.messageAssociation;
  if (!association || association.associationType !== proto.MessageAssociation.AssociationType.MEDIA_ALBUM) {
    return null;
  }
  const parentId = association.parentMessageKey?.id;
  return typeof parentId === "string" && parentId.length > 0 ? parentId : null;
}

export interface StickerAlbumBatch {
  key: string;
  chatId: string;
  parentId: string;
  userId: string;
  createdAt: number;
  tail: Promise<void>;
}

export class StickerAlbumStore {
  private readonly batches = new Map<string, StickerAlbumBatch>();

  constructor(
    private readonly ttlMs: number = STICKER_ALBUM_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  private key(chatId: string, parentId: string): string {
    return `${chatId}:${parentId}`;
  }

  open(input: { chatId: string; parentId: string; userId: string }): StickerAlbumBatch {
    const key = this.key(input.chatId, input.parentId);
    const batch: StickerAlbumBatch = {
      ...input,
      key,
      createdAt: this.now(),
      tail: Promise.resolve(),
    };
    this.batches.set(key, batch);
    return batch;
  }

  get(chatId: string, parentId: string, userId: string): StickerAlbumBatch | undefined {
    const key = this.key(chatId, parentId);
    const batch = this.batches.get(key);
    if (!batch) return undefined;
    if (this.now() - batch.createdAt > this.ttlMs) {
      this.batches.delete(key);
      return undefined;
    }
    return batch.userId === userId ? batch : undefined;
  }

  // Runs one sticker conversion at a time per album so replies keep the photo order.
  enqueue(batch: StickerAlbumBatch, task: () => Promise<void>): Promise<void> {
    const run = batch.tail.then(task, task);
    batch.tail = run.catch(() => {});
    return run;
  }

  clear(): void {
    this.batches.clear();
  }

  size(): number {
    return this.batches.size;
  }
}

export const stickerAlbumStore = new StickerAlbumStore();
