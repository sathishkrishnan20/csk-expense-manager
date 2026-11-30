import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import type { AssetDb } from "../../src/db/assetSql";
import { transactionsTableSql } from "../../src/db/schemaSql";
import { confirmTypedRefs, releaseTypedRef, setTypedRef } from "../../src/db/upiRefSql";
import { importStatement } from "../../src/import/importStatement";
import { scopeStore } from "../../src/import/scopedStore";
import { groupByBankKey } from "../../src/import/storedCopies";
import { cleanUpiRef, upiRefProblem } from "../../src/domain/upiRef";

const adapter = (db: DatabaseSync): AssetDb => ({
  all: async <T>(sql: string, params: (string | number | null)[] = []) => db.prepare(sql).all(...params).map((r) => ({ ...r })) as T[],
  first: async <T>(sql: string, params: (string | number | null)[] = []) => {
    const row = db.prepare(sql).get(...params);
    return (row ? { ...row } : null) as T | null;
  },
  run: async (sql, params = []) => {
    db.prepare(sql).run(...params);
  },
});

const REF = "629618527541";

function setup() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(transactionsTableSql("transactions", false));
  const add = (id: string, over: { source?: string; key?: string | null; direction?: string; amount?: number } = {}) =>
    raw
      .prepare("INSERT INTO transactions (id, dedupe_key, source, txn_date, direction, amount_paise, category, subcategory, classified_by) VALUES (?, ?, ?, '2026-12-01', ?, ?, 'c', 's', 'manual')")
      .run(id, over.key ?? null, over.source ?? "manual", over.direction ?? "credit", over.amount ?? 2500000);
  const row = (id: string) => ({ ...raw.prepare("SELECT dedupe_key, upi_ref, ref_locked, status FROM transactions WHERE id = ?").get(id) }) as { dedupe_key: string | null; upi_ref: string | null; ref_locked: number; status: string };
  return { raw, db: adapter(raw), add, row };
}

test("a pasted number loses its spaces and must be 12 digits", () => {
  assert.equal(cleanUpiRef(" 6296 1852 7541 "), REF);
  assert.equal(upiRefProblem(""), null);
  assert.equal(upiRefProblem(REF), null);
  for (const bad of ["12345", "62961852754a", "6296185275411"]) assert.ok(upiRefProblem(bad));
});

test("a number can be set, changed and removed, and is used once for each direction", async () => {
  const { db, add, row } = setup();
  add("a");
  add("b");
  add("imported", { source: "import", key: "g-trip|upi:111111111111:C" });
  add("fund", { key: "sip|INF|2026-12-01|1|1" });

  await setTypedRef(db, "a", REF, "credit");
  assert.deepEqual([row("a").dedupe_key, row("a").upi_ref], [`upi:${REF}:C`, REF]);
  await assert.rejects(setTypedRef(db, "b", REF, "credit"), /already on another entry/);
  await assert.rejects(setTypedRef(db, "b", "111111111111", "credit"), /already on another entry/); // imported into a group
  await setTypedRef(db, "b", REF, "debit"); // the other side of the same payment, seen on the other account
  assert.equal(row("b").dedupe_key, `upi:${REF}:D`);

  await setTypedRef(db, "a", "222222222222", "credit");
  assert.equal(row("a").dedupe_key, "upi:222222222222:C");
  await setTypedRef(db, "a", null, "credit");
  assert.deepEqual([row("a").dedupe_key, row("a").upi_ref], [null, null]);

  await setTypedRef(db, "imported", REF, "credit"); // not the owner's own: left as it is
  await setTypedRef(db, "fund", REF, "credit");
  assert.deepEqual([row("imported").dedupe_key, row("fund").dedupe_key], ["g-trip|upi:111111111111:C", "sip|INF|2026-12-01|1|1"]);
});

test("the bank reporting the number locks it, but only when the amount agrees; a locked number stays", async () => {
  const { db, add, row } = setup();
  add("a");
  await setTypedRef(db, "a", REF, "credit");
  const key = `upi:${REF}:C`;

  assert.deepEqual(await confirmTypedRefs(db, [{ dedupeKey: key, amountPaise: 2600000 }]), { locked: 0, differs: [{ dedupeKey: key, entryPaise: 2500000 }] });
  assert.equal(row("a").ref_locked, 0);
  assert.deepEqual(await confirmTypedRefs(db, [{ dedupeKey: key, amountPaise: 2500000 }]), { locked: 1, differs: [] });
  assert.equal(row("a").ref_locked, 1);
  assert.deepEqual(await confirmTypedRefs(db, [{ dedupeKey: key, amountPaise: 2500000 }]), { locked: 0, differs: [] });

  await setTypedRef(db, "a", "222222222222", "debit");
  await setTypedRef(db, "a", null, "credit");
  await releaseTypedRef(db, "a");
  assert.equal(row("a").dedupe_key, key);
});

test("deleting an entry the bank has not confirmed gives the number up", async () => {
  const { db, add, row } = setup();
  add("a");
  add("b");
  await setTypedRef(db, "a", REF, "credit");
  await releaseTypedRef(db, "a");
  assert.equal(row("a").dedupe_key, null);
  await setTypedRef(db, "b", REF, "credit");
});

test("a statement with the typed number does not add the payment again and locks it", async () => {
  const { raw, db, add, row } = setup();
  add("a", { direction: "debit", amount: 135500 });
  await setTypedRef(db, "a", REF, "debit");

  const stored = () =>
    (raw.prepare("SELECT id, dedupe_key, status FROM transactions WHERE dedupe_key IS NOT NULL").all() as { id: string; dedupe_key: string; status: string }[]).map((r) => ({
      id: r.id,
      storedKey: r.dedupe_key,
      groupId: "main",
      deleted: r.status === "DELETED",
      declined: false,
      fromSms: false,
    }));
  const inserted: string[] = [];
  const store = scopeStore(
    {
      copies: async (keys) => groupByBankKey(stored(), keys),
      confirmTyped: (rows) => confirmTypedRefs(db, rows),
      insert: async (rows) => void inserted.push(...rows.map((r) => r.dedupeKey)),
    },
    "g-month", // imported into another group than the entry is in
  );
  const summary = await importStatement(`131\t01/12/2026\t01/12/2026\t\tUPI/SATHISH KR/XX20-1@okhdfcb/transfer/AXIS BANK/${REF}/ICI1\t1355.00\t0.00\t2553.65`, {
    store,
    classifierLabel: "m",
    classify: async () => new Map(),
  });

  assert.deepEqual([summary.imported, summary.alreadyStored, summary.refsLocked, summary.amountDiffers.length], [0, 1, 1, 0]);
  assert.deepEqual(inserted, []);
  assert.equal(row("a").ref_locked, 1);
});
