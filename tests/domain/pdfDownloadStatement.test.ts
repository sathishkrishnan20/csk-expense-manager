import { test } from "node:test";
import assert from "node:assert/strict";
import { isBankStatementPdf, parseStatementPdf, type PdfTextItem } from "../../src/domain/pdfStatement";
import { joinWrappedNarration } from "../../src/domain/statementParser";

// Positioned text laid out like the net banking download (all data invented).
const item = (text: string, x: number, y: number, right = x + text.length * 5): PdfTextItem => ({ text, x, y, width: right - x });

const header = (y: number): PdfTextItem[] => [
  item("Transaction", 60, y + 5, 108), item("Withdrawal", 399, y + 5, 447), item("Deposit", 474, y + 5, 504), item("Balance", 532, y + 5, 564),
  item("S No.", 24, y, 44), item("Cheque Number", 122, y, 186), item("Transaction Remarks", 247, y, 332),
  item("Date", 74, y - 5, 94), item("Amount (INR)", 396, y - 5, 450), item("Amount (INR)", 462, y - 5, 516), item("(INR)", 538, y - 5, 558),
];

interface Tx { serial: number; date: string; name: string; lines: string[]; out?: string; in?: string; balance: string }

function block(y: number, t: Tx): PdfTextItem[] {
  return [
    item(t.name, 192, y + 5),
    item(String(t.serial), 28, y, 35),
    item(t.date, 61, y, 104),
    ...(t.out ? [item(t.out, 453 - t.out.length * 5, y, 453)] : []),
    ...(t.in ? [item(t.in, 519 - t.in.length * 5, y, 519)] : []),
    item(t.balance, 571 - t.balance.length * 5, y, 571),
    ...t.lines.map((l, i) => item(l, 192, y - 5 - 10 * i, 384)),
  ];
}

const one: Tx = { serial: 1, date: "01.11.2026", name: "Cafe One", lines: ["UPI/Cafe One/cafe@ybl/tea/YES BANK", "L/600000000001/ICIaaaa"], out: "100.00", balance: "900.00" };
const two: Tx = { serial: 2, date: "02.11.2026", name: "Ravi", lines: ["UPI/RAVI K/ravik@okaxis/rent/AXIS BANK/6000", "00000002/ICIbbbb"], in: "500.00", balance: "1400.00" };
const atm: Tx = { serial: 3, date: "03.11.2026", name: "ATM trxn", lines: ["NFS/CASH WDL/600000000003/APCN1/CITY", "CITY/03-11-26"], out: "400.00", balance: "1000.00" };

const end = [item("Sincerly,", 19, 300), item("PAYC - Pay to Contact", 255, 250)];
const footer = item("www.icici.bank.in", 230, 64);
const pages = (second: Tx[] = [atm]): PdfTextItem[][] => [
  [...header(614), ...block(589, one), ...block(549, two), footer],
  [...header(747), ...second.flatMap((t, i) => block(722 - 40 * i, t)), ...end, footer],
];

test("the downloaded layout is recognised and read across pages, without the legend or the name lines", () => {
  assert.ok(isBankStatementPdf(pages()));
  const r = parseStatementPdf(pages());
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.rows.map((t) => [t.txnDate, t.direction, t.amountPaise, t.balancePaise]), [
    ["2026-11-01", "debit", 10000, 90000],
    ["2026-11-02", "credit", 50000, 140000],
    ["2026-11-03", "debit", 40000, 100000],
  ]);
  assert.equal(r.rows[0].narration, "UPI/Cafe One/cafe@ybl/tea/YES BANK L/600000000001/ICIaaaa");
  assert.equal(r.rows[1].dedupeKey, "upi:600000000002:C"); // the number was split across two lines
  assert.equal(r.rows[2].narration, "NFS/CASH WDL/600000000003/APCN1/CITY CITY/03-11-26");
  assert.equal(r.openingBalancePaise, 100000);
});

test("a missing serial number or a balance that does not follow is reported", () => {
  assert.match(parseStatementPdf(pages([{ ...atm, serial: 4 }])).warnings.join(" "), /serial numbers/);
  assert.match(parseStatementPdf(pages([{ ...atm, balance: "999.00" }])).warnings.join(" "), /does not add up/);
});

test("only a broken 12 digit number is put back together", () => {
  assert.equal(joinWrappedNarration(["UPI/a/b/c/BANK/6000", "00000009/x"]), "UPI/a/b/c/BANK/600000000009/x");
  assert.equal(joinWrappedNarration(["NEFT/123 456/saved", "amount"]), "NEFT/123 456/saved amount");
});
