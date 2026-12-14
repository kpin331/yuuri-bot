import { addXp } from "./xp-storage.js";
import { getDb } from "./db.js";
import { getTimezone } from "./config.js";
import { tzDateKey } from "../core/time.js";
import { resolveUlartanggaMove, rollUlartanggaDie, ULARTANGGA_FINISH, type UlartanggaMove } from "./ulartangga.js";

export interface UlartanggaSession {
  playerPos: number;
  botPos: number;
}

export interface UlartanggaStats {
  games: number;
  wins: number;
}

export interface UlartanggaTurn {
  player: UlartanggaMove;
  bot: UlartanggaMove | null;
  session: UlartanggaSession;
  finished: boolean;
  won: boolean;
  stats: UlartanggaStats | null;
}

export interface UlartanggaSurrenderResult {
  session: UlartanggaSession;
  stats: UlartanggaStats;
}

type SessionRow = { player_pos: number; bot_pos: number };
type StatsRow = { games: number; wins: number };

function database() {
  const db = getDb();
  if (!db) throw new Error("Penyimpanan Ular Tangga tidak tersedia.");
  return db;
}

function readSession(row: SessionRow): UlartanggaSession {
  return { playerPos: Number(row.player_pos), botPos: Number(row.bot_pos) };
}

function readStats(row: StatsRow | undefined): UlartanggaStats {
  return { games: Number(row?.games ?? 0), wins: Number(row?.wins ?? 0) };
}

export function getUlartanggaSession(platform: string, chatId: string, userId: string): UlartanggaSession | null {
  const row = database().prepare(
    "SELECT player_pos, bot_pos FROM ulartangga_sessions WHERE platform = ? AND chat_id = ? AND user_id = ?",
  ).get(platform, chatId, userId) as SessionRow | undefined;
  return row ? readSession(row) : null;
}

export function startUlartanggaSession(
  platform: string,
  chatId: string,
  userId: string,
  at: number = Date.now(),
): UlartanggaSession {
  const db = database();
  const active = getUlartanggaSession(platform, chatId, userId);
  if (active) return active;
  db.prepare(
    `INSERT INTO ulartangga_sessions (platform, chat_id, user_id, player_pos, bot_pos, updated_at)
     VALUES (?, ?, ?, 0, 0, ?)
     ON CONFLICT(platform, chat_id, user_id) DO NOTHING`,
  ).run(platform, chatId, userId, at);
  return getUlartanggaSession(platform, chatId, userId) ?? { playerPos: 0, botPos: 0 };
}

export function getUlartanggaStats(platform: string, chatId: string, userId: string): UlartanggaStats {
  const row = database().prepare(
    "SELECT games, wins FROM ulartangga_stats WHERE platform = ? AND chat_id = ? AND user_id = ?",
  ).get(platform, chatId, userId) as StatsRow | undefined;
  return readStats(row);
}

function finishUlartanggaSession(
  platform: string,
  chatId: string,
  userId: string,
  won: boolean,
): void {
  const db = database();
  db.prepare(
    "DELETE FROM ulartangga_sessions WHERE platform = ? AND chat_id = ? AND user_id = ?",
  ).run(platform, chatId, userId);
  db.prepare(
    `INSERT INTO ulartangga_stats (platform, chat_id, user_id, games, wins)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(platform, chat_id, user_id) DO UPDATE SET
       games = ulartangga_stats.games + 1,
       wins = ulartangga_stats.wins + excluded.wins`,
  ).run(platform, chatId, userId, won ? 1 : 0);
}

export function playUlartanggaTurn(
  platform: string,
  chatId: string,
  userId: string,
  random: () => number = Math.random,
  at: number = Date.now(),
): UlartanggaTurn | null {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare(
      "SELECT player_pos, bot_pos FROM ulartangga_sessions WHERE platform = ? AND chat_id = ? AND user_id = ?",
    ).get(platform, chatId, userId) as SessionRow | undefined;
    if (!row) {
      db.exec("COMMIT");
      return null;
    }

    const active = readSession(row);
    const player = resolveUlartanggaMove(active.playerPos, rollUlartanggaDie(random));
    const playerWon = player.position === ULARTANGGA_FINISH;
    const bot = playerWon
      ? null
      : resolveUlartanggaMove(active.botPos, rollUlartanggaDie(random));
    const botWon = bot?.position === ULARTANGGA_FINISH;
    const session: UlartanggaSession = {
      playerPos: player.position,
      botPos: bot?.position ?? active.botPos,
    };
    const finished = playerWon || botWon;

    if (finished) {
      finishUlartanggaSession(platform, chatId, userId, playerWon);
    } else {
      db.prepare(
        "UPDATE ulartangga_sessions SET player_pos = ?, bot_pos = ?, updated_at = ? WHERE platform = ? AND chat_id = ? AND user_id = ?",
      ).run(session.playerPos, session.botPos, at, platform, chatId, userId);
    }

    const stats = finished ? getUlartanggaStats(platform, chatId, userId) : null;
    db.exec("COMMIT");
    return { player, bot, session, finished, won: playerWon, stats };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function surrenderUlartanggaSession(
  platform: string,
  chatId: string,
  userId: string,
): UlartanggaSurrenderResult | null {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare(
      "SELECT player_pos, bot_pos FROM ulartangga_sessions WHERE platform = ? AND chat_id = ? AND user_id = ?",
    ).get(platform, chatId, userId) as SessionRow | undefined;
    if (!row) {
      db.exec("COMMIT");
      return null;
    }

    const session = readSession(row);
    finishUlartanggaSession(platform, chatId, userId, false);
    const stats = getUlartanggaStats(platform, chatId, userId);
    db.exec("COMMIT");
    return { session, stats };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function awardUlartanggaWin(input: {
  platform: string;
  chatId: string;
  userId: string;
  displayName: string | null;
  at?: number;
}): Promise<boolean> {
  const db = database();
  const day = tzDateKey(input.at ?? Date.now(), getTimezone());
  db.prepare(
    "DELETE FROM ulartangga_xp_claims WHERE platform = ? AND user_id = ? AND day <> ?",
  ).run(input.platform, input.userId, day);
  const claim = db.prepare(
    "INSERT OR IGNORE INTO ulartangga_xp_claims (platform, user_id, day) VALUES (?, ?, ?)",
  ).run(input.platform, input.userId, day);
  if (Number(claim.changes) === 0) return false;

  const total = await addXp({
    platform: input.platform,
    chatId: input.chatId,
    userId: input.userId,
    displayName: input.displayName,
    amount: 20,
    at: input.at,
  });
  if (total !== null) return true;

  db.prepare(
    "DELETE FROM ulartangga_xp_claims WHERE platform = ? AND user_id = ? AND day = ?",
  ).run(input.platform, input.userId, day);
  return false;
}
