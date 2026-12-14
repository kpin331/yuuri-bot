export const ULARTANGGA_FINISH = 100;

export const ULARTANGGA_LADDERS: Readonly<Record<number, number>> = {
  1: 38,
  4: 14,
  9: 31,
  21: 42,
  28: 84,
  36: 44,
  51: 67,
  71: 91,
  80: 100,
};

export const ULARTANGGA_SNAKES: Readonly<Record<number, number>> = {
  16: 6,
  47: 26,
  49: 11,
  56: 53,
  62: 19,
  64: 60,
  87: 24,
  93: 73,
  95: 75,
  98: 78,
};

export type UlartanggaSpecial = "ladder" | "snake";

export interface UlartanggaMove {
  from: number;
  roll: number;
  landed: number;
  position: number;
  special: UlartanggaSpecial | null;
  blocked: boolean;
}

export function rollUlartanggaDie(random: () => number = Math.random): number {
  const value = random();
  const normalized = Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999999) : 0;
  return 1 + Math.floor(normalized * 6);
}

export function resolveUlartanggaMove(position: number, roll: number): UlartanggaMove {
  const landed = position + roll;
  if (landed > ULARTANGGA_FINISH) {
    return { from: position, roll, landed, position, special: null, blocked: true };
  }

  const ladder = ULARTANGGA_LADDERS[landed];
  if (ladder !== undefined) {
    return { from: position, roll, landed, position: ladder, special: "ladder", blocked: false };
  }

  const snake = ULARTANGGA_SNAKES[landed];
  if (snake !== undefined) {
    return { from: position, roll, landed, position: snake, special: "snake", blocked: false };
  }

  return { from: position, roll, landed, position: landed, special: null, blocked: false };
}

export function formatUlartanggaMove(label: string, move: UlartanggaMove): string {
  const roll = `Dadu ${label} ${move.roll}`;
  if (move.blocked) {
    return `${roll}: ${move.from} + ${move.roll} lewat ${ULARTANGGA_FINISH}, pion tetap di ${move.from}.`;
  }
  if (move.special === "ladder") {
    return `${roll}: ${move.from} ke ${move.landed}, naik tangga ke ${move.position}.`;
  }
  if (move.special === "snake") {
    return `${roll}: ${move.from} ke ${move.landed}, kena ular ke ${move.position}.`;
  }
  return `${roll}: ${move.from} ke ${move.position}.`;
}
