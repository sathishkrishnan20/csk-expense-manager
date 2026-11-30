import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  backupFileName,
  parseBackup,
  serializeBackup,
  type Backup,
  type BackupAsset,
  type BackupJourney,
  type BackupTransaction,
} from "../../src/domain/backup";

const tx = (over: Partial<BackupTransaction> = {}): BackupTransaction => ({
  id: "upi:629618527541:D",
  dedupeKey: "upi:629618527541:D",
  source: "import",
  status: "ACTIVE",
  txnDate: "2026-10-23",
  direction: "debit",
  amountPaise: 135500,
  balancePaise: 255365,
  category: "Personal",
  subcategory: "Clothing",
  payee: "SATHISH KR",
  paymentMethod: "UPI",
  description: "for dresse",
  narration: "UPI/SATHISH KR/XX20-1@okhdfcb/for dresse/AXIS BANK/629618527541/ICI1",
  vpa: "XX20-1@okhdfcb",
  note: "for dresse",
  payeeBank: "AXIS BANK",
  upiRef: "629618527541",
  classifiedBy: "gemini-3.5-flash-lite",
  groupId: "main",
  createdGroupId: null,
  restoreDeclined: false,
  heldFor: null,
  refLocked: false,
  createdAt: "2026-10-25 06:00:00",
  updatedAt: "2026-10-25 06:00:00",
  ...over,
});

const backup = (over: Partial<Backup> = {}): Backup => ({
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  settings: { autoBackup: null, copies: null },
  exportedAt: "2026-10-25T06:00:00.000Z",
  categories: [{ category: "Food", subcategory: "Groceries" }],
  paymentMethods: ["Cash", "UPI"],
  groups: [],
  giftOccasions: [],
  gifts: [],
  assets: [],
  assetOptions: { for: [], item: [] },
  assetExchanges: [],
  journeys: [],
  savings: { months: [], accounts: [], holdings: [] },
  monthTemplate: { groups: [], lines: [], setups: [] },
  transactions: [tx()],
  ...over,
});

test("an earlier JSON backup is still read unchanged", () => {
  const original = backup({
    transactions: [tx(), tx({ id: "m-1", dedupeKey: null, source: "manual", status: "DELETED", balancePaise: null, payee: null })],
  });
  const { backup: read, skipped } = parseBackup(JSON.stringify(original));
  assert.equal(skipped, 0);
  assert.deepEqual(read, original);
});

test("missing optional fields are read as null", () => {
  const sparse = { id: "m-2", source: "manual", status: "ACTIVE", txnDate: "2026-10-25", direction: "debit", amountPaise: 25000, category: "Food", subcategory: "Groceries", classifiedBy: "manual" };
  const { backup: read } = parseBackup(JSON.stringify({ ...backup(), transactions: [sparse] }));
  assert.equal(read.transactions[0].payee, null);
  assert.equal(read.transactions[0].balancePaise, null);
  assert.equal(read.transactions[0].createdAt, null);
});

test("wrong or damaged files are rejected with a clear message", () => {
  assert.throws(() => parseBackup("{ not json"), (e: unknown) => e instanceof BackupError && /not JSON/.test(e.message));
  assert.throws(() => parseBackup("just some text"), /not a CSK Manager backup/);
  assert.throws(() => parseBackup(JSON.stringify({ hello: 1 })), /not a CSK Manager backup/);
  assert.throws(() => parseBackup(JSON.stringify([1, 2])), /not a CSK Manager backup/);
  assert.throws(() => parseBackup(JSON.stringify({ ...backup(), version: 99 })), /newer version/);
  assert.throws(() => parseBackup(JSON.stringify({ ...backup(), transactions: undefined })), /incomplete/);
});

test("bad rows are skipped and counted, good rows are kept", () => {
  const bad = [
    tx({ id: "" }),
    tx({ amountPaise: -5 }),
    tx({ amountPaise: 12.5 }),
    tx({ txnDate: "25/10/2026" }),
    { ...tx(), direction: "sideways" },
    { ...tx(), payee: 42 },
    "just a string",
    null,
  ];
  const text = JSON.stringify({
    ...backup(),
    transactions: [tx({ id: "ok-1" }), ...bad, tx({ id: "ok-2" })],
    categories: [{ category: "Food", subcategory: "Groceries" }, { category: "", subcategory: "x" }, 7],
    paymentMethods: ["Cash", "", 3],
  });
  const { backup: read, skipped } = parseBackup(text);
  assert.deepEqual(read.transactions.map((t) => t.id), ["ok-1", "ok-2"]);
  assert.equal(read.categories.length, 1);
  assert.deepEqual(read.paymentMethods, ["Cash"]);
  assert.equal(skipped, 8 + 2 + 2);
});

test("file name carries the date", () => {
  assert.equal(backupFileName(new Date(2026, 9, 5)), "csk-manager-backup-2026-10-05.csv");
});

// --- CSV -------------------------------------------------------------------------------------

const csvRows = (text: string) => text.replace(/^\uFEFF/, "").split("\r\n");

test("CSV: a backup survives a write and read unchanged", () => {
  const original = backup({
    transactions: [
      tx(),
      tx({ id: "m-1", dedupeKey: null, source: "manual", status: "DELETED", balancePaise: null, payee: null, upiRef: null, vpa: null, narration: null, note: null, payeeBank: null }),
      tx({ id: "m-2", dedupeKey: null, source: "manual", upiRef: null, balancePaise: -50050, payee: 'Ravi, "Stores"', description: "line one", classifiedBy: "pending", category: "Others", subcategory: "Uncategorised" }),
    ],
    categories: [
      { category: "Food", subcategory: "Groceries" },
      { category: "Food", subcategory: "Snacks" },
    ],
    paymentMethods: ["Cash", "UPI", "Credit Card"],
  });
  const { backup: read, skipped } = parseBackup(serializeBackup(original));
  assert.equal(skipped, 0);
  assert.deepEqual(read, { ...original, exportedAt: "" });
});

