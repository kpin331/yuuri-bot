import { addWalletMoney, exchangePoints, getWallet, isBalanceFrozen, transferBank, transferWallet, MIN_TRANSACTION, MAX_TRANSACTION } from "./casino-storage.js";
import { borrowLoan, getActiveLoans, MAX_ACTIVE_LOANS, MAX_LOAN_AMOUNT, repayAllLoans, repayLoan, reconcileBalanceFreeze, totalDebt } from "./loans.js";

const money = (amount: number): string => `Rp${amount.toLocaleString("id-ID")}`;
const transactionRange = (max = MAX_TRANSACTION) => `Jumlah transaksi harus berupa Rupiah bulat antara ${money(MIN_TRANSACTION)} dan ${money(max)}.`;
const bankTransactionRange = `Jumlah transaksi minimal ${money(MIN_TRANSACTION)}, tanpa batas maksimum.`;
const packages = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];

const MONEY_SUFFIXES: Record<string, number> = {
  k: 1_000,
  rb: 1_000,
  ribu: 1_000,
  jt: 1_000_000,
  juta: 1_000_000,
  m: 1_000_000_000,
  miliar: 1_000_000_000,
  milyar: 1_000_000_000,
  t: 1_000_000_000_000,
  triliun: 1_000_000_000_000,
  trilyun: 1_000_000_000_000,
};

// Scales "1,5jt" without float drift: comma is the decimal separator and dots
// already stripped from the integer part.
function scaleAmount(numberText: string, multiplier: number): number | null {
  const [intPart = "0", fracPart = ""] = numberText.split(",");
  if (!/^\d+$/.test(intPart) || (fracPart !== "" && !/^\d+$/.test(fracPart))) return null;
  const numerator = BigInt(`${intPart}${fracPart}`) * BigInt(multiplier);
  const denominator = 10n ** BigInt(fracPart.length);
  if (numerator % denominator !== 0n) return null;
  const amount = numerator / denominator;
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

// Accepts plain Rupiah ("100000", "100.000") and short forms ("100K", "100rb",
// "1,5jt", "2 miliar"). Comma is only a decimal separator when a suffix is
// present.
export function parseMoneyAmount(raw: string): number | null {
  const value = raw.trim();
  if (/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) {
    const amount = Number(value.replaceAll(".", ""));
    return Number.isSafeInteger(amount) ? amount : null;
  }
  const match = /^([\d.,]+)\s*([a-zA-Z]+)$/.exec(value);
  if (!match) return null;
  const multiplier = MONEY_SUFFIXES[match[2]!.toLowerCase()];
  if (!multiplier) return null;
  let numberText = match[1]!;
  if (numberText.includes(".")) {
    if (!/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(numberText)) return null;
    numberText = numberText.replaceAll(".", "");
  }
  return scaleAmount(numberText, multiplier);
}

export function exchangePointsMessage(userId: string, args: string, prefix: string, onSuccess?: (amount: number) => void): string {
  const wallet = getWallet(userId);
  if (!wallet) return "Penyimpanan kasino belum siap.";
  const raw = args.trim();
  if (!raw) {
    const options = packages.map((points) => `- ${points} Point = ${money(points * 10_000)}`);
    return [
      "Tukar Point ke saldo wallet",
      ...options,
      `Point kamu: ${wallet.points}`,
      `Pilih jumlah 1 sampai 50 Point: ${prefix}tukar <jumlah>`,
      "Maksimal per penukaran: 50 Point (Rp500.000).",
    ].join("\n");
  }

  const points = parseMoneyAmount(raw);
  if (points === null || points < 1 || points > 50) {
    return `Masukkan jumlah Point 1 sampai 50. Batas penukaran adalah ${money(500_000)} per transaksi.`;
  }
  const result = exchangePoints(userId, points);
  if (!result.ok) {
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.";
    if (result.reason === "insufficient") return `Point tidak cukup. Point kamu: ${wallet.points}.`;
    if (result.reason === "limit") return "Saldo wallet sudah terlalu besar untuk ditambah dengan aman.";
    return "Penyimpanan kasino belum siap.";
  }
  onSuccess?.(points * 10_000);
  return `Berhasil menukar ${points} Point menjadi ${money(points * 10_000)}. Saldo wallet: ${money(result.wallet.balance)}. Sisa Point: ${result.wallet.points}.`;
}

export function bankMessage(userId: string, args: string, prefix: string, onSuccess?: (amount: number) => void): string {
  const wallet = getWallet(userId);
  if (!wallet) return "Penyimpanan kasino belum siap.";
  const parts = args.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return [
      "Bank virtual",
      `Saldo wallet: ${money(wallet.balance)}`,
      `Saldo bank: ${money(wallet.bankBalance)}`,
      `Setor: ${prefix}bank deposit <jumlah>`,
      `Tarik: ${prefix}bank tarik <jumlah>`,
      `Ganti <jumlah> dengan semua atau all untuk seluruh saldo.`,
      bankTransactionRange,
    ].join("\n");
  }
  if (parts.length !== 2 || !/^(deposit|tarik)$/i.test(parts[0] ?? "")) {
    return `Cara pakai: ${prefix}bank deposit <jumlah> atau ${prefix}bank tarik <jumlah>.`;
  }

  const action = parts[0]!.toLowerCase() === "deposit" ? "deposit" : "withdraw";
  const amountText = parts.slice(1).join(" ");
  let amount: number | null;
  if (/^(semua|all)$/i.test(amountText)) {
    amount = action === "deposit" ? wallet.balance : wallet.bankBalance;
    if (amount <= 0) {
      return action === "deposit"
        ? "Saldo wallet kosong, tidak ada yang bisa disetor."
        : "Saldo bank kosong, tidak ada yang bisa ditarik.";
    }
    if (amount < MIN_TRANSACTION) {
      const source = action === "deposit" ? "wallet" : "bank";
      return `Saldo ${source} ${money(amount)} di bawah minimal transaksi ${money(MIN_TRANSACTION)}.`;
    }
  } else {
    amount = parseMoneyAmount(amountText);
  }
  if (amount === null || amount < 1) return "Jumlah harus berupa Rupiah bulat yang lebih dari nol.";
  const result = transferBank(userId, action, amount);
  if (!result.ok) {
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman lewat pinjam bayar <jumlah>.";
    if (result.reason === "insufficient") {
      return action === "deposit"
        ? `⚠️ Saldo wallet tidak cukup. Saldo wallet: ${money(wallet.balance)}.`
        : `⚠️ Saldo bank tidak cukup. Saldo bank: ${money(wallet.bankBalance)}.`;
    }
    if (result.reason === "invalid") return bankTransactionRange;
    if (result.reason === "limit") return "Transaksi melewati batas angka yang aman.";
    return "Penyimpanan kasino belum siap.";
  }
  const actionText = action === "deposit" ? "disetor ke bank" : "ditarik dari bank";
  onSuccess?.(amount);
  return `Berhasil ${actionText} ${money(amount)}. Saldo wallet: ${money(result.wallet.balance)}. Saldo bank: ${money(result.wallet.bankBalance)}.`;
}

