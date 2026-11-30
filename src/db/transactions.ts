import type { SQLiteDatabase } from "expo-sqlite";
import type { ImportedTransaction, TransactionStore } from "../import/importStatement";
import { inferPaymentMethod } from "../domain/statementParser";
import { scopeStore, type KeyedStore } from "../import/scopedStore";
import { groupByBankKey, pickCopy, type StoredCopy } from "../import/storedCopies";
import type { ReclassifyCandidate } from "../import/reclassify";
import type { Classification, Direction } from "../domain/taxonomy";
import { FALLBACK, type Suggestion } from "../domain/masterData";
import type { TransactionSource } from "../domain/transactionSource";
import { RECATEGORISE_ATTEMPTS_USED, UNRESOLVED, aiAttemptOutcome } from "../domain/classificationOutcome";
import { PENDING_AI, fallbackFor } from "../domain/taxonomy";
import { addSuggestions, addUnsuggested } from "../import/suggestionStore";
import type { GroupScope } from "../domain/groupScope";
import { itemKey, itemsBySubcategory, type ChatEntries, type SpendItem } from "../domain/expenseChat";
import { fromSqlite } from "./assetSql";
import { getDb, inTransaction } from "./database";
import { confirmTypedRefs, releaseTypedRef, setTypedRef, type TypedRefResult } from "./upiRefSql";
import { insertGroup, type GroupInput } from "./groups";
import type { OpeningIncome } from "../domain/entryGroup";

export interface TransactionRecord {
  id: string;
  txnDate: string;
  direction: Direction;
  amountPaise: number;
  balancePaise: number | null;
  category: string;
  subcategory: string;
  payee: string | null;
  paymentMethod: string | null;
  description: string | null;
  source: TransactionSource; // how it first came in; never changed (domain/transactionSource.ts)
  classifiedBy: string;
  groupId: string;
  createdGroupId: string | null; // the group this entry was used to create
  createdAt: string; // when it was first inserted (SQLite UTC time)
  upiRef: string | null;
  canTypeRef: boolean; // the owner's own entry, which may be given a UPI reference number (domain/upiRef.ts)
  refLocked: boolean; // the bank has reported that number, so it and Expense/Credit stay as they are
}

export interface TransactionInput {
  createdGroupId?: string | null;
  groupId: string; // which group a new row goes into; an edit never moves a row (moveTransactions does)
  txnDate: string;
  direction: Direction;
  amountPaise: number;
  category: string;
  subcategory: string;
  payee: string;
  paymentMethod: string | null;
  description: string | null;
  // Leave the category to the AI: the row is stored in the fallback category and marked
  // pending, and "Re-classify Uncategorised" labels it later (category/subcategory are ignored).
  categoriseLater?: boolean;
  // With categoriseLater, on an edit: the owner chose "Recategorise with AI", so the AI gets one more attempt only.
  recategorise?: boolean;
  // The typed UPI reference number: a value sets it, null removes it, left out it stays as it is.
  upiRef?: string | null;
}

// What actually gets stored for the category columns and classified_by.
function categoryFor(input: TransactionInput) {
  if (input.categoriseLater) return { ...fallbackFor(input.direction), pending: true };
  return { category: input.category, subcategory: input.subcategory, pending: false };
}

interface Row {
  id: string;
  txn_date: string;
  direction: Direction;
  amount_paise: number;
  balance_paise: number | null;
  category: string;
  subcategory: string;
  payee: string | null;
  payment_method: string | null;
  description: string | null;
  source: TransactionSource;
  classified_by: string;
  group_id: string;
  created_group_id: string | null;
  created_at: string;
  dedupe_key: string | null;
  upi_ref: string | null;
  ref_locked: number;
}

const COLUMNS =
  "id, txn_date, direction, amount_paise, balance_paise, category, subcategory, payee, payment_method, description, source, classified_by, group_id, created_group_id, created_at, dedupe_key, upi_ref, ref_locked";

function toRecord(r: Row): TransactionRecord {
  return {
    id: r.id,
    txnDate: r.txn_date,
    direction: r.direction,
    amountPaise: r.amount_paise,
    balancePaise: r.balance_paise,
    category: r.category,
    subcategory: r.subcategory,
    payee: r.payee,
    paymentMethod: r.payment_method,
    description: r.description,
    source: r.source,
    classifiedBy: r.classified_by,
    groupId: r.group_id,
    createdGroupId: r.created_group_id,
    createdAt: r.created_at,
    upiRef: r.upi_ref,
    canTypeRef: r.source === "manual" && (r.dedupe_key === null || r.dedupe_key.startsWith("upi:")),
    refLocked: r.ref_locked === 1,
  };
}

