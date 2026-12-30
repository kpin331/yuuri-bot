import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { proto, type WAMessage } from "@whiskeysockets/baileys";
import {
  createSticker,
  maybeHandleStickerAlbumImage,
  type StickerDeps,
} from "../src/platform/whatsapp/commands/sticker.js";
import {
  albumParentIdOf,
  StickerAlbumStore,
  stickerAlbumStore,
} from "../src/platform/whatsapp/sticker-album.js";
import type { IncomingMessage } from "../src/platform/whatsapp/types.js";

function albumAssociation(parentId: string, type = proto.MessageAssociation.AssociationType.MEDIA_ALBUM) {
  return {
    messageContextInfo: {
      messageAssociation: {
        associationType: type,
        parentMessageKey: { id: parentId },
      },
    },
  };
}

function createIncoming(
  id: string,
  userId: string,
  content: Record<string, unknown>,
  text = "",
) {
  const sent: Array<Record<string, unknown>> = [];
  const sock = {
    user: { id: "bot@s.whatsapp.net" },
    sendMessage: async (_jid: string, payload: Record<string, unknown>) => {
      sent.push(payload);
      return { key: { id: `sent-${sent.length}` } };
    },
  };
  const message = {
    sock,
    chatId: `${userId}@s.whatsapp.net`,
    isGroup: false,
    senderJid: `${userId}@s.whatsapp.net`,
    senderAlt: null,
    userId,
    phone: userId,
    name: "Tester",
    text,
    message: {
      key: { id, remoteJid: `${userId}@s.whatsapp.net` },
      message: content,
    },
    quoted: null,
  } as unknown as IncomingMessage;
  return { message, sent };
}

afterEach(() => {
  stickerAlbumStore.clear();
});

describe("album sticker association", () => {
  it("reads the parent id only from media album children", () => {
    const child = { message: { imageMessage: {}, ...albumAssociation("parent-1") } } as WAMessage;
    const parent = { message: { imageMessage: {} } } as WAMessage;
    const annotation = {
      message: {
        imageMessage: {},
        ...albumAssociation("parent-1", proto.MessageAssociation.AssociationType.STICKER_ANNOTATION),
      },
    } as WAMessage;

    assert.equal(albumParentIdOf(child), "parent-1");
    assert.equal(albumParentIdOf(parent), null);
    assert.equal(albumParentIdOf(annotation), null);
  });
});

describe("StickerAlbumStore", () => {
  it("matches chat, parent, and sender, and expires after the TTL", () => {
    let now = 0;
    const store = new StickerAlbumStore(1000, () => now);
    store.open({ chatId: "chat-a", parentId: "p1", userId: "u1" });

    assert.ok(store.get("chat-a", "p1", "u1"));
    assert.equal(store.get("chat-a", "p1", "u2"), undefined);
    assert.equal(store.get("chat-b", "p1", "u1"), undefined);

    now = 1001;
    assert.equal(store.get("chat-a", "p1", "u1"), undefined);
  });

  it("runs queued tasks one after another", async () => {
    const store = new StickerAlbumStore();
    const batch = store.open({ chatId: "chat-a", parentId: "p1", userId: "u1" });
    const order: string[] = [];

    const first = store.enqueue(batch, async () => {
      order.push("first-start");
      await Promise.resolve();
      order.push("first-end");
    });
    const second = store.enqueue(batch, async () => {
      order.push("second");
    });

    await Promise.all([first, second]);
    assert.deepEqual(order, ["first-start", "first-end", "second"]);
  });
});

describe("WhatsApp sticker albums", () => {
  const deps: StickerDeps = {
    createImageSticker: async () => Buffer.from("sticker-bytes"),
  };

  it("opens a batch from the captioned photo and sends the child photos as stickers", async () => {
    const parent = createIncoming("parent-1", "62811", { imageMessage: { mimetype: "image/jpeg" } }, ".s");
    await createSticker(parent.message, false, deps);

    assert.ok(parent.sent.some((payload) => payload.sticker));
    assert.ok(stickerAlbumStore.get(parent.message.chatId, "parent-1", "62811"));

    const child = createIncoming("child-1", "62811", {
      imageMessage: { mimetype: "image/jpeg" },
      ...albumAssociation("parent-1"),
    });
    const handled = await maybeHandleStickerAlbumImage(child.message, deps);

    assert.equal(handled, true);
    const sticker = child.sent.find((payload) => payload.sticker);
    assert.ok(sticker);
    assert.deepEqual(sticker.sticker, Buffer.from("sticker-bytes"));
  });

  it("ignores album children without an open batch from the same sender", async () => {
    const child = createIncoming("child-1", "62811", {
      imageMessage: { mimetype: "image/jpeg" },
      ...albumAssociation("missing-parent"),
    });
    let converted = false;

    const handled = await maybeHandleStickerAlbumImage(child.message, {
      createImageSticker: async () => {
        converted = true;
        return Buffer.from("sticker-bytes");
      },
    });

    assert.equal(handled, false);
    assert.equal(converted, false);
    assert.equal(child.sent.length, 0);

    stickerAlbumStore.open({ chatId: child.message.chatId, parentId: "p2", userId: "62811" });
    const otherSender = createIncoming("child-2", "62899", {
      imageMessage: { mimetype: "image/jpeg" },
      ...albumAssociation("p2"),
    });
    otherSender.message.chatId = child.message.chatId;
    assert.equal(await maybeHandleStickerAlbumImage(otherSender.message, deps), false);
    assert.equal(otherSender.sent.length, 0);
  });

  it("reports a failed album photo and still accepts the next one", async () => {
    const parent = createIncoming("parent-2", "62811", { imageMessage: { mimetype: "image/jpeg" } }, ".s");
    await createSticker(parent.message, false, deps);

    let attempt = 0;
    const flaky: StickerDeps = {
      createImageSticker: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error("ffmpeg rusak");
        return Buffer.from("second-sticker");
      },
    };
    const firstChild = createIncoming("child-a", "62811", {
      imageMessage: { mimetype: "image/jpeg" },
      ...albumAssociation("parent-2"),
    });
    const secondChild = createIncoming("child-b", "62811", {
      imageMessage: { mimetype: "image/jpeg" },
      ...albumAssociation("parent-2"),
    });

    assert.equal(await maybeHandleStickerAlbumImage(firstChild.message, flaky), true);
    assert.ok(firstChild.sent.some((payload) => typeof payload.text === "string" && payload.text.includes("ffmpeg rusak")));
    assert.equal(await maybeHandleStickerAlbumImage(secondChild.message, flaky), true);
    assert.ok(secondChild.sent.some((payload) => payload.sticker));
  });
});