test("CSV layout: transactions, 5 empty columns, category list, 5 empty columns, payment modes", () => {
  const text = serializeBackup(
    backup({ categories: [{ category: "Food", subcategory: "Groceries" }, { category: "Food", subcategory: "Snacks" }], paymentMethods: ["Cash", "UPI", "Card"] }),
  );
  assert.ok(text.startsWith("\uFEFF"), "UTF-8 BOM for Excel");
  const lines = csvRows(text);
  const header = lines[0].split(",");
  const list = header.indexOf("Category List");
  assert.ok(list > 0);
  assert.deepEqual(header.slice(list - 5, list), ["", "", "", "", ""]);
  assert.equal(header[list + 1], "Subcategory List");
  assert.equal(header[list + 2], "Subcategory Description");
  assert.deepEqual(header.slice(list + 3, list + 8), ["", "", "", "", ""]);
  assert.equal(header[list + 8], "Payment Mode List");
  // then 5 empty columns and the groups block (8 columns), 5 empty columns and the occasions block (4), 5 empty columns and the gifts block (13)
  assert.deepEqual(header.slice(list + 9, list + 14), ["", "", "", "", ""]);
  assert.equal(header[list + 14], "Groups Id");
  assert.deepEqual(header.slice(list + 22, list + 27), ["", "", "", "", ""]);
  assert.equal(header[list + 27], "Occasions Id");
  assert.deepEqual(header.slice(list + 31, list + 36), ["", "", "", "", ""]);
  assert.equal(header[list + 36], "Gifts Id");
  // then 5 empty columns and the assets block (22, the last three being For, Item and Exchange Id), 5 empty columns and the train journeys block (7),
  // then the For list, the Item list and the exchanges block (8), each after 5 empty columns
  assert.deepEqual(header.slice(list + 49, list + 54), ["", "", "", "", ""]);
  assert.equal(header[list + 54], "Assets Id");
  assert.deepEqual(header.slice(list + 73, list + 76), ["Assets For", "Assets Item", "Assets Exchange Id"]);
  assert.deepEqual(header.slice(list + 76, list + 81), ["", "", "", "", ""]);
  assert.equal(header[list + 81], "Journeys Id");
  assert.deepEqual(header.slice(list + 88, list + 90), ["Journeys Booked", "Journeys PNR"]);
  assert.deepEqual(header.slice(list + 90, list + 95), ["", "", "", "", ""]);
  assert.equal(header[list + 95], "Asset For List");
  assert.equal(header[list + 101], "Asset Item List");
  assert.equal(header[list + 107], "Exchanges Id");
  // Version 9: 5 empty columns, then Savings Months (8), 5 empty, Savings Accounts (17), 5 empty, Savings Holdings (12).
  assert.equal(header[list + 115 + 5], "Savings Months Kind");
  assert.equal(header[list + 115 + 5 + 8 + 5], "Savings Accounts Kind");
  assert.equal(header[list + 115 + 5 + 8 + 5 + 17 + 5], "Savings Holdings Kind");
  // Version 10: 5 empty columns, then Template Groups (7), 5 empty, Template Lines (12), 5 empty, Template Setups (4).
  assert.equal(header[list + 115 + 52 + 5], "Template Groups Id");
  assert.equal(header[list + 115 + 52 + 5 + 7 + 5], "Template Lines Id");
  assert.equal(header[list + 115 + 52 + 5 + 7 + 5 + 12 + 5], "Template Setups Month");
  // Version 13: 5 empty columns, then the settings (name, value).
  assert.equal(header[list + 115 + 52 + 38 + 5], "Settings Name");
  assert.equal(header.length, list + 115 + 52 + 38 + 7);
  assert.deepEqual(header.slice(0, 5), ["Date", "Type", "Amount", "Category", "Subcategory"]);

  // 1 transaction but 3 payment modes: later rows have empty transaction cells.
  assert.equal(lines.length, 1 + 3); // header + one row per payment mode
  assert.match(lines[1], /^23-Oct-2026,Debit,1355\.00,Personal,Clothing,SATHISH KR,UPI,for dresse,2553\.65,Active,/);
  assert.match(lines[3], new RegExp(`^,{${list + 8}}Card,{203}$`));
});