// One group's transactions, newest first. Soft-deleted rows are never listed or counted.
// "AND group_id IN (...)" for one group, several groups, or nothing for every group (null).
export function scopeSql(scope: string | GroupScope): { sql: string; params: string[] } {
  if (scope === null) return { sql: "", params: [] };
  const ids = typeof scope === "string" ? [scope] : scope;
  if (ids.length === 0) return { sql: "AND 0", params: [] };
  return { sql: `AND group_id IN (${ids.map(() => "?").join(",")})`, params: [...ids] };
}

// One group's, several groups' or every group's transactions (the group filter), newest first.
export async function listTransactions(scope: string | GroupScope, limit?: number): Promise<TransactionRecord[]> {
  const db = await getDb();
  const where = scopeSql(scope);
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM transactions WHERE status = 'ACTIVE' ${where.sql}
     ORDER BY txn_date DESC, created_at DESC, rowid DESC ${limit ? "LIMIT ?" : ""}`,
    limit ? [...where.params, limit] : where.params,
  );
  return rows.map(toRecord);
}

export async function getTransaction(id: string): Promise<TransactionRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<Row>(`SELECT ${COLUMNS} FROM transactions WHERE id = ? AND status = 'ACTIVE'`, [id]);
  return row ? toRecord(row) : null;
}

function newId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function insertManual(db: SQLiteDatabase, input: TransactionInput): Promise<void> {
  const stored = categoryFor(input);
  const id = newId();
  await db.runAsync(
    `INSERT INTO transactions
       (id, source, group_id, created_group_id, txn_date, direction, amount_paise, category, subcategory, payee, payment_method, description, classified_by)
     VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.groupId,
      input.createdGroupId ?? null,
      input.txnDate,
      input.direction,
      input.amountPaise,
      stored.category,
      stored.subcategory,
      input.payee,
      input.paymentMethod,
      input.description,
      stored.pending ? PENDING_AI : "manual",
    ],
  );
  if (input.upiRef) await setTypedRef(fromSqlite(db), id, input.upiRef, input.direction);
}

export async function addTransaction(input: TransactionInput): Promise<void> {
  const db = await getDb();
  await inTransaction(db, (txn) => insertManual(txn, input));
}

// A hand entry that may also create a group: the group (with its optional opening income) and the entry go in together,
// and the entry remembers the group it created.
export interface NewEntry {
  input: TransactionInput;
  group?: GroupInput & { opening: OpeningIncome | null };
}

// Several hand entries at once, all or none (used by Add and Duplicate).
export async function addEntries(entries: NewEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  await inTransaction(db, async (txn) => {
    for (const { input, group } of entries) {
      let createdGroupId: string | null = null;
      if (group) {
        createdGroupId = await insertGroup(txn, group);
        if (group.opening) await insertManual(txn, { ...group.opening, groupId: createdGroupId, categoriseLater: false });
      }
      await insertManual(txn, { ...input, createdGroupId });
    }
  });
}

// Changing the category of an AI-labelled row marks it as the user's own choice,
// so "Re-classify uncategorised" will never overwrite it. Choosing "Categorise later"
// hands the row back to the AI; choosing a category on a waiting row makes it the owner's.
export async function updateTransaction(id: string, input: TransactionInput): Promise<void> {
  const db = await getDb();
  await inTransaction(db, async (txn) => {
    await writeUpdate(txn, id, input);
    if (input.upiRef !== undefined) await setTypedRef(fromSqlite(txn), id, input.upiRef, input.direction);
  });
}

