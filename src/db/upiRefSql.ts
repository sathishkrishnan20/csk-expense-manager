// A UPI reference number typed on an entry of the owner's own (domain/upiRef.ts). It is stored as the entry's bank key, the same one a
// statement row or bank SMS gets (`upi:<number>:<D|C>`, never with a group in front), which is what makes an import skip the payment.
// Written against the same small adapter as savingsSql.ts so it runs in Node's SQLite too (tests/db/upiRefSql.test.ts); each function that
// writes is meant to run inside the caller's transaction.
import { upiKey } from "../domain/statementParser";
import type { Direction } from "../domain/taxonomy";
import type { AssetDb as SqlDb } from "./assetSql";

export class UpiRefError extends Error {}

// Gives an entry its number, changes it, or takes it away (null). Does nothing to a row that cannot have a typed one: a statement or SMS row,
// a mutual fund purchase (it has its own key), or a number the bank has already confirmed.
export async function setTypedRef(db: SqlDb, id: string, ref: string | null, direction: Direction): Promise<void> {
  const row = await db.first<{ source: string; dedupe_key: string | null; ref_locked: number }>(
    "SELECT source, dedupe_key, ref_locked FROM transactions WHERE id = ?",
    [id],
  );
  if (!row || row.source !== "manual" || row.ref_locked === 1 || (row.dedupe_key !== null && !row.dedupe_key.startsWith("upi:"))) return;
  const key = ref === null ? null : upiKey(ref, direction);
  if (key !== null) {
    // In any group (an imported key may have a group in front), deleted rows included: a key is used once.
    const taken = await db.first("SELECT 1 AS x FROM transactions WHERE (dedupe_key = ? OR dedupe_key LIKE ?) AND id != ? LIMIT 1", [key, `%|${key}`, id]);
    if (taken) throw new UpiRefError("This UPI reference number is already on another entry (it may be one you deleted).");
  }
  await db.run("UPDATE transactions SET dedupe_key = ?, upi_ref = ? WHERE id = ?", [key, ref, id]);
}

// An entry deleted before the bank ever reported its number gives the number up, so it can be typed on another entry.
export async function releaseTypedRef(db: SqlDb, id: string): Promise<void> {
  await db.run(
    "UPDATE transactions SET dedupe_key = NULL, upi_ref = NULL WHERE id = ? AND source = 'manual' AND ref_locked = 0 AND dedupe_key LIKE 'upi:%'",
    [id],
  );
}

export interface TypedRefRow {
  dedupeKey: string; // the bank's key of a statement row or SMS
  amountPaise: number;
}

export interface TypedRefResult {
  locked: number; // entries the bank has now confirmed
  differs: { dedupeKey: string; entryPaise: number }[]; // the number matches but the amount does not: left unlocked
}

// Called with the rows of a statement or bank SMS that are already in the app: an entry holding a typed number the bank now reports is locked,
// if the amount agrees too.
export async function confirmTypedRefs(db: SqlDb, rows: readonly TypedRefRow[]): Promise<TypedRefResult> {
  const result: TypedRefResult = { locked: 0, differs: [] };
  for (const r of rows) {
    if (!r.dedupeKey.startsWith("upi:")) continue;
    const entry = await db.first<{ id: string; amount_paise: number }>(
      "SELECT id, amount_paise FROM transactions WHERE dedupe_key = ? AND source = 'manual' AND status = 'ACTIVE' AND ref_locked = 0",
      [r.dedupeKey],
    );
    if (!entry) continue;
    if (entry.amount_paise !== r.amountPaise) {
      result.differs.push({ dedupeKey: r.dedupeKey, entryPaise: entry.amount_paise });
      continue;
    }
    await db.run("UPDATE transactions SET ref_locked = 1 WHERE id = ?", [entry.id]);
    result.locked++;
  }
  return result;
}