test("CSV: text that Excel would run as a formula is protected and restored", () => {
  const evil = tx({ id: "m-9", dedupeKey: null, upiRef: null, payee: "=HYPERLINK(\"http://x\")", description: "-refund", note: "@home" });
  const text = serializeBackup(backup({ transactions: [evil] }));
  assert.match(text, /'=HYPERLINK/);
  assert.match(text, /,'-refund,/);
  const { backup: read } = parseBackup(text);
  assert.equal(read.transactions[0].payee, '=HYPERLINK("http://x")');
  assert.equal(read.transactions[0].description, "-refund");
  assert.equal(read.transactions[0].note, "@home");
});

test("CSV: columns are found by name, and Excel-style dates, amounts and spellings are accepted", () => {
  const csv = [
    "Amount,Date,Payee,Type,Subcategory,Category,Payment Method",
    '"1,250.50",5/10/2026,Milk man,expense,Groceries,Food,Cash',
    "300,05-Oct-26,Salary bonus,Income,Others,Income,",
  ].join("\n");
  const { backup: read, skipped } = parseBackup(csv);
  assert.equal(skipped, 0);
  const [a, b] = read.transactions;
  assert.deepEqual([a.txnDate, a.direction, a.amountPaise, a.paymentMethod, a.source, a.status], ["2026-10-05", "debit", 125050, "Cash", "manual", "ACTIVE"]);
  assert.deepEqual([b.txnDate, b.direction, b.amountPaise, b.paymentMethod], ["2026-10-05", "credit", 30000, null]);
  assert.equal(a.classifiedBy, "manual");
});

test("CSV: a row without an Id gets a stable one, and identical rows stay separate", () => {
  const csv = ["Date,Type,Amount,Category,Subcategory,Payee", "01/10/2026,Debit,20,Food,Snacks,Tea", "01/10/2026,Debit,20,Food,Snacks,Tea"].join("\n");
  const first = parseBackup(csv).backup.transactions.map((t) => t.id);
  const again = parseBackup(csv).backup.transactions.map((t) => t.id);
  assert.deepEqual(first, again);
  assert.equal(new Set(first).size, 2);
  assert.match(first[0], /^x-[0-9a-f]{8}-0$/);
});

test("CSV: an empty category means categorise later", () => {
  const csv = ["Date,Type,Amount,Category,Subcategory,Payee,Description", "01/10/2026,Debit,80,,,Ravi Stores,vegetables", "02/10/2026,Credit,500,,,Anil,"].join("\n");
  const [debit, credit] = parseBackup(csv).backup.transactions;
  assert.deepEqual([debit.category, debit.subcategory, debit.classifiedBy], ["Others", "Uncategorised", "pending"]);
  assert.deepEqual([credit.category, credit.subcategory, credit.classifiedBy], ["Others", "Uncategorised", "pending"]);
});

test("CSV: bad rows are skipped and counted, wrong files rejected", () => {
  const csv = [
    "Date,Type,Amount,Category,Subcategory,Payee,Category List,Subcategory List",
    "01/10/2026,Debit,20,Food,Snacks,ok,Pets,Vet",
    "not a date,Debit,20,Food,Snacks,bad date,,",
    "02/10/2026,Sideways,20,Food,Snacks,bad type,,",
    "02/10/2026,Debit,-5,Food,Snacks,bad amount,,",
    "02/10/2026,Debit,20,Food,,half category,,",
    ",,,,,,Pets,",
    ",,,,,,,",
  ].join("\n");
  const { backup: read, skipped } = parseBackup(csv);
  assert.equal(read.transactions.length, 1);
  assert.deepEqual(read.categories, [{ category: "Pets", subcategory: "Vet" }]);
  assert.equal(skipped, 4 + 1); // four bad transactions and one category without a subcategory

  assert.throws(() => parseBackup("name,age\nAnil,30"), /not a CSK Manager backup/);
  assert.throws(() => parseBackup(""), BackupError);
});

test("CSV: semicolon-separated files (some Excel regions) and a BOM are read", () => {
  const csv = "\uFEFFDate;Type;Amount;Category;Subcategory;Payee\n01/10/2026;Debit;20;Food;Snacks;Tea";
  const { backup: read, skipped } = parseBackup(csv);
  assert.equal(skipped, 0);
  assert.equal(read.transactions[0].payee, "Tea");
});

// --- groups ----------------------------------------------------------------------------------

test("CSV: groups, their dates and status, and each transaction's group survive a write and read", () => {
  const original = backup({
    groups: [
      { id: "main", name: "Main", startDate: null, endDate: null, status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 },
      { id: "g-abc", name: "Ooty trip", startDate: "2026-11-01", endDate: "2026-11-05", status: "CLOSED", parentId: null, pinned: false, heldPaise: 0 },
      { id: "g-def", name: "Bengaluru", startDate: "2026-12-01", endDate: null, status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 },
    ],
    transactions: [tx(), tx({ id: "g-abc|upi:629618527541:D", dedupeKey: "g-abc|upi:629618527541:D", groupId: "g-abc" })],
  });
  const { backup: read, skipped } = parseBackup(serializeBackup(original));
  assert.equal(skipped, 0);
  assert.deepEqual(read, { ...original, exportedAt: "" });
});

test("CSV and JSON: a group's parent and pin survive, and an older file restores groups as separate and unpinned", () => {
  const original = backup({
    groups: [
      { id: "main", name: "Main", startDate: null, endDate: null, status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 },
      { id: "g-nov", name: "Nov Month Expenses", startDate: "2026-11-01", endDate: "2026-11-30", status: "ACTIVE", parentId: "main", pinned: true, heldPaise: 0 },
      { id: "g-day", name: "Day to day", startDate: "2026-11-01", endDate: null, status: "ACTIVE", parentId: "g-nov", pinned: false, heldPaise: 25000000 },
    ],
  });
  assert.deepEqual(parseBackup(serializeBackup(original)).backup.groups, original.groups);
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.groups, original.groups);

  const csv = serializeBackup(original).split("\r\n")[0].split(",");
  assert.ok(csv.includes("Groups Parent Id") && csv.includes("Groups Pinned"));

  // a file made before groups could sit inside groups: no such columns
  const dropped = new Set(["Groups Parent Id", "Groups Pinned", "Groups Held"]);
  const table = serializeBackup(original).split("\r\n").map((line) => line.split(","));
  const keep = table[0].map((h) => !dropped.has(h));
  const old = table.map((cells) => cells.filter((_, i) => keep[i]).join(",")).join("\r\n");
  const restored = parseBackup(old).backup.groups;
  assert.equal(restored.length, 3);
  assert.ok(restored.every((g) => g.parentId === null && g.pinned === false && g.heldPaise === 0));
});

test("JSON: groups round-trip too", () => {
  const original = backup({
    groups: [{ id: "g-abc", name: "Ooty trip", startDate: "2026-11-01", endDate: null, status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 }],
    transactions: [tx({ groupId: "g-abc" })],
  });
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup, original);
});

test("a JSON file written under the old app name (Expense Manager) still restores", () => {
  const old = { format: "expense-manager-backup", version: 1, exportedAt: "", categories: [], paymentMethods: [], transactions: [{ ...tx(), groupId: undefined }] };
  assert.equal(parseBackup(JSON.stringify(old)).backup.transactions.length, 1);
  assert.throws(() => parseBackup(JSON.stringify({ ...old, format: "something-else" })), /not a CSK Manager backup/);
});

