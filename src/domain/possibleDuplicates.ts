// An entry typed by hand, made by the monthly template, duplicated or added for a mutual fund purchase has no bank number, so a
// statement cannot recognise it. When a statement that is imported by itself (from email) brings a row that looks like such an entry,
// the row is held for the owner instead of being counted twice.

export interface UnmatchedEntry {
  id: string;
  txnDate: string;
  direction: "debit" | "credit";
  amountPaise: number;
  paymentMethod: string | null;
}

export interface StatementRow {
  dedupeKey: string;
  txnDate: string;
  direction: "debit" | "credit";
  amountPaise: number;
}

export const DUPLICATE_WINDOW_DAYS = 3;

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

// Which rows (by bank key) look like which entry: same direction and amount, a few days apart at most. Each entry is matched to one
// row only, the closest dates first. A cash entry cannot be a line on a bank statement.
export function findPossibleDuplicates(rows: readonly StatementRow[], entries: readonly UnmatchedEntry[]): Map<string, string> {
  const pairs = rows.flatMap((row) =>
    entries
      .filter((e) => e.direction === row.direction && e.amountPaise === row.amountPaise && e.paymentMethod !== "Cash")
      .map((e) => ({ key: row.dedupeKey, id: e.id, apart: Math.abs(day(e.txnDate) - day(row.txnDate)) }))
      .filter((p) => p.apart <= DUPLICATE_WINDOW_DAYS),
  );
  const held = new Map<string, string>();
  const used = new Set<string>();
  for (const p of pairs.sort((a, b) => a.apart - b.apart)) {
    if (held.has(p.key) || used.has(p.id)) continue;
    held.set(p.key, p.id);
    used.add(p.id);
  }
  return held;
}
