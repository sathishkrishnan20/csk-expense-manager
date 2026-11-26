import { test } from "node:test";
import assert from "node:assert/strict";
import { importStatement, type ImportDeps, type ImportedTransaction } from "../../src/import/importStatement";
import { scopeStore, type KeyedStore } from "../../src/import/scopedStore";
import { groupByBankKey } from "../../src/import/storedCopies";

const STATEMENT = [
  "131\t23/10/2026\t23/10/2026\t\tUPI/SATHISH KR/XX20-1@okhdfcb/for dresse/AXIS BANK/629618527541/ICI1\t1355.00\t0.00\t2553.65",
  "134\t25/10/2026\t25/10/2026\t\tNEFT-REFUND-SHOP\t0.00\t500.00\t2699.65",
].join("\n");

// What the SQLite store does, in memory: rows by stored key, each remembering its group.
class MemoryKeyedStore implements KeyedStore {
  rows = new Map<string, { row: ImportedTransaction; groupId: string }>();
  deleted = new Set<string>();
  declined = new Set<string>();
  async copies(bankKeys: string[]) {
    const all = [...this.rows].map(([storedKey, { groupId }]) => ({
      id: storedKey, storedKey, groupId, deleted: this.deleted.has(storedKey), declined: this.declined.has(storedKey), fromSms: false,
    }));
    return groupByBankKey(all, bankKeys);
  }
  async insert(rows: ImportedTransaction[], groupId: string) {
    for (const row of rows) this.rows.set(row.dedupeKey, { row, groupId });
  }
}

const deps = (store: ImportDeps["store"]): ImportDeps => ({
  store,
  classifierLabel: "test-model",
  classify: async (rows) => new Map(rows.map((_, i) => [i, { category: "Food", subcategory: "Restaurant" }])),
});

test("a statement already imported into one group is skipped everywhere else, saying where it is", async () => {
  const inner = new MemoryKeyedStore();
  const group = await importStatement(STATEMENT, deps(scopeStore(inner, "g-x")));
  assert.equal(group.imported, 2);
  assert.deepEqual([...inner.rows.keys()].sort(), ["g-x|row:2026-10-25|C|50000|269965|neft-refund-shop", "g-x|upi:629618527541:D"]);

  for (const other of ["main", "g-y", "g-x"]) {
    const again = await importStatement(STATEMENT, deps(scopeStore(inner, other)));
    assert.equal(again.imported, 0);
    assert.equal(again.alreadyStored, 2);
    assert.deepEqual(again.alreadyIn, [{ groupId: "g-x", count: 2 }]);
  }
  assert.equal(inner.rows.size, 2);
});

test("a moved row is still recognised, and reported in the group it is in now", async () => {
  const inner = new MemoryKeyedStore();
  await importStatement(STATEMENT, deps(scopeStore(inner, "main")));
  inner.rows.get("upi:629618527541:D")!.groupId = "g-x";

  const again = await importStatement(STATEMENT, deps(scopeStore(inner, "main")));
  assert.equal(again.imported, 0);
  assert.deepEqual(again.alreadyIn.sort((a, b) => a.groupId.localeCompare(b.groupId)), [{ groupId: "g-x", count: 1 }, { groupId: "main", count: 1 }]);
});

test("a deleted row is asked about from any group until the owner says no", async () => {
  const inner = new MemoryKeyedStore();
  await importStatement(STATEMENT, deps(scopeStore(inner, "g-x")));
  inner.deleted.add("g-x|upi:629618527541:D");

  const elsewhere = await importStatement(STATEMENT, deps(scopeStore(inner, "main")));
  assert.deepEqual(elsewhere.deletedEarlier.map((r) => r.dedupeKey), ["upi:629618527541:D"]);
  assert.equal(elsewhere.imported, 0);
  assert.equal(elsewhere.leftOut, 0);

  inner.declined.add("g-x|upi:629618527541:D");
  for (const group of ["main", "g-x"]) {
    const after = await importStatement(STATEMENT, deps(scopeStore(inner, group)));
    assert.deepEqual(after.deletedEarlier, []);
    assert.equal(after.leftOut, 1);
    assert.equal(after.alreadyStored, 1);
    assert.equal(after.imported, 0);
  }
});

test("a payment that is live in one group and deleted in another counts as there", async () => {
  const inner = new MemoryKeyedStore();
  await importStatement(STATEMENT, deps(scopeStore(inner, "main")));
  const kept = inner.rows.get("upi:629618527541:D")!;
  inner.rows.set("g-x|upi:629618527541:D", { row: kept.row, groupId: "g-x" }); // from before a payment was kept once
  inner.deleted.add("g-x|upi:629618527541:D");

  const summary = await importStatement(STATEMENT, deps(scopeStore(inner, "g-x")));
  assert.deepEqual(summary.deletedEarlier, []);
  assert.equal(summary.alreadyStored, 2);
});

test("sms entries are found in whichever group they are, and filled in and categorised by their stored key", async () => {
  const seen: { enriched: string[]; recategorised: string[] } = { enriched: [], recategorised: [] };
  const inner: KeyedStore = {
    copies: async (keys) =>
      groupByBankKey([{ id: "1", storedKey: "g-x|upi:111122223333:D", groupId: "g-y", deleted: false, declined: false, fromSms: true }], keys),
    enrich: async (rows) => {
      seen.enriched = rows.map((r) => r.dedupeKey);
      return { updated: rows.length, aiLabelled: rows };
    },
    recategorise: async (items) => {
      seen.recategorised = items.map((i) => i.dedupeKey);
      return items.length;
    },
    insert: async () => {},
  };
  const row = { dedupeKey: "upi:111122223333:D" } as never;

  const store = scopeStore(inner, "main");
  assert.deepEqual([...(await store.smsKeys!(["upi:111122223333:D"]))], ["upi:111122223333:D"]);
  const done = await store.enrich!([row]);
  assert.equal(done.updated, 1);
  assert.deepEqual(seen.enriched, ["g-x|upi:111122223333:D"]);
  assert.deepEqual(done.aiLabelled.map((r) => r.dedupeKey), ["upi:111122223333:D"]); // back to the bank's own key
  await store.recategorise!([{ dedupeKey: "upi:111122223333:D", classification: { category: "Food", subcategory: "Groceries" } }], "m");
  assert.deepEqual(seen.recategorised, ["g-x|upi:111122223333:D"]);
});

test("rows are inserted with the source the store was made for: a statement by default, or the automatic bank SMS route", async () => {
  const seen: string[] = [];
  const inner: KeyedStore = {
    async copies() {
      return new Map();
    },
    async insert(rows, _groupId, source) {
      seen.push(`${source}:${rows.length}`);
    },
  };
  const row = {
    txnDate: "2026-11-03", valueDate: null, direction: "debit" as const, amountPaise: 11500, balancePaise: null, narration: "", payee: "X", vpa: null,
    note: null, payeeBank: null, upiRef: "667321247083", dedupeKey: "upi:667321247083:D", category: "Food", subcategory: "Groceries",
    paymentMethod: "UPI", description: null, classifiedBy: "test", suggestion: undefined,
  };
  await scopeStore(inner, "main").insert([row]);
  await scopeStore(inner, "main", "sms").insert([row]);
  assert.deepEqual(seen, ["import:1", "sms:1"]);
});