test("a version 1 file (no groups, no Group Id) restores everything into Main", () => {
  const v1 = { format: BACKUP_FORMAT, version: 1, exportedAt: "", categories: [], paymentMethods: [], transactions: [{ ...tx(), groupId: undefined }] };
  const { backup: fromJson } = parseBackup(JSON.stringify(v1));
  assert.equal(fromJson.transactions[0].groupId, "main");
  assert.deepEqual(fromJson.groups, []);

  const csv = "Date,Type,Amount,Category,Subcategory\r\n05-Oct-2026,Debit,10.00,Food,Groceries";
  const { backup: fromCsv } = parseBackup(csv);
  assert.equal(fromCsv.transactions[0].groupId, "main");
  assert.deepEqual(fromCsv.groups, []);
});

test("a damaged group row is skipped and counted", () => {
  const csv = serializeBackup(
    backup({ groups: [{ id: "g-abc", name: "Ooty trip", startDate: null, endDate: null, status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 }] }),
  );
  const broken = csv.replace("Ooty trip", "");
  const { backup: read, skipped } = parseBackup(broken);
  assert.deepEqual(read.groups, []);
  assert.equal(skipped, 1);
});

test("the group an entry created survives a CSV and a JSON round trip", () => {
  const original = backup({
    groups: [{ id: "g-abc", name: "Bengaluru", startDate: "2026-10-01", endDate: "2026-10-31", status: "ACTIVE", parentId: null, pinned: false, heldPaise: 0 }],
    transactions: [tx({ id: "m-1", dedupeKey: null, source: "manual", upiRef: null, createdGroupId: "g-abc" })],
  });
  assert.equal(parseBackup(serializeBackup(original)).backup.transactions[0].createdGroupId, "g-abc");
  assert.equal(parseBackup(JSON.stringify(original)).backup.transactions[0].createdGroupId, "g-abc");
});

test("CSV: subcategory descriptions survive a write and read, and a file without them still reads", () => {
  const original = backup({
    categories: [
      { category: "Food & Groceries", subcategory: "Chaats", description: "Dikky poori, Panipoori, roadside food" },
      { category: "Food & Groceries", subcategory: "Snacks" },
      { category: "Others", subcategory: "x", description: "=SUM(A1)" },
    ],
  });
  const text = serializeBackup(original);
  assert.match(text, /'=SUM\(A1\)/); // a description starting like a formula is protected
  const { backup: read, skipped } = parseBackup(text);
  assert.equal(skipped, 0);
  assert.deepEqual(read.categories, original.categories);

  const old = ["Date,Type,Amount,Category,Subcategory,Category List,Subcategory List", ",,,,,Food,Snacks"].join("\n");
  assert.deepEqual(parseBackup(old).backup.categories, [{ category: "Food", subcategory: "Snacks" }]);
});

test("a JSON backup's category description is read and tidied", () => {
  const json = JSON.stringify({
    format: BACKUP_FORMAT,
    version: 2,
    exportedAt: "",
    categories: [{ category: "Food", subcategory: "Snacks", description: "  tea \n and  bakes " }, { category: "Food", subcategory: "Fruits" }],
    paymentMethods: [],
    transactions: [],
  });
  assert.deepEqual(parseBackup(json).backup.categories, [
    { category: "Food", subcategory: "Snacks", description: "tea and bakes" },
    { category: "Food", subcategory: "Fruits" },
  ]);
});

test("gifts: occasions and gifts survive CSV and JSON, in rupees and grams, with the price", () => {
  const original = backup({
    giftOccasions: [
      { id: "go-1", title: "Thishika Hair Offering", occasionDate: "2026-06-10", status: "ACTIVE", createdAt: null, updatedAt: null },
      { id: "go-2", title: "Repaid", occasionDate: "2026-07-01", status: "DELETED", createdAt: null, updatedAt: null },
    ],
    gifts: [
      { id: "gf-1", occasionId: "go-1", name: "Kartheesan", direction: "received", type: "gold", value: 2250, unit: "g", ratePaise: 750000, note: "chain, 22K", status: "ACTIVE", createdAt: null, updatedAt: null },
      { id: "gf-2", occasionId: "go-1", name: "Kannan", direction: "received", type: "cash", value: 100000, unit: "INR", ratePaise: null, note: null, status: "ACTIVE", createdAt: null, updatedAt: null },
      { id: "gf-3", occasionId: "go-1", name: "Nisha", direction: "received", type: "other", value: null, unit: "INR", ratePaise: null, note: "Bangle", status: "ACTIVE", createdAt: null, updatedAt: null },
      { id: "gf-4", occasionId: "go-2", name: "Trikshan", direction: "given", type: "silver", value: 200000, unit: "INR", ratePaise: null, note: null, status: "DELETED", createdAt: null, updatedAt: null },
    ],
  });
  const csv = parseBackup(serializeBackup(original));
  assert.equal(csv.skipped, 0);
  assert.deepEqual(csv.backup.giftOccasions, original.giftOccasions);
  assert.deepEqual(csv.backup.gifts, original.gifts);
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.gifts, original.gifts);

  // readable in Excel: the value is in its own unit, with the unit and the occasion's name beside it
  const rows = csvRows(serializeBackup(original));
  assert.match(rows[1], /,gf-1,go-1,Thishika Hair Offering,Kartheesan,Received,Gold,2\.25,g,7500\.00,"chain, 22K",Active,/);
  assert.match(rows[2], /,gf-2,go-1,Thishika Hair Offering,Kannan,Received,Cash,1000\.00,INR,,,Active,/);
});

