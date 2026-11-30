import type { TypedRefResult } from "../db/upiRefSql";
import { scopedKey } from "../domain/groups";
import type { ParsedTransaction } from "../domain/statementParser";
import type { Classification } from "../domain/taxonomy";
import type { TransactionSource } from "../domain/transactionSource";
import type { ImportedTransaction, TransactionStore } from "./importStatement";
import { pickCopy, type StoredCopy } from "./storedCopies";

// What the database offers the importer's store.
export interface KeyedStore {
  copies(bankKeys: string[]): Promise<Map<string, StoredCopy[]>>; // in every group, deleted rows included
  enrich?(rows: ParsedTransaction[]): Promise<{ updated: number; aiLabelled: ParsedTransaction[] }>; // by stored key
  recategorise?(items: { dedupeKey: string; classification: Classification }[], label: string): Promise<number>; // by stored key
  confirmTyped?(rows: ParsedTransaction[]): Promise<TypedRefResult>; // by bank key: a typed number's key never has a group in front
  insert(rows: ImportedTransaction[], groupId: string, source: TransactionSource): Promise<void>;
}

// Gives the importer a store for one group. The importer keeps working with the bank's own keys. A key stored in ANY group
// counts as already there, so a payment is never in two groups; new rows go into this group under its scoped key. `source` is
// how the rows it inserts came in (a statement import by default, "sms" for the automatic bank SMS route); it is written only
// when a row is first inserted.
export function scopeStore(inner: KeyedStore, groupId: string, source: TransactionSource = "import"): TransactionStore {
  const matching = async (keys: string[], test: (copies: StoredCopy[]) => boolean) =>
    new Set([...(await inner.copies(keys))].filter(([, copies]) => test(copies)).map(([key]) => key));
  const gone = (copies: StoredCopy[]) => copies.every((c) => c.deleted);

  // The stored key of the row each bank key was filled into, for categorising it again (after filling it no longer looks like an SMS entry).
  const enrichedKeys = new Map<string, string>();

  const store: TransactionStore = {
    existingKeys: (keys) => matching(keys, () => true),
    deletedKeys: (keys) => matching(keys, gone),
    declinedKeys: (keys) => matching(keys, (copies) => gone(copies) && copies.some((c) => c.declined)),
    async groupsOf(keys) {
      const found = new Map<string, string>();
      for (const [key, copies] of await inner.copies(keys)) {
        const live = pickCopy(copies.filter((c) => !c.deleted), groupId);
        if (live) found.set(key, live.groupId);
      }
      return found;
    },
    async insert(rows) {
      await inner.insert(
        rows.map((r) => ({ ...r, dedupeKey: scopedKey(groupId, r.dedupeKey) })),
        groupId,
        source,
      );
    },
  };
  if (inner.confirmTyped) store.confirmTyped = inner.confirmTyped.bind(inner);
  if (inner.enrich) {
    const enrich = inner.enrich.bind(inner);
    const smsCopy = (copies: StoredCopy[]) => pickCopy(copies.filter((c) => !c.deleted && c.fromSms), groupId);
    store.smsKeys = (keys) => matching(keys, (copies) => smsCopy(copies) !== undefined);
    store.enrich = async (rows) => {
      const found = await inner.copies(rows.map((r) => r.dedupeKey));
      const original = new Map<string, ParsedTransaction>();
      const stored = rows.flatMap((r) => {
        const copy = smsCopy(found.get(r.dedupeKey) ?? []);
        if (!copy) return [];
        enrichedKeys.set(r.dedupeKey, copy.storedKey);
        original.set(copy.storedKey, r);
        return [{ ...r, dedupeKey: copy.storedKey }];
      });
      const done = await enrich(stored);
      return { updated: done.updated, aiLabelled: done.aiLabelled.map((r) => original.get(r.dedupeKey) ?? r) };
    };
  }
  if (inner.recategorise) {
    const recategorise = inner.recategorise.bind(inner);
    store.recategorise = (items, label) =>
      recategorise(items.map((i) => ({ ...i, dedupeKey: enrichedKeys.get(i.dedupeKey) ?? scopedKey(groupId, i.dedupeKey) })), label);
  }
  return store;
}