async function writeUpdate(db: SQLiteDatabase, id: string, input: TransactionInput): Promise<void> {
  const stored = categoryFor(input);
  await db.runAsync(
    `UPDATE transactions SET
       txn_date = ?, direction = CASE WHEN ref_locked = 1 THEN direction ELSE ? END, amount_paise = ?,
       classified_by = CASE
         WHEN ? THEN ?
         WHEN classified_by = ? OR category != ? OR subcategory != ? THEN 'manual'
         ELSE classified_by END,
       ai_attempts = CASE WHEN ? THEN ? ELSE ai_attempts END,
       category = ?, subcategory = ?, payee = ?, payment_method = ?, description = ?,
       updated_at = datetime('now')
     WHERE id = ?`,
    [
      input.txnDate,
      input.direction,
      input.amountPaise,
      stored.pending ? 1 : 0,
      PENDING_AI,
      PENDING_AI,
      stored.category,
      stored.subcategory,
      stored.pending && input.recategorise ? 1 : 0,
      RECATEGORISE_ATTEMPTS_USED,
      stored.category,
      stored.subcategory,
      input.payee,
      input.paymentMethod,
      input.description,
      id,
    ],
  );
}

export async function deleteTransaction(id: string): Promise<void> {
  const db = await getDb();
  await inTransaction(db, async (txn) => {
    await releaseTypedRef(fromSqlite(txn), id);
    await txn.runAsync("UPDATE transactions SET status = 'DELETED', updated_at = datetime('now') WHERE id = ?", [id]);
  });
}

export interface Totals {
  incomePaise: number;
  expensePaise: number;
}

export interface DateRange {
  start: string;
  end: string;
}

export async function getTotals(scope: string | GroupScope, range?: DateRange): Promise<Totals> {
  const db = await getDb();
  const where = scopeSql(scope);
  const rows = await db.getAllAsync<{ direction: Direction; total: number }>(
    `SELECT direction, SUM(amount_paise) AS total FROM transactions
     WHERE status = 'ACTIVE' ${where.sql} ${range ? "AND txn_date BETWEEN ? AND ?" : ""}
     GROUP BY direction`,
    range ? [...where.params, range.start, range.end] : where.params,
  );
  const sum = (d: Direction) => rows.find((r) => r.direction === d)?.total ?? 0;
  return { incomePaise: sum("credit"), expensePaise: sum("debit") };
}

export type ExpenseGrouping = "category" | "subcategory" | "payment_method" | "payee";

const GROUP_COLUMNS: Record<ExpenseGrouping, string> = {
  category: "category",
  subcategory: "subcategory",
  payment_method: "payment_method",
  payee: "payee",
};

export interface GroupTotal {
  label: string;
  totalPaise: number;
}

const MAX_GROUPS = 20;

export async function getExpensesBy(scope: string | GroupScope, grouping: ExpenseGrouping, range: DateRange): Promise<GroupTotal[]> {
  const column = GROUP_COLUMNS[grouping];
  const db = await getDb();
  const where = scopeSql(scope);
  const rows = await db.getAllAsync<{ label: string; total: number }>(
    `SELECT COALESCE(NULLIF(TRIM(${column}), ''), 'Not set') AS label, SUM(amount_paise) AS total
     FROM transactions
     WHERE status = 'ACTIVE' ${where.sql} AND direction = 'debit' AND txn_date BETWEEN ? AND ?
     GROUP BY label ORDER BY total DESC`,
    [...where.params, range.start, range.end],
  );
  const groups = rows.map((r) => ({ label: r.label, totalPaise: r.total }));
  if (groups.length <= MAX_GROUPS) return groups;

  // A statement can have hundreds of distinct payees; keep the chart readable.
  const top = groups.slice(0, MAX_GROUPS - 1);
  const rest = groups.slice(MAX_GROUPS - 1).reduce((n, g) => n + g.totalPaise, 0);
  return [...top, { label: "Rest", totalPaise: rest }];
}

// What the "Ask AI" page tells the AI about the spending of a group (or several): totals, where the money went by category and
// subcategory (with what was bought, from the descriptions and UPI notes), by month, and the largest payees. No bank narrations, UPI ids or
// balances.
export interface SpendingSummary {
  incomePaise: number;
  expensePaise: number;
  byCategory: { category: string; subcategory: string; totalPaise: number; count: number; items: SpendItem[] }[];
  months: { month: string; expensePaise: number }[]; // "2026-11", oldest first
  topPayees: { payee: string; totalPaise: number }[]; // "Rest" at the end stands for all the other payees
}

const MAX_SUMMARY_CATEGORIES = 60;
const MAX_SUMMARY_ITEM_ROWS = 800;