test("gifts: a file from before gifts existed restores with none, and damaged gift rows are skipped", () => {
  const old = serializeBackup(backup())
    .split("\r\n")
    .map((line) => line.split(",").slice(0, -143).join(","))
    .join("\r\n");
  const read = parseBackup(old);
  assert.deepEqual(read.backup.gifts, []);
  assert.deepEqual(read.backup.giftOccasions, []);
  assert.equal(read.backup.transactions.length, 1);

  const damaged = backup({
    giftOccasions: [{ id: "go-1", title: "Marriage", occasionDate: "2026-06-10", status: "ACTIVE", createdAt: null, updatedAt: null }],
    gifts: [
      { id: "gf-1", occasionId: "go-1", name: "Ravi", direction: "received", type: "gold", value: 3000, unit: "g", ratePaise: null, note: null, status: "ACTIVE", createdAt: null, updatedAt: null },
    ],
  });
  const text = serializeBackup(damaged).replace(",Received,Gold,3,g,", ",Sideways,Gold,3,g,");
  const result = parseBackup(text);
  assert.equal(result.skipped, 1);
  assert.equal(result.backup.gifts.length, 0);
});

const goldAsset = (over: Partial<BackupAsset> = {}): BackupAsset => ({
  id: "as-1",
  type: "gold",
  forName: null,
  item: "Chain",
  name: "Chain",
  exchangeId: null,
  status: "ACTIVE",
  quantity: 12500,
  unit: "g",
  purityK: 22,
  investedPaise: 7000000,
  acquiredDate: "2025-06-12",
  description: "Gift from Kannaki, Marriage",
  giftId: "gf-1",
  lender: null,
  ticketNo: null,
  pledgedDate: null,
  dueDate: null,
  loanPaise: null,
  pledgeNote: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});

test("assets: gold, land, funds and a pledged piece survive CSV and JSON", () => {
  const original = backup({
    assets: [
      goldAsset(),
      goldAsset({ id: "as-2", name: "Thishi - Bangle", forName: "Thishi", item: "Bangle", quantity: 8000, giftId: null, description: null, lender: "Muthoot", ticketNo: "4521", pledgedDate: "2026-03-10", dueDate: "2027-03-10", loanPaise: 5000000, pledgeNote: "Land advance, part 1" }),
      goldAsset({ id: "as-3", type: "land", name: "Sivakasi plot", item: "Sivakasi plot", quantity: 5000, unit: "cent", purityK: null, investedPaise: null, acquiredDate: null, description: "Survey 123/4", giftId: null }),
      goldAsset({ id: "as-4", type: "mutual_fund", name: "Axis Bluechip", item: "Axis Bluechip", quantity: 482351, unit: "units", purityK: null, investedPaise: 10000000, giftId: null, description: null }),
      goldAsset({ id: "as-5", name: "Old ring", item: "Old ring", status: "SOLD", giftId: null, quantity: null }),
      goldAsset({ id: "as-6", type: "other", name: "NPS", item: "NPS", quantity: null, unit: null, purityK: null, giftId: null, status: "DELETED" }),
    ],
  });
  const csv = parseBackup(serializeBackup(original));
  assert.equal(csv.skipped, 0);
  assert.deepEqual(csv.backup.assets, original.assets);
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.assets, original.assets);

  // readable in Excel: quantity in its own unit, the unit beside it, the pledge on the same row
  const rows = csvRows(serializeBackup(original));
  assert.match(rows[1], /,as-1,gold,Chain,12\.5,g,22,70000\.00,12-Jun-2025,"Gift from Kannaki, Marriage",gf-1,,,,,,,Active,/);
  assert.match(rows[2], /,as-2,gold,Thishi - Bangle,8,g,22,70000\.00,12-Jun-2025,,,Muthoot,4521,10-Mar-2026,10-Mar-2027,50000\.00,"Land advance, part 1",Active,/);
  assert.match(rows[2], /,Thishi,Bangle,\s*,/); // the For and Item columns, then no exchange
});

test("assets: a file from before assets existed restores with none, and damaged asset rows are skipped", () => {
  const old = serializeBackup(backup({ assets: [goldAsset()] }))
    .split("\r\n")
    .map((line) => line.split(",").slice(0, -161).join(","))
    .join("\r\n");
  const read = parseBackup(old);
  assert.deepEqual(read.backup.assets, []);
  assert.equal(read.skipped, 0);

  const text = serializeBackup(backup({ assets: [goldAsset()] })).replace(",as-1,gold,", ",as-1,jewel,");
  const result = parseBackup(text);
  assert.equal(result.skipped, 1);
  assert.equal(result.backup.assets.length, 0);
});

test("assets: only gold keeps a pledge, even if a file says otherwise", () => {
  const land = goldAsset({ id: "as-9", type: "land", unit: "cent", purityK: null, lender: "Bank", loanPaise: 100 });
  const read = parseBackup(JSON.stringify({ ...backup(), assets: [land] })).backup.assets[0];
  assert.deepEqual([read.lender, read.loanPaise], [null, null]);
});

const journey = (over: Partial<BackupJourney> = {}): BackupJourney => ({
  id: "tj-1",
  label: "Chennai to Madurai",
  journeyDate: "2026-12-20",
  booking: "advance",
  alarmTimes: ["07:45", "07:55", "07:58", "08:00"],
  note: null,
  booked: false,
  pnr: null,
  createdAt: "2026-11-02 09:00:00",
  ...over,
});

