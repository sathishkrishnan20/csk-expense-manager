// Statement rows held as possible duplicates (domain/possibleDuplicates.ts). While held, a row has status DELETED, so it is in no list
// or total, and held_for names the entry it looks like; importing treats it as already there.
import type { UnmatchedEntry } from "../domain/possibleDuplicates";
import type { Direction } from "../domain/taxonomy";
import { getDb } from "./database";

// Entries a bank statement cannot recognise: no bank key at all, or a mutual fund purchase's own key.
export async function listUnmatchedEntries(): Promise<UnmatchedEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string; txn_date: string; direction: Direction; amount_paise: number; payment_method: string | null }>(
    `SELECT id, txn_date, direction, amount_paise, payment_method FROM transactions
     WHERE status = 'ACTIVE' AND (dedupe_key IS NULL OR dedupe_key LIKE 'sip|%')
       AND id NOT IN (SELECT held_for FROM transactions WHERE held_for IS NOT NULL)`,
  );
  return rows.map((r) => ({ id: r.id, txnDate: r.txn_date, direction: r.direction, amountPaise: r.amount_paise, paymentMethod: r.payment_method }));
}

export interface HeldSide {
  txnDate: string;
  amountPaise: number;
  payee: string | null;
  description: string | null;
  groupName: string | null;
}

export interface HeldRow extends HeldSide {
  id: string;
  direction: Direction;
  category: string;
  subcategory: string;
  entry: (HeldSide & { deleted: boolean }) | null; // the entry it looks like
}

export async function listHeld(): Promise<HeldRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<Record<string, string | number | null>>(
    `SELECT h.id, h.direction, h.txn_date, h.amount_paise, h.payee, h.description, h.category, h.subcategory, g.name AS group_name,
            e.id AS e_id, e.status AS e_status, e.txn_date AS e_date, e.amount_paise AS e_amount, e.payee AS e_payee,
            e.description AS e_description, eg.name AS e_group
     FROM transactions h
     JOIN expense_groups g ON g.id = h.group_id AND g.status != 'DELETED'
     LEFT JOIN transactions e ON e.id = h.held_for
     LEFT JOIN expense_groups eg ON eg.id = e.group_id
     WHERE h.held_for IS NOT NULL ORDER BY h.txn_date, h.rowid`,
  );
  return rows.map((r) => ({
    id: r.id as string,
    direction: r.direction as Direction,
    txnDate: r.txn_date as string,
    amountPaise: r.amount_paise as number,
    payee: r.payee as string | null,
    description: r.description as string | null,
    category: r.category as string,
    subcategory: r.subcategory as string,
    groupName: r.group_name as string,
    entry: r.e_id
      ? {
          txnDate: r.e_date as string,
          amountPaise: r.e_amount as number,
          payee: r.e_payee as string | null,
          description: r.e_description as string | null,
          groupName: r.e_group as string | null,
          deleted: r.e_status === "DELETED",
        }
      : null,
  }));
}

export async function countHeld(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions h JOIN expense_groups g ON g.id = h.group_id AND g.status != 'DELETED' WHERE h.held_for IS NOT NULL`,
  );
  return row?.n ?? 0;
}

// "Add it": a different payment, so it counts. "Same, don't add": it stays out, and no later import asks about it.
export async function resolveHeld(id: string, add: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    add
      ? "UPDATE transactions SET status = 'ACTIVE', held_for = NULL, updated_at = datetime('now') WHERE id = ? AND held_for IS NOT NULL"
      : "UPDATE transactions SET held_for = NULL, restore_declined = 1, updated_at = datetime('now') WHERE id = ? AND held_for IS NOT NULL",
    [id],
  );
}