export async function getSpendingSummary(scope: string | GroupScope, range: DateRange): Promise<SpendingSummary> {
  const db = await getDb();
  const where = scopeSql(scope);
  const params = [...where.params, range.start, range.end];
  const [totals, categories, months, payees, itemRows] = await Promise.all([
    getTotals(scope, range),
    db.getAllAsync<{ cat: string; sub: string; total: number; n: number }>(
      `SELECT COALESCE(NULLIF(TRIM(category), ''), 'Not set') AS cat, COALESCE(NULLIF(TRIM(subcategory), ''), 'Not set') AS sub,
              SUM(amount_paise) AS total, COUNT(*) AS n
       FROM transactions
       WHERE status = 'ACTIVE' ${where.sql} AND direction = 'debit' AND txn_date BETWEEN ? AND ?
       GROUP BY cat, sub ORDER BY total DESC LIMIT ${MAX_SUMMARY_CATEGORIES}`,
      params,
    ),
    db.getAllAsync<{ month: string; total: number }>(
      `SELECT substr(txn_date, 1, 7) AS month, SUM(amount_paise) AS total
       FROM transactions
       WHERE status = 'ACTIVE' ${where.sql} AND direction = 'debit' AND txn_date BETWEEN ? AND ?
       GROUP BY month ORDER BY month`,
      params,
    ),
    getExpensesBy(scope, "payee", range),
    db.getAllAsync<{ cat: string; sub: string; item: string; total: number; n: number }>(
      `SELECT COALESCE(NULLIF(TRIM(category), ''), 'Not set') AS cat, COALESCE(NULLIF(TRIM(subcategory), ''), 'Not set') AS sub,
              COALESCE(NULLIF(TRIM(description), ''), NULLIF(TRIM(note), '')) AS item, SUM(amount_paise) AS total, COUNT(*) AS n
       FROM transactions
       WHERE status = 'ACTIVE' ${where.sql} AND direction = 'debit' AND txn_date BETWEEN ? AND ?
         AND COALESCE(NULLIF(TRIM(description), ''), NULLIF(TRIM(note), '')) IS NOT NULL
       GROUP BY cat, sub, LOWER(item) ORDER BY total DESC LIMIT ${MAX_SUMMARY_ITEM_ROWS}`,
      params,
    ),
  ]);
  const items = itemsBySubcategory(itemRows.map((r) => ({ category: r.cat, subcategory: r.sub, label: r.item, totalPaise: r.total, count: r.n })));
  return {
    incomePaise: totals.incomePaise,
    expensePaise: totals.expensePaise,
    byCategory: categories.map((r) => ({
      category: r.cat,
      subcategory: r.sub,
      totalPaise: r.total,
      count: r.n,
      items: items.get(itemKey(r.cat, r.sub)) ?? [],
    })),
    months: months.map((r) => ({ month: r.month, expensePaise: r.total })),
    topPayees: payees.map((g) => ({ payee: g.label, totalPaise: g.totalPaise })),
  };
}