export function transferMessage(senderId: string, recipientId: string, amount: number, onSuccess?: (amount: number) => void): string {
  const result = transferWallet(senderId, recipientId, amount);
  if (!result.ok) {
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena ada pinjaman jatuh tempo. Lunasi pinjaman terlebih dahulu.";
    if (result.reason === "insufficient") return "⚠️ Saldo wallet tidak cukup untuk transfer ini.";
    if (result.reason === "invalid") return senderId === recipientId ? "Target transfer tidak boleh sama dengan pengirim." : transactionRange();
    if (result.reason === "limit") return "Transfer melewati batas angka yang aman.";
    return "Penyimpanan kasino belum siap.";
  }
  onSuccess?.(amount);
  return `Transfer ${money(amount)} berhasil. Saldo kamu: ${money(result.sender.balance)}.`;
}

export function addMoneyMessage(userId: string, amount: number, onSuccess?: (amount: number) => void): string {
  const result = addWalletMoney(userId, amount);
  if (!result.ok) {
    if (result.reason === "invalid") return transactionRange();
    if (result.reason === "limit") return "Saldo melewati batas angka yang aman.";
    return "Penyimpanan kasino belum siap.";
  }
  onSuccess?.(amount);
  return `Berhasil menambahkan ${money(amount)}. Saldo wallet penerima: ${money(result.wallet.balance)}.`;
}