test("train journeys: every booking, the times and a note survive CSV and JSON", () => {
  const original = backup({
    journeys: [
      journey({ note: "Vaigai, 3A" }),
      journey({ id: "tj-2", label: "Madurai to Chennai", journeyDate: "2026-12-27", booking: "tatkal_ac", alarmTimes: ["09:45", "10:00"], createdAt: null }),
      journey({ id: "tj-3", label: "=Weekend trip", journeyDate: "2027-01-02", booking: "tatkal_non_ac", alarmTimes: ["10:58"] }),
    ],
  });
  const csv = parseBackup(serializeBackup(original));
  assert.equal(csv.skipped, 0);
  assert.deepEqual(csv.backup.journeys, original.journeys);
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.journeys, original.journeys);

  // readable in Excel: the date with a month name, the booking by name, the times in one cell
  const rows = csvRows(serializeBackup(original));
  assert.match(rows[1], /,tj-1,Chennai to Madurai,20-Dec-2026,Advance booking,07:45 07:55 07:58 08:00,"Vaigai, 3A",2026-11-02 09:00:00,*$/); // the blocks after the journeys (lists, exchanges) are empty here
  assert.match(rows[2], /,tj-2,Madurai to Chennai,27-Dec-2026,Tatkal AC,09:45 10:00,,*$/);
});

test("train journeys: a file from before they were included restores with none, and damaged rows are skipped", () => {
  const old = serializeBackup(backup({ journeys: [journey()] }))
    .split("\r\n")
    .map((line) => line.split(",").slice(0, -136).join(","))
    .join("\r\n");
  const read = parseBackup(old);
  assert.deepEqual(read.backup.journeys, []);
  assert.equal(read.skipped, 0);

  const withJson = { ...backup() } as Partial<Backup>;
  delete withJson.journeys;
  assert.deepEqual(parseBackup(JSON.stringify(withJson)).backup.journeys, []);

  const badBooking = parseBackup(serializeBackup(backup({ journeys: [journey()] })).replace("Advance booking", "Rail pass"));
  assert.equal(badBooking.skipped, 1);
  assert.equal(badBooking.backup.journeys.length, 0);
  const badDate = parseBackup(serializeBackup(backup({ journeys: [journey()] })).replace("20-Dec-2026", "soon"));
  assert.equal(badDate.skipped, 1);
});