// The entries of the groups and period for the Ask AI page, newest first, at most `limit` of them, and how many there are in all.
export async function listChatEntries(scope: string | GroupScope, range: DateRange, limit: number): Promise<ChatEntries & { groupIds: string[] }> {
  const db = await getDb();
  const where = scopeSql(scope);
  const params = [...where.params, range.start, range.end];
  const rows = await db.getAllAsync<{
    txn_date: string;
    direction: Direction;
    amount_paise: number;
    balance_paise: number | null;
    category: string;
    subcategory: string;
    payee: string | null;
    payment_method: string | null;
    description: string | null;
    note: string | null;
    group_id: string;
  }>(
    `SELECT txn_date, direction, amount_paise, balance_paise, category, subcategory, payee, payment_method, description, note, group_id
     FROM transactions
     WHERE status = 'ACTIVE' ${where.sql} AND txn_date BETWEEN ? AND ?
     ORDER BY txn_date DESC, created_at DESC, rowid DESC LIMIT ?`,
    [...params, limit],
  );
  const count = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions WHERE status = 'ACTIVE' ${where.sql} AND txn_date BETWEEN ? AND ?`,
    params,
  );
  return {
    total: count?.n ?? rows.length,
    groupIds: rows.map((r) => r.group_id),
    entries: rows.map((r) => ({
      date: r.txn_date,
      direction: r.direction,
      amountPaise: r.amount_paise,
      category: r.category,
      subcategory: r.subcategory,
      payee: r.payee,
      paymentMethod: r.payment_method,
      description: r.description,
      note: r.note,
      balancePaise: r.balance_paise,
      groupName: null,
    })),
  };
}

const KEY_CHUNK = 500;

// Every stored row of these bank keys, in any group, deleted ones included. Which key a row has is worked out in code
// (import/storedCopies.ts), because a stored key may have a group in front.
async function loadCopies(db: SQLiteDatabase, bankKeys: string[]): Promise<Map<string, StoredCopy[]>> {
  const rows = await db.getAllAsync<{ id: string; dedupe_key: string; group_id: string; status: string; held_for: string | null; restore_declined: number; from_sms: number }>(
    // from_sms: from an import with a UPI reference, but none of what a statement row always has (narration, balance).
    `SELECT id, dedupe_key, group_id, status, held_for, restore_declined,
            (source IN ('import', 'sms') AND balance_paise IS NULL AND COALESCE(narration, '') = '' AND upi_ref IS NOT NULL) AS from_sms
     FROM transactions WHERE dedupe_key IS NOT NULL ORDER BY rowid`,
  );
  return groupByBankKey(
    rows.map((r) => ({
      id: r.id,
      storedKey: r.dedupe_key,
      groupId: r.group_id,
      deleted: r.status === "DELETED" && r.held_for === null,
      declined: r.restore_declined === 1,
      fromSms: r.from_sms === 1,
    })),
    bankKeys,
  );
}

// Puts deleted bank rows back after the owner approved it, into the group the statement was imported into (the row may have been
// deleted from another group, or with its group). Returns how many came back, and the row id of each key the AI may categorise
// again (not the ones whose category the owner chose by hand).
export async function restoreDeleted(bankKeys: string[], groupId: string): Promise<{ restored: number; reclassifiable: Map<string, string> }> {
  const db = await getDb();
  let restored = 0;
  const reclassifiable = new Map<string, string>();
  await inTransaction(db, async (txn) => {
    for (const [bankKey, copies] of await loadCopies(txn, bankKeys)) {
      if (copies.some((c) => !c.deleted)) continue; // it is there already
      const copy = pickCopy(copies, groupId)!;
      const r = await txn.runAsync(
        `UPDATE transactions SET status = 'ACTIVE', group_id = ?, restore_declined = 0, updated_at = datetime('now')
         WHERE id = ? AND status = 'DELETED'`,
        [groupId, copy.id],
      );
      restored += r.changes;
      const row = await txn.getFirstAsync<{ classified_by: string }>("SELECT classified_by FROM transactions WHERE id = ?", [copy.id]);
      if (r.changes > 0 && row && row.classified_by !== "manual") reclassifiable.set(bankKey, copy.id);
    }
  });
  return { restored, reclassifiable };
}

// The owner said no to adding these back: a later import leaves them out without asking.
export async function declineRestore(bankKeys: string[]): Promise<void> {
  const db = await getDb();
  await inTransaction(db, async (txn) => {
    for (const copies of (await loadCopies(txn, bankKeys)).values()) {
      for (const copy of copies) {
        await txn.runAsync("UPDATE transactions SET restore_declined = 1, updated_at = datetime('now') WHERE id = ? AND status = 'DELETED'", [copy.id]);
      }
    }
  });
}

// Moves entries to another open group. The bank key stays as it was, and imports look in every group, so a moved
// entry is not added again.
export async function moveTransactions(ids: string[], groupId: string): Promise<number> {
  const db = await getDb();
  let moved = 0;
  await inTransaction(db, async (txn) => {
    const target = await txn.getFirstAsync<{ id: string }>("SELECT id FROM expense_groups WHERE id = ? AND status = 'ACTIVE'", [groupId]);
    if (!target) throw new Error("That group is not open any more.");
    for (let i = 0; i < ids.length; i += KEY_CHUNK) {
      const chunk = ids.slice(i, i + KEY_CHUNK);
      const r = await txn.runAsync(
        `UPDATE transactions SET group_id = ?, updated_at = datetime('now')
         WHERE status = 'ACTIVE' AND group_id != ? AND id IN (${chunk.map(() => "?").join(",")})`,
        [groupId, groupId, ...chunk],
      );
      moved += r.changes;
    }
  });
  return moved;
}

// Bank rows from a statement. Deleted rows count as stored on purpose. Lookups cover every group (see scopeStore);
// a new row's scoped key is also its id.
const keyedSqliteStore: KeyedStore = {
  async copies(bankKeys) {
    return loadCopies(await getDb(), bankKeys);
  },

  // The statement's details for those entries. The category is not touched here. The payee is replaced only when the SMS's (usually
  // cut short) is the start of the statement's, so a payee the owner typed over stays; the description is filled only when empty.
  // Also says which of them the AI categorised (not the owner), so the importer can categorise those again with the new details.
  async enrich(rows) {
    const db = await getDb();
    let updated = 0;
    const aiLabelled: typeof rows = [];
    await inTransaction(db, async (txn) => {
      for (const r of rows) {
        const before = await txn.getFirstAsync<{ classified_by: string }>(
          "SELECT classified_by FROM transactions WHERE dedupe_key = ? AND status = 'ACTIVE'",
          [r.dedupeKey],
        );
        const result = await txn.runAsync(
          `UPDATE transactions SET
             balance_paise = ?, narration = ?, vpa = ?, note = ?, payee_bank = ?,
             payee = CASE WHEN payee IS NULL OR payee = '' OR instr(lower(?), lower(payee)) = 1 THEN COALESCE(?, payee) ELSE payee END,
             payment_method = COALESCE(payment_method, ?),
             description = CASE WHEN description IS NULL OR description = '' THEN ? ELSE description END,
             updated_at = datetime('now')
           WHERE dedupe_key = ? AND status = 'ACTIVE'`,
          [r.balancePaise, r.narration, r.vpa, r.note, r.payeeBank, r.payee ?? "", r.payee, inferPaymentMethod(r.narration), r.note, r.dedupeKey],
        );
        updated += result.changes;
        if (result.changes > 0 && before && before.classified_by !== "manual") aiLabelled.push(r);
      }
    });
    return { updated, aiLabelled };
  },

  async confirmTyped(rows) {
    const db = await getDb();
    let result: TypedRefResult = { locked: 0, differs: [] };
    await inTransaction(db, async (txn) => {
      result = await confirmTypedRefs(fromSqlite(txn), rows);
    });
    return result;
  },

  // The category the AI gives an entry now that it knows the UPI note. An entry the owner categorised in the meantime is left alone.
  async recategorise(items, label) {
    const db = await getDb();
    let changed = 0;
    await inTransaction(db, async (txn) => {
      for (const { dedupeKey, classification } of items) {
        const result = await txn.runAsync(
          `UPDATE transactions SET category = ?, subcategory = ?, classified_by = ?, updated_at = datetime('now')
           WHERE dedupe_key = ? AND status = 'ACTIVE' AND classified_by != 'manual'`,
          [classification.category, classification.subcategory, label, dedupeKey],
        );
        changed += result.changes;
      }
    });
    return changed;
  },

  async insert(rows: ImportedTransaction[], groupId: string, source: TransactionSource) {
    const db = await getDb();
    const saved: { id: string; suggestion: Suggestion | undefined }[] = [];
    await inTransaction(db, async (txn) => {
      for (const r of rows) {
        // The import is the AI's first attempt at this transaction.
        const outcome = aiAttemptOutcome(0, couldNotPlace(r));
        const inserted = await txn.runAsync(
          `INSERT OR IGNORE INTO transactions
             (id, dedupe_key, group_id, source, status, held_for, txn_date, direction, amount_paise, balance_paise, category, subcategory,
              payee, payment_method, description, narration, vpa, note, payee_bank, upi_ref, classified_by, ai_attempts)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.dedupeKey,
            r.dedupeKey,
            groupId,
            source,
            r.heldFor ? "DELETED" : "ACTIVE",
            r.heldFor ?? null,
            r.txnDate,
            r.direction,
            r.amountPaise,
            r.balancePaise,
            r.category,
            r.subcategory,
            r.payee,
            r.paymentMethod,
            r.description,
            r.narration,
            r.vpa,
            r.note,
            r.payeeBank,
            r.upiRef,
            outcome.unresolved ? UNRESOLVED : r.classifiedBy,
            outcome.attempts,
          ],
        );
        if (inserted.changes > 0 && !r.heldFor) saved.push({ id: r.dedupeKey, suggestion: r.suggestion });
      }
    });
    // Where the AI thinks the rows it could not place belong, for the suggestions screen (memory only).
    addSuggestions(saved);
  },
};

