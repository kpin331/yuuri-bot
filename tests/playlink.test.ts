import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DURATION_LIMIT_MESSAGE,
  durationLimitError,
  parsePlayLink,
  PLAYLIST_MESSAGE,
  resolvePlayInput,
  UNREADABLE_MESSAGE,
  UNSUPPORTED_MESSAGE,
} from "../src/lib/playlink.js";
import { YTMUSIC_SEARCH_FAILED_MESSAGE } from "../src/lib/ytmusic.js";

describe("parsePlayLink", () => {
  it("treats plain text as a search query", () => {
    assert.deepEqual(parsePlayLink("never gonna give you up"), { type: "search" });
    assert.deepEqual(parsePlayLink("  "), { type: "search" });
    assert.deepEqual(parsePlayLink("just some words"), { type: "search" });
  });

  it("normalizes YouTube watch/youtu.be/shorts/embed/live links", () => {
    assert.deepEqual(parsePlayLink("https://www.youtube.com/watch?v=abc123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    assert.deepEqual(parsePlayLink("https://youtu.be/abc123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    assert.deepEqual(parsePlayLink("https://www.youtube.com/shorts/abc123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    assert.deepEqual(parsePlayLink("https://www.youtube.com/embed/abc123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    assert.deepEqual(parsePlayLink("https://www.youtube.com/live/abc123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
  });

  it("keeps the single video when a YouTube link has both v and list", () => {
    assert.deepEqual(parsePlayLink("https://www.youtube.com/watch?v=abc123&list=PL123"), {
      type: "link",
      source: "youtube",
      url: "https://www.youtube.com/watch?v=abc123",
    });
  });

  it("treats a YouTube link without v but with list as a playlist", () => {
    assert.deepEqual(parsePlayLink("https://www.youtube.com/playlist?list=PL123"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
    assert.deepEqual(parsePlayLink("https://www.youtube.com/watch?list=PL123"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
  });

  it("accepts YouTube Music links and normalizes to youtube.com", () => {
    assert.deepEqual(parsePlayLink("https://music.youtube.com/watch?v=abc123"), {
      type: "link",
      source: "youtube-music",
      url: "https://www.youtube.com/watch?v=abc123",
    });
    assert.deepEqual(parsePlayLink("https://music.youtube.com/playlist?list=PL123"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
  });

  it("accepts SoundCloud tracks and short links, rejects sets and profiles", () => {
    assert.deepEqual(parsePlayLink("https://soundcloud.com/artist/track"), {
      type: "link",
      source: "soundcloud",
      url: "https://soundcloud.com/artist/track",
    });
    assert.deepEqual(parsePlayLink("https://on.soundcloud.com/xyz"), {
      type: "link",
      source: "soundcloud",
      url: "https://on.soundcloud.com/xyz",
    });
    assert.deepEqual(parsePlayLink("https://soundcloud.com/artist/sets/mix"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
    assert.deepEqual(parsePlayLink("https://soundcloud.com/artist"), {
      type: "error",
      message: UNSUPPORTED_MESSAGE,
    });
  });

  it("accepts Spotify tracks and rejects albums/playlists", () => {
    assert.deepEqual(parsePlayLink("https://open.spotify.com/track/abc123"), {
      type: "link",
      source: "spotify",
      url: "https://open.spotify.com/track/abc123",
    });
    assert.deepEqual(parsePlayLink("https://open.spotify.com/album/abc123"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
    assert.deepEqual(parsePlayLink("https://open.spotify.com/playlist/abc123"), {
      type: "error",
      message: PLAYLIST_MESSAGE,
    });
  });

  it("rejects unsupported domains", () => {
    assert.deepEqual(parsePlayLink("https://example.com/video"), {
      type: "error",
      message: UNSUPPORTED_MESSAGE,
    });
    assert.deepEqual(parsePlayLink("https://vimeo.com/12345"), {
      type: "error",
      message: UNSUPPORTED_MESSAGE,
    });
  });
});

describe("durationLimitError", () => {
  it("returns null when under the limit or unknown", () => {
    assert.equal(durationLimitError({ title: "x", duration: 600 }, 10), null);
    assert.equal(durationLimitError({ title: "x", duration: 300 }, 10), null);
    assert.equal(durationLimitError({ title: "x" }, 10), null);
  });

  it("returns a message when over the limit", () => {
    assert.equal(durationLimitError({ title: "x", duration: 900 }, 10), DURATION_LIMIT_MESSAGE);
  });

  it("ignores the check when the limit is disabled", () => {
    assert.equal(durationLimitError({ title: "x", duration: 99999 }, 0), null);
  });
});

async function withSpotifyEnv(run: () => Promise<void>): Promise<void> {
  const previousId = process.env.SPOTIFY_CLIENT_ID;
  const previousSecret = process.env.SPOTIFY_CLIENT_SECRET;
  const originalFetch = globalThis.fetch;
  process.env.SPOTIFY_CLIENT_ID = "client-id";
  process.env.SPOTIFY_CLIENT_SECRET = "client-secret";
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://accounts.spotify.com/api/token")) {
      return Response.json({ access_token: "spotify-token", expires_in: 3600 });
    }
    if (url.startsWith("https://api.spotify.com/v1/tracks/")) {
      return Response.json({ name: "Lagu & Indah", artists: [{ name: "Artis" }] });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as typeof fetch;

  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.SPOTIFY_CLIENT_ID;
    else process.env.SPOTIFY_CLIENT_ID = previousId;
    if (previousSecret === undefined) delete process.env.SPOTIFY_CLIENT_SECRET;
    else process.env.SPOTIFY_CLIENT_SECRET = previousSecret;
  }
}

describe("resolvePlayInput", () => {
  it("returns a trimmed search query for plain text", async () => {
    const result = await resolvePlayInput("  lagu galau  ");
    assert.deepEqual(result, { type: "search", query: "lagu galau" });
  });

  it("probes a supported link and returns its media metadata", async () => {
    const probedUrls: string[] = [];
    let searches = 0;

    const result = await resolvePlayInput("https://youtu.be/abc123", {
      searchMusic: async () => {
        searches += 1;
        return [];
      },
      probe: async (url) => {
        probedUrls.push(url);
        return {
          meta: { id: "abc123", title: "Lagu", uploader: "Artis", duration: 90, webpageUrl: url },
          infoJson: '{"id":"abc123"}',
        };
      },
    });

    assert.deepEqual(probedUrls, ["https://www.youtube.com/watch?v=abc123"]);
    assert.equal(searches, 0);
    assert.deepEqual(result, {
      type: "media",
      value: {
        source: "youtube",
        url: "https://www.youtube.com/watch?v=abc123",
        meta: {
          id: "abc123",
          title: "Lagu",
          uploader: "Artis",
          duration: 90,
          webpageUrl: "https://www.youtube.com/watch?v=abc123",
        },
        matchedFromYouTube: false,
        infoJson: '{"id":"abc123"}',
      },
    });
  });

  it("reports unreadable links when probing returns nothing", async () => {
    const result = await resolvePlayInput("https://youtu.be/missing", {
      searchMusic: async () => [],
      probe: async () => null,
    });
    assert.deepEqual(result, { type: "error", message: UNREADABLE_MESSAGE });
  });

  it("resolves Spotify through YouTube Music song search", async () => {
    await withSpotifyEnv(async () => {
      let searchQuery = "";
      let probedUrl = "";

      const result = await resolvePlayInput("https://open.spotify.com/track/track123", {
        searchMusic: async (query) => {
          searchQuery = query;
          return [
            {
              index: 1,
              id: "yt1",
              title: "Lagu & Indah",
              url: "https://www.youtube.com/watch?v=yt1",
              duration: 200,
              uploader: "Artis",
              thumbnail: "https://img.test/yt1.jpg",
            },
          ];
        },
        probe: async (url) => {
          probedUrl = url;
          return {
            meta: { id: "yt1", title: "Lagu & Indah", uploader: "Artis", duration: 205, webpageUrl: url },
            infoJson: '{"id":"yt1"}',
          };
        },
      });

      assert.equal(searchQuery, "Artis - Lagu & Indah");
      assert.equal(probedUrl, "https://www.youtube.com/watch?v=yt1");
      assert.deepEqual(result, {
        type: "media",
        value: {
          source: "spotify",
          url: "https://www.youtube.com/watch?v=yt1",
          meta: {
            id: "yt1",
            title: "Lagu & Indah",
            uploader: "Artis",
            duration: 205,
            webpageUrl: "https://www.youtube.com/watch?v=yt1",
          },
          matchedFromYouTube: true,
          matchedQuery: "Artis - Lagu & Indah",
          infoJson: '{"id":"yt1"}',
        },
      });
    });
  });

  it("reports empty YouTube Music matches for Spotify without probing", async () => {
    await withSpotifyEnv(async () => {
      let probes = 0;
      const result = await resolvePlayInput("https://open.spotify.com/track/track123", {
        searchMusic: async () => [],
        probe: async () => {
          probes += 1;
          return null;
        },
      });
      assert.deepEqual(result, {
        type: "error",
        message: 'Tidak ditemukan lagu yang cocok di YouTube Music untuk "Artis - Lagu & Indah".',
      });
      assert.equal(probes, 0);
    });
  });

  it("reports Spotify search failures without probing or falling back", async () => {
    await withSpotifyEnv(async () => {
      let probes = 0;
      const result = await resolvePlayInput("https://open.spotify.com/track/track123", {
        searchMusic: async () => {
          throw new Error("YouTube Music down");
        },
        probe: async () => {
          probes += 1;
          return null;
        },
      });
      assert.deepEqual(result, { type: "error", message: YTMUSIC_SEARCH_FAILED_MESSAGE });
      assert.equal(probes, 0);
    });
  });
});