export function loanMessage(platform: string, userId: string, args: string, prefix: string, at: number = Date.now(), onSuccess?: (amount: number) => void): string {
  const parts = args.trim().split(/\s+/).filter(Boolean);
  const wallet = getWallet(userId);
  if (!wallet) return "Penyimpanan kasino belum siap.";

  if (parts.length === 0) {
    const loans = getActiveLoans(platform, userId);
    const debt = totalDebt(platform, userId);
    const lines = ["Pinjaman virtual", `Saldo wallet: ${money(wallet.balance)}`, `Total hutang: ${money(debt)}`];
    if (isBalanceFrozen(userId)) lines.push("Saldo dibekukan sampai hutang jatuh tempo dilunasi.");
    if (loans.length) lines.push(`Pinjaman aktif: ${loans.length}/${MAX_ACTIVE_LOANS}`);
    lines.push(`Pinjam: ${prefix}pinjam <jumlah> (maks. ${money(MAX_LOAN_AMOUNT)}, bunga flat 10%)`);
    lines.push(`Bayar: ${prefix}pinjam bayar <jumlah>`);
    lines.push(`Lunasi semua: ${prefix}lunas`);
    return lines.join("\n");
  }

  if (/^bayar$/i.test(parts[0] ?? "")) {
    if (parts.length !== 2) return `Cara pakai: ${prefix}pinjam bayar <jumlah>.`;
    const amount = parseMoneyAmount(parts[1] ?? "");
    if (amount === null || amount < 1) return "Jumlah pembayaran harus berupa Rupiah bulat yang lebih dari nol.";
    const result = repayLoan(platform, userId, amount, at);
    if (!result.ok) {
      if (result.reason === "insufficient") return `⚠️ Saldo wallet tidak cukup. Saldo: ${money(wallet.balance)}.`;
      if (result.reason === "invalid") return `Jumlah melebihi total hutang (${money(totalDebt(platform, userId))}) atau tidak ada pinjaman aktif.`;
      return "Pelunasan gagal. Periksa jumlah lalu coba lagi.";
    }
    const remaining = totalDebt(platform, userId);
    onSuccess?.(amount);
    return `Pembayaran ${money(amount)} berhasil. Sisa hutang: ${money(remaining)}. Saldo wallet: ${money(result.walletBalance)}.${result.frozen ? " Saldo tetap dibekukan karena masih ada pinjaman jatuh tempo." : remaining === 0 ? " Semua pinjaman lunas; saldo tidak lagi dibekukan." : ""}`;
  }

  if (parts.length !== 1) return `Cara pakai: ${prefix}pinjam <jumlah> atau ${prefix}pinjam bayar <jumlah>.`;
  const amount = parseMoneyAmount(parts[0] ?? "");
  if (amount === null || amount < 1 || amount > MAX_LOAN_AMOUNT) return `Jumlah pinjaman harus 1 sampai ${money(MAX_LOAN_AMOUNT)}.`;
  const result = borrowLoan(platform, userId, amount, at);
  if (!result.ok) {
    if (result.reason === "frozen") return "Saldo wallet dibekukan karena pinjaman jatuh tempo. Lunasi hutang terlebih dahulu.";
    if (result.reason === "limit") return `Maksimal ${MAX_ACTIVE_LOANS} pinjaman aktif dan ${money(MAX_LOAN_AMOUNT)} per pinjaman.`;
    return "Pinjaman tidak dapat dibuat. Coba lagi nanti.";
  }
  const loan = result.createdLoan;
  const repay = loan?.remaining ?? amount + Math.ceil(amount / 10);
  const minutes = loan ? Math.round((loan.dueAt - at) / 60_000) : 30;
  onSuccess?.(amount);
  return `Pinjaman ${money(amount)} berhasil. Bunga 10%: total pelunasan ${money(repay)}. Jatuh tempo sekitar ${minutes} menit. Saldo wallet: ${money(result.walletBalance)}.`;
}

export function payOffAllLoansMessage(platform: string, userId: string, at: number = Date.now(), onSuccess?: (amount: number) => void): string {
  const wallet = getWallet(userId);
  if (!wallet) return "Penyimpanan kasino belum siap.";
  const wasFrozen = isBalanceFrozen(userId);
  const frozen = reconcileBalanceFreeze(userId, at);
  const debt = totalDebt(platform, userId);
  if (debt === 0) {
    if (wasFrozen && !frozen) return "Tidak ada pinjaman aktif atau tunggakan. Status beku wallet sudah dipulihkan.";
    if (frozen) return "Tidak ada pinjaman aktif di platform ini. Saldo masih dibekukan karena ada pinjaman jatuh tempo lainnya.";
    return "Kamu tidak memiliki pinjaman aktif di platform ini.";
  }

  const result = repayAllLoans(platform, userId, at);
  if (!result.ok) {
    if (result.reason === "insufficient") {
      return `⚠️ Saldo wallet tidak cukup untuk melunasi ${money(debt)}. Saldo: ${money(wallet.balance)}. Kamu bisa membayar sebagian dengan pinjam bayar <jumlah>.`;
    }
    return "Pelunasan gagal. Periksa saldo lalu coba lagi.";
  }
  onSuccess?.(debt);
  const remaining = totalDebt(platform, userId);
  if (result.frozen) {
    return `Pinjaman di platform ini sudah dilunasi (${money(debt)}). Saldo masih dibekukan karena ada pinjaman jatuh tempo lainnya. Saldo wallet: ${money(result.walletBalance)}.`;
  }
  if (remaining > 0) {
    return `Pembayaran ${money(debt)} berhasil. Sisa pinjaman di platform ini: ${money(remaining)}. Saldo wallet: ${money(result.walletBalance)}.`;
  }
  return `Semua pinjaman di platform ini lunas. Dibayar ${money(debt)}. Saldo wallet: ${money(result.walletBalance)}. Saldo tidak lagi dibekukan.`;
}