// The importer's store for one group: every row of the file goes into that group.
// `source` is how the rows inserted through this store came in: a statement import by default, "sms" for the automatic bank SMS route.
// `holds` (bank key -> entry id) saves those rows as possible duplicates instead of counting them (db/heldTransactions.ts).
export const createSqliteStore = (groupId: string, source: TransactionSource = "import", holds?: ReadonlyMap<string, string>): TransactionStore => {
  const store = scopeStore(keyedSqliteStore, groupId, source);
  if (!holds || holds.size === 0) return store;
  return { ...store, insert: (rows) => store.insert(rows.map((r) => ({ ...r, heldFor: holds.get(r.dedupeKey) }))) };
};

// The AI answered with the fallback (a debit or a credit); counts as one failed attempt.
const couldNotPlace = (c: Classification): boolean => c.category === FALLBACK.category && c.subcategory === FALLBACK.subcategory;

const CANDIDATE_WHERE = `status = 'ACTIVE' AND classified_by NOT IN ('manual', '${UNRESOLVED}')
  AND (classified_by IN ('${PENDING_AI}', 'migrated') OR (category = ? AND subcategory = ?))`;

// Rows the AI left in the fallback, rows that came from the earlier version of the app, and
// hand entries waiting for the AI ("Categorise later"); never rows the user categorised by hand.
export async function listReclassifyCandidates(): Promise<ReclassifyCandidate[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string;
    direction: Direction;
    amount_paise: number;
    payee: string | null;
    vpa: string | null;
    note: string | null;
    description: string | null;
    narration: string | null;
  }>(
    `SELECT id, direction, amount_paise, payee, vpa, note, description, narration FROM transactions
     WHERE ${CANDIDATE_WHERE} ORDER BY txn_date DESC`,
    [FALLBACK.category, FALLBACK.subcategory],
  );
  return rows.map((r) => ({
    id: r.id,
    direction: r.direction,
    amountPaise: r.amount_paise,
    payee: r.payee,
    vpa: r.vpa,
    note: r.note,
    description: r.description,
    narration: r.narration ?? "",
  }));
}