test("train journeys: times are tidied (valid, once each, in order, at most 8) and may be missing", () => {
  const messy = { ...backup(), journeys: [{ ...journey(), alarmTimes: ["08:00", "7:45", "07:45", "07:45", "25:00"] }, { ...journey(), id: "tj-9", alarmTimes: undefined }] };
  const read = parseBackup(JSON.stringify(messy)).backup.journeys;
  assert.deepEqual(read[0].alarmTimes, ["07:45", "08:00"]);
  assert.deepEqual(read[1].alarmTimes, []);
  const many = { ...backup(), journeys: [{ ...journey(), alarmTimes: ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00", "09:00", "10:00"] }] };
  assert.equal(parseBackup(JSON.stringify(many)).backup.journeys[0].alarmTimes.length, 8);
});

test("the source of an entry survives a backup, and a Source in a file is read as written", () => {
  const original = backup({
    transactions: [
      tx({ id: "s-1", dedupeKey: "upi:667321247083:D", source: "sms" }),
      tx({ id: "i-1", dedupeKey: "upi:111111111111:D", source: "import" }),
      tx({ id: "m-1", dedupeKey: null, source: "manual", upiRef: null }),
    ],
  });
  const text = serializeBackup(original);
  assert.match(text, /,Sms,/);
  const { backup: read, skipped } = parseBackup(text);
  assert.equal(skipped, 0);
  assert.deepEqual(read.transactions.map((t) => [t.id, t.source]), [["s-1", "sms"], ["i-1", "import"], ["m-1", "manual"]]);

  // A file edited by hand: an unknown word is read as manual, never as a source the app does not have.
  const edited = text.replace(",Sms,", ",Whatever,");
  assert.equal(parseBackup(edited).backup.transactions[0].source, "manual");
  assert.equal(BACKUP_VERSION, 14);
});

// ---- For, Item, the two lists and exchanges (version 7)

test("assets: For, Item and the exchange link, the two lists and the exchanges survive CSV and JSON", () => {
  const original = backup({
    assets: [
      goldAsset({ id: "as-1", name: "Thishi - Chain", forName: "Thishi", item: "Chain", status: "SOLD", exchangeId: "ax-1" }),
      goldAsset({ id: "as-2", name: "Thishi - Long chain", forName: "Thishi", item: "Long chain", exchangeId: "ax-1", giftId: null }),
    ],
    assetOptions: { for: ["Thishi", "Thika"], item: ["Chain", "Long chain", "Ring"] },
    assetExchanges: [
      { id: "ax-1", exchangeDate: "2026-11-05", shop: "Joyalukkas, Madurai", extraPaise: 250000, note: "Making charges", status: "ACTIVE", createdAt: "2026-11-05 10:00:00", updatedAt: "2026-11-05 10:00:00" },
      { id: "ax-2", exchangeDate: "2026-12-01", shop: null, extraPaise: null, note: null, status: "DELETED", createdAt: null, updatedAt: null },
    ],
  });
  const csv = parseBackup(serializeBackup(original));
  assert.deepEqual(csv.backup.assets, original.assets);
  assert.deepEqual(csv.backup.assetOptions, original.assetOptions);
  assert.deepEqual(csv.backup.assetExchanges, original.assetExchanges);
  assert.equal(csv.skipped, 0);
  const json = parseBackup(JSON.stringify(original));
  assert.deepEqual(json.backup.assets, original.assets);
  assert.deepEqual(json.backup.assetOptions, original.assetOptions);
  assert.deepEqual(json.backup.assetExchanges, original.assetExchanges);
});

test("a file made before For and Item has each name split, and the lists are made from the pieces", () => {
  const names = ["Thishi - Bangles", "Thishi Ear Ring", "Thika - Bangle", "Anklet"];
  const legacy = backup({ assets: names.map((name, i) => goldAsset({ id: `as-${i}`, name, forName: null, item: null, giftId: null })) });
  // the For, Item and Exchange columns are not in such a file at all
  const stripped = serializeBackup(legacy)
    .replace(/Assets For,Assets Item,Assets Exchange Id/, "");
  for (const text of [serializeBackup(legacy), stripped, JSON.stringify(legacy)]) {
    const read = parseBackup(text).backup;
    assert.deepEqual(read.assets.map((a) => [a.forName, a.item, a.name]), [
      ["Thishi", "Bangles", "Thishi - Bangles"],
      ["Thishi", "Ear Ring", "Thishi - Ear Ring"],
      ["Thika", "Bangle", "Thika - Bangle"],
      [null, "Anklet", "Anklet"],
    ]);
    assert.deepEqual(read.assetOptions, { for: ["Thishi", "Thika"], item: ["Bangles", "Ear Ring", "Bangle", "Anklet"] });
    assert.deepEqual(read.assetExchanges, []);
  }
});

test("a piece that already has a For or an Item is not split again, and a damaged exchange is skipped", () => {
  const kept = backup({ assets: [goldAsset({ id: "as-1", name: "Thishi - Bangles", forName: null, item: "Thishi - Bangles" })] });
  assert.deepEqual(parseBackup(serializeBackup(kept)).backup.assets.map((a) => [a.forName, a.item]), [[null, "Thishi - Bangles"]]);
  const bad = parseBackup(JSON.stringify({ ...backup(), assetExchanges: [{ id: "ax-1", exchangeDate: "soon" }, { id: "ax-2", exchangeDate: "2026-11-05", extraPaise: -5 }] }));
  assert.equal(bad.skipped, 2);
  assert.deepEqual(bad.backup.assetExchanges, []);
});

test("train journeys: Booked and the PNR survive CSV and JSON, and a file without them restores every journey as not booked", () => {
  const original = backup({
    journeys: [
      journey({ id: "tj-1", booked: true, pnr: "4521398760" }),
      journey({ id: "tj-2", label: "Booked, no PNR", booked: true, pnr: null }),
      journey({ id: "tj-3", label: "Still to book" }),
    ],
  });
  const csv = parseBackup(serializeBackup(original));
  assert.deepEqual(csv.backup.journeys, original.journeys);
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.journeys, original.journeys);
  assert.equal(csv.skipped, 0);

  // an older file: neither column is there
  const older = serializeBackup(original).replace(/Journeys Booked,Journeys PNR/, "");
  assert.ok(parseBackup(older).backup.journeys.every((j) => !j.booked && j.pnr === null));
  const legacyJson = JSON.parse(JSON.stringify(original));
  for (const j of legacyJson.journeys) {
    delete j.booked;
    delete j.pnr;
  }
  assert.ok(parseBackup(JSON.stringify(legacyJson)).backup.journeys.every((j) => !j.booked && j.pnr === null));
});

test("train journeys: a PNR that is not 10 digits is dropped, and only a booked journey keeps one", () => {
  const read = (over: object) => parseBackup(JSON.stringify({ ...backup(), journeys: [{ ...journey(), ...over }] })).backup.journeys[0];
  assert.equal(read({ booked: true, pnr: "12345" }).pnr, null);
  assert.equal(read({ booked: true, pnr: "452-139 8760" }).pnr, "4521398760");
  assert.equal(read({ booked: false, pnr: "4521398760" }).pnr, null);
});

// ---- Savings (version 9)

const savingsSample = (): Backup["savings"] => ({
  months: [
    { kind: "mf", account: "", month: "2026-10", ownPaise: 4100000, employerPaise: 0, pensionPaise: 0, source: "statement", creditedDate: null },
    { kind: "nps", account: "123456789012", month: "2026-09", ownPaise: 0, employerPaise: 1886000, pensionPaise: 0, source: "statement", creditedDate: "2026-10-05" },
    { kind: "pf", account: "ABCDE12345670000012345", month: "2026-11", ownPaise: 2263200, employerPaise: 2263200, pensionPaise: 0, source: "estimate", creditedDate: null },
  ],
  accounts: [
    {
      kind: "pf", account: "ABCDE12345670000012345", label: "ABCDE1234567000", status: "ACTIVE", asOf: "2026-11-13", fy: 2026, valuePaise: null, investedPaise: null, xirr: null,
      ownPaise: 23544200, employerPaise: 23544200, pensionPaise: 0, autoAdd: true, autoFrom: "2026-10", estOwnPaise: 2263200, estEmployerPaise: 2263200, estPensionPaise: 0,
    },
    {
      kind: "nps", account: "123456789012", label: "NPS Tier I", status: "ACTIVE", asOf: "2026-11-13", fy: null, valuePaise: 41241429, investedPaise: 39117839, xirr: "5.24",
      ownPaise: null, employerPaise: null, pensionPaise: null, autoAdd: false, autoFrom: null, estOwnPaise: 0, estEmployerPaise: 0, estPensionPaise: 0,
    },
  ],
  holdings: [
    { kind: "mf", account: "910157128972/0", code: "INF846K01131", name: "Axis ELSS- Tax Saver Fund", unitsE4: 38226150, navE4: 937131, valuePaise: 35822910, investedPaise: 31200000, asOf: "2026-10-31", navDate: "2026-10-31", liveNavE4: 950000, liveNavDate: "2026-11-12" },
    { kind: "nps", account: "123456789012", code: "TEST SCHEME E - TIER I POP", name: "TEST SCHEME E - TIER I POP", unitsE4: 40687055, navE4: 768979, valuePaise: 31287490, investedPaise: null, asOf: "2026-11-13", navDate: "2026-11-12", liveNavE4: null, liveNavDate: null },
  ],
});

test("savings: months, accounts and holdings survive a CSV round trip and a JSON round trip", () => {
  const original = backup({ savings: savingsSample() });
  const csv = parseBackup(serializeBackup(original));
  assert.equal(csv.skipped, 0);
  assert.deepEqual(csv.backup.savings, original.savings);
  const json = parseBackup(JSON.stringify(original));
  assert.equal(json.skipped, 0);
  assert.deepEqual(json.backup.savings, original.savings);
});

test("savings: the CSV writes months as Oct-2026 and dates as 23-Oct-2026, and a file without the blocks restores with no savings", () => {
  const text = serializeBackup(backup({ savings: savingsSample() }));
  assert.match(text, /Oct-2026/);
  assert.match(text, /05-Oct-2026/);
  const plain = parseBackup(serializeBackup(backup()));
  assert.deepEqual(plain.backup.savings, { months: [], accounts: [], holdings: [] });
});

test("savings: a damaged row is skipped and counted, the good ones are kept", () => {
  const sample = savingsSample();
  const damaged = { ...sample, months: [...sample.months, { ...sample.months[0], month: "not-a-month" }], holdings: [...sample.holdings, { ...sample.holdings[0], code: "" }] };
  const { backup: read, skipped } = parseBackup(JSON.stringify({ ...backup(), savings: damaged }));
  assert.equal(skipped, 2);
  assert.equal(read.savings.months.length, 3);
  assert.equal(read.savings.holdings.length, 2);
});

test("savings: the PF switch is only kept on a PF account", () => {
  const sample = savingsSample();
  const odd = { ...sample, accounts: [{ ...sample.accounts[1], autoAdd: true, autoFrom: "2026-10" }] };
  const { backup: read } = parseBackup(JSON.stringify({ ...backup(), savings: odd }));
  assert.deepEqual([read.savings.accounts[0].autoAdd, read.savings.accounts[0].autoFrom], [false, null]);
});

// ---- the monthly template ---------------------------------------------------------------------------------------------------------------------

const templateSample = (): Backup["monthTemplate"] => ({
  groups: [
    { id: "tg-1", parentId: null, name: "{Month} {Year} - Savings", sort: 1, openingIncome: true, fundsHere: true, home: false },
    { id: "tg-2", parentId: "tg-1", name: "Day to day", sort: 2, openingIncome: false, fundsHere: false, home: true },
  ],
  lines: [
    { id: "tl-0", groupId: "main", sort: 1, direction: "credit", category: "Income", subcategory: "Salary", payee: "Blend", paymentMethod: null, description: null, amountPaise: null, day: 1, createsGroupId: "tg-1" },
    { id: "tl-1", groupId: "tg-1", sort: 1, direction: "debit", category: "Households", subcategory: "Rent", payee: "Rent", paymentMethod: "Net banking", description: null, amountPaise: 2400000, day: 1, createsGroupId: null },
    { id: "tl-2", groupId: "tg-1", sort: 2, direction: "debit", category: "Insurance", subcategory: "Life", payee: "Insurance, LIC", paymentMethod: null, description: "=SUM(1)", amountPaise: 869600, day: 27, createsGroupId: "tg-2" },
  ],
  setups: [{ month: "2026-11", templateGroupId: "tg-1", groupId: "g-nov", fundsHere: true }],
});

test("template: groups, entries and set-up records survive a CSV round trip, with an empty amount, the switches, the group an entry creates and formula-looking text intact", () => {
  const original = backup({ monthTemplate: templateSample() });
  const csv = parseBackup(serializeBackup(original));
  assert.deepEqual(csv.backup.monthTemplate, original.monthTemplate);
  assert.equal(csv.skipped, 0);
});

test("template: a file without the template blocks restores with no template, and a damaged row is skipped and counted", () => {
  const plain = parseBackup(serializeBackup(backup()));
  assert.deepEqual(plain.backup.monthTemplate, { groups: [], lines: [], setups: [] });

  const sample = templateSample();
  sample.lines[1] = { ...sample.lines[1], day: 40 };
  sample.groups[0] = { ...sample.groups[0], name: "" };
  const read = parseBackup(serializeBackup(backup({ monthTemplate: sample })));
  assert.deepEqual([read.backup.monthTemplate.groups.length, read.backup.monthTemplate.lines.length, read.skipped], [1, 2, 2]);
});

test("a \"don't add it back\" answer survives CSV and JSON", () => {
  const original = backup({ transactions: [tx({ status: "DELETED", restoreDeclined: true, heldFor: "m-abc" })] });
  assert.equal(parseBackup(serializeBackup(original)).backup.transactions[0].restoreDeclined, true);
  assert.equal(parseBackup(JSON.stringify(original)).backup.transactions[0].restoreDeclined, true);
  assert.equal(parseBackup(serializeBackup(original)).backup.transactions[0].heldFor, "m-abc");
});

test("the cloud backup settings survive CSV and JSON, and a file without them has none", () => {
  const original = backup({ settings: { autoBackup: true, copies: 10 } });
  assert.deepEqual(parseBackup(serializeBackup(original)).backup.settings, { autoBackup: true, copies: 10 });
  assert.deepEqual(parseBackup(JSON.stringify(original)).backup.settings, { autoBackup: true, copies: 10 });
  assert.deepEqual(parseBackup(serializeBackup(backup())).backup.settings, { autoBackup: null, copies: null });
  assert.deepEqual(parseBackup(JSON.stringify(backup({ settings: { autoBackup: false, copies: 99 } }))).backup.settings, { autoBackup: false, copies: null });
});

test("a typed UPI number and its lock survive a backup", () => {
  const original = backup({ transactions: [tx({ source: "manual", dedupeKey: "upi:629618527541:D", upiRef: "629618527541", refLocked: true })] });
  const read = parseBackup(serializeBackup(original)).backup.transactions[0];
  assert.deepEqual([read.dedupeKey, read.upiRef, read.refLocked], ["upi:629618527541:D", "629618527541", true]);
});
