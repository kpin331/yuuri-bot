import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectPixivIllusts, type PixivApiIllust } from "../src/lib/pixiv.js";

function illust(overrides: PixivApiIllust = {}): PixivApiIllust {
  return {
    id: 1,
    title: " Ilustrasi uji ",
    illust_ai_type: 1,
    user: { name: " Seniman " },
    tags: [{ name: "original" }],
    image_urls: {
      square_medium: "https://img.example/square.jpg",
      large: "https://img.example/large.jpg",
    },
    create_date: "2026-12-01T00:00:00+09:00",
    ...overrides,
  };
}

describe("Pixiv AI and NSFW selection", () => {
  it("skips AI-flagged illusts while AI exclusion is on", () => {
    const illusts = [
      illust({ id: 1, illust_ai_type: 2 }),
      illust({ id: 2, illust_ai_type: 1 }),
      illust({ id: 3, illust_ai_type: undefined }),
    ];

    assert.deepEqual(selectPixivIllusts(illusts).map((item) => item.id), [2, 3]);
    assert.deepEqual(
      selectPixivIllusts(illusts, false, 6, false).map((item) => item.id),
      [1, 2, 3],
    );
  });

  it("rejects R18 tags and restricted results unless NSFW is enabled", () => {
    const illusts = [
      illust({ id: 1, tags: [{ name: "R-18" }] }),
      illust({ id: 2, x_restrict: 1 }),
      illust({ id: 3 }),
    ];

    assert.deepEqual(selectPixivIllusts(illusts).map((item) => item.id), [3]);
    assert.deepEqual(selectPixivIllusts(illusts, true).map((item) => item.id), [1, 2, 3]);
  });

  it("uses the largest image and normalizes the metadata", () => {
    const [selected] = selectPixivIllusts([illust()]);

    assert.equal(selected?.imageUrl, "https://img.example/large.jpg");
    assert.equal(selected?.pageUrl, "https://www.pixiv.net/artworks/1");
    assert.equal(selected?.title, "Ilustrasi uji");
    assert.equal(selected?.author, "Seniman");
    assert.equal(selected?.aiType, 1);
    assert.deepEqual(selected?.tags, ["original"]);
  });

  it("stops at the requested limit and skips results without images", () => {
    const illusts = [
      illust({ id: 1 }),
      illust({ id: 2, image_urls: {} }),
      illust({ id: 3 }),
      illust({ id: 4 }),
    ];

    assert.deepEqual(selectPixivIllusts(illusts, false, 2).map((item) => item.id), [1, 3]);
  });
});