export async function countReclassifyCandidates(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE ${CANDIDATE_WHERE}`, [
    FALLBACK.category,
    FALLBACK.subcategory,
  ]);
  return row?.n ?? 0;
}

export async function applyClassifications(
  updates: { id: string; classification: Classification }[],
  label: string,
): Promise<void> {
  if (updates.length === 0) return;
  const db = await getDb();
  const updated: { id: string; suggestion: Suggestion | undefined }[] = [];
  const noIdea: string[] = [];
  await inTransaction(db, async (txn) => {
    for (const { id, classification } of updates) {
      const row = await txn.getFirstAsync<{ ai_attempts: number }>(
        "SELECT ai_attempts FROM transactions WHERE id = ? AND classified_by != 'manual'",
        [id],
      );
      if (!row) continue;
      // Each failed answer is an attempt; after MAX_AI_ATTEMPTS the AI stops being asked and the
      // owner is shown the transaction in the "Couldn't categorise" list.
      const outcome = aiAttemptOutcome(row.ai_attempts, couldNotPlace(classification));
      await txn.runAsync(
        `UPDATE transactions SET category = ?, subcategory = ?, classified_by = ?, ai_attempts = ?,
           updated_at = datetime('now')
         WHERE id = ? AND classified_by != 'manual'`,
        [classification.category, classification.subcategory, outcome.unresolved ? UNRESOLVED : label, outcome.attempts, id],
      );
      updated.push({ id, suggestion: classification.suggestion });
      if (couldNotPlace(classification) && !classification.suggestion) noIdea.push(id);
    }
  });
  // Where the AI thinks the entries it could not place belong, and the ones it had no idea for, for the suggestions screen (memory only).
  addSuggestions(updated);
  addUnsuggested(noIdea);
}

// How many transactions the AI gave up on and that wait for the owner; null counts every group.
export async function countUnresolved(groupId: string | null): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions WHERE status = 'ACTIVE' AND classified_by = ? ${groupId ? "AND group_id = ?" : ""}`,
    groupId ? [UNRESOLVED, groupId] : [UNRESOLVED],
  );
  return row?.n ?? 0;
}

// Gives the AI another go at them: they count as waiting again, with fresh attempts.
export async function retryUnresolved(): Promise<number> {
  const db = await getDb();
  const r = await db.runAsync(
    `UPDATE transactions SET classified_by = ?, ai_attempts = 0, updated_at = datetime('now')
     WHERE status = 'ACTIVE' AND classified_by = ?`,
    [PENDING_AI, UNRESOLVED],
  );
  return r.changes;
}
