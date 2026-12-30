import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SEARCH_COUNT } from "../src/lib/play.js";
import {
  mapYtMusicSongs,
  searchYouTubeMusic,
  type YtMusicClient,
  type YtMusicSong,
} from "../src/lib/ytmusic.js";

describe("mapYtMusicSongs", () => {
  it("maps songs into indexed results with links, artists, durations, and the largest thumbnail", () => {
    const songs: YtMusicSong[] = [
      {
        videoId: "abc123",
        name: "Lagu A",
        artist: { name: "Artis A" },
        artists: [{ name: "Artis B" }],
        album: { name: "Album A" },
        duration: 65.9,
        thumbnails: [
          { url: "https://img.test/small.jpg", width: 120, height: 120 },
          { url: "https://img.test/big.jpg", width: 544, height: 544 },
        ],
      },
      {
        videoId: "def456",
        name: "",
        artists: [{ name: "Satu" }, { name: "Dua" }],
        duration: null,
        thumbnails: [
          { url: "https://img.test/first.jpg", width: 60, height: 60 },
          { url: "https://img.test/tie.jpg", width: 60, height: 60 },
        ],
      },
    ];

    assert.deepEqual(mapYtMusicSongs(songs), [
      {
        index: 1,
        id: "abc123",
        title: "Lagu A",
        url: "https://www.youtube.com/watch?v=abc123",
        duration: 65,
        uploader: "Artis A",
        album: "Album A",
        thumbnail: "https://img.test/big.jpg",
      },
      {
        index: 2,
        id: "def456",
        title: "def456",
        url: "https://www.youtube.com/watch?v=def456",
        uploader: "Satu, Dua",
        thumbnail: "https://img.test/first.jpg",
      },
    ]);
  });

  it("caps results, skips duplicates and missing ids, and tolerates empty or malformed input", () => {
    const many: YtMusicSong[] = [
      { videoId: "same", name: "First" },
      { videoId: "same", name: "Duplicate" },
      ...Array.from({ length: SEARCH_COUNT + 3 }, (_, index) => ({
        videoId: `v${index}`,
        name: `T${index}`,
      })),
    ];
    const results = mapYtMusicSongs(many, SEARCH_COUNT);
    assert.equal(results.length, SEARCH_COUNT);
    assert.equal(new Set(results.map((result) => result.id)).size, SEARCH_COUNT);
    assert.equal(results[0]?.title, "First");
    assert.equal(results[9]?.index, 10);

    assert.deepEqual(mapYtMusicSongs([], SEARCH_COUNT), []);
    assert.deepEqual(mapYtMusicSongs(null as unknown as YtMusicSong[]), []);
    assert.deepEqual(mapYtMusicSongs([{ videoId: "", name: "No id" }]), []);
    assert.deepEqual(mapYtMusicSongs(many, 0), []);
  });
});

describe("searchYouTubeMusic", () => {
  it("queries the songs tab through the client with the shared result count", async () => {
    const calls: Array<{ query: string; limit?: number }> = [];
    const client: YtMusicClient = {
      searchSongs: async (query, options) => {
        calls.push({ query, limit: options?.limit });
        return [
          {
            videoId: "song1",
            name: "Lagu",
            artist: { name: "Penyanyi" },
            artists: [{ name: "Penyanyi" }],
            duration: 180,
            thumbnails: [],
          },
        ];
      },
    };

    const results = await searchYouTubeMusic("cari lagu", client);

    assert.deepEqual(calls, [{ query: "cari lagu", limit: SEARCH_COUNT }]);
    assert.equal(results.length, 1);
    assert.equal(results[0]?.url, "https://www.youtube.com/watch?v=song1");
    assert.equal(results[0]?.uploader, "Penyanyi");
    assert.equal(results[0]?.duration, 180);
  });

  it("returns an empty list when YouTube Music has no matching songs", async () => {
    const results = await searchYouTubeMusic("tidak ada", { searchSongs: async () => [] });
    assert.deepEqual(results, []);
  });

  it("propagates service failures so callers can separate them from empty results", async () => {
    const client: YtMusicClient = {
      searchSongs: async () => {
        throw new Error("YouTube Music down");
      },
    };
    await assert.rejects(() => searchYouTubeMusic("gagal", client), /YouTube Music down/);
  });
});
