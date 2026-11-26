// The PDF downloaded from ICICI net banking ("OpTransactionHistory..."), which is laid out unlike the emailed statement (pdfStatement.ts):
//   - the header is three lines, repeated on every page: "S No." / "Cheque Number" / "Transaction Remarks" between "Date" and the amounts;
//   - each transaction is a short name line, then the line with the serial number, date and amounts, then the description lines below it;
//   - there is no opening balance and no TOTAL row, and a legend follows "Sincerly," on the last page.
// With no totals to check against, the file is trusted only if the serial numbers run 1, 2, 3 without a gap and every balance follows
// from the one before.
import type { PdfStatementResult, PdfTextItem } from "./pdfStatement";
import { buildDedupeKey, joinWrappedNarration, parseAmountPaise, parseDate, parseUpiNarration, type ParsedTransaction } from "./statementParser";

const DATE = /^\d{2}\.\d{2}\.\d{4}$/;
const AMOUNT = /^-?[\d,]+\.\d{2}$/;
const END_OF_TABLE = /^(sincer|legends)/i;
const FOOTER = /^www\./i;

const text = (i: PdfTextItem) => i.text.trim();

interface Header {
  y: number; // the middle line of the three, with "S No."
  chequeLeft: number;
  chequeRight: number;
  withdrawalRight: number;
  depositRight: number;
  amountLeft: number;
}

function findHeader(page: readonly PdfTextItem[]): Header | null {
  const serial = page.find((i) => /^s\.? ?no\.?$/i.test(text(i)));
  if (!serial) return null;
  const near = page.filter((i) => Math.abs(i.y - serial.y) <= 8);
  const cheque = near.find((i) => /^cheque number$/i.test(text(i)));
  const remarks = near.find((i) => /^transaction remarks$/i.test(text(i)));
  const amounts = near.filter((i) => /^amount \(inr\)$/i.test(text(i))).sort((a, b) => a.x - b.x);
  if (!cheque || !remarks || amounts.length < 2) return null;
  return {
    y: serial.y,
    chequeLeft: cheque.x,
    chequeRight: cheque.x + cheque.width,
    withdrawalRight: amounts[0].x + amounts[0].width,
    depositRight: amounts[1].x + amounts[1].width,
    amountLeft: amounts[0].x,
  };
}

export const isDownloadStatement = (pages: readonly PdfTextItem[][]): boolean => pages.some((p) => findHeader(p) !== null);

export function parseDownloadStatement(pages: readonly PdfTextItem[][]): PdfStatementResult {
  const warnings: string[] = [];
  const rows: ParsedTransaction[] = [];
  const serials: number[] = [];

  for (const page of pages) {
    const header = findHeader(page);
    if (!header) continue;
    const below = page.filter((i) => text(i) !== "" && i.y < header.y - 8);
    const stops = below.filter((i) => END_OF_TABLE.test(text(i)) || FOOTER.test(text(i)));
    const floor = stops.length > 0 ? Math.max(...stops.map((i) => i.y)) + 2 : 0;
    const body = below.filter((i) => i.y > floor);

    const dates = body.filter((i) => DATE.test(text(i)) && i.x < header.chequeLeft).sort((a, b) => b.y - a.y);
    const remarks = body
      .filter((i) => i.x >= header.chequeRight - 4 && i.x < header.amountLeft - 5)
      .sort((a, b) => b.y - a.y || a.x - b.x);
    // The name line of a transaction sits just above its date line.
    const topOf = (date: PdfTextItem) => date.y + 7;
    if (dates.length === 0 ? remarks.length > 0 : remarks.some((i) => i.y > topOf(dates[0]))) {
      warnings.push("A description line at the top of a page could not be matched to a transaction.");
    }

    dates.forEach((date, k) => {
      const bottom = k + 1 < dates.length ? topOf(dates[k + 1]) : floor;
      const narration = joinWrappedNarration(remarks.filter((i) => i.y <= date.y + 2 && i.y > bottom).map((i) => i.text));
      const line = body.filter((i) => Math.abs(i.y - date.y) <= 2.5).sort((a, b) => a.x - b.x);
      const serial = Number(line.find((i) => i.x < date.x && /^\d+$/.test(text(i)))?.text);
      const amounts = line.filter((i) => i.x >= header.amountLeft - 20 && AMOUNT.test(text(i)));
      const balance = amounts.at(-1);
      const moved = amounts.slice(0, -1).filter((i) => parseAmountPaise(i.text));
      const txnDate = parseDate(text(date));
      if (!txnDate || !balance || moved.length !== 1 || narration === "") {
        warnings.push(`Could not read the ${text(date)} transaction.`);
        return;
      }
      const right = moved[0].x + moved[0].width;
      const direction = Math.abs(right - header.depositRight) < Math.abs(right - header.withdrawalRight) ? "credit" : "debit";
      const partial = {
        txnDate,
        valueDate: null,
        direction,
        amountPaise: parseAmountPaise(moved[0].text)!,
        balancePaise: parseAmountPaise(balance.text),
        narration,
        ...parseUpiNarration(narration),
      } satisfies Omit<ParsedTransaction, "dedupeKey">;
      rows.push({ ...partial, dedupeKey: buildDedupeKey(partial) });
      serials.push(serial);
    });
  }

  if (rows.length === 0 && warnings.length === 0) warnings.push("No transactions were found in the table.");
  const gap = serials.findIndex((n, i) => n !== serials[0] + i);
  if (rows.length > 0 && (serials[0] !== 1 || gap >= 0)) warnings.push("The serial numbers do not run without a gap, so a transaction may be missing.");

  rows.forEach((t, i) => {
    const before = rows[i - 1]?.balancePaise;
    if (before === undefined || before === null || t.balancePaise === null) return;
    if (before + (t.direction === "credit" ? t.amountPaise : -t.amountPaise) !== t.balancePaise) {
      warnings.push(`The balance after transaction ${i + 1} (${t.txnDate}) does not add up.`);
    }
  });

  const first = rows[0];
  return {
    rows,
    openingBalancePaise:
      first && first.balancePaise !== null ? first.balancePaise + (first.direction === "credit" ? -first.amountPaise : first.amountPaise) : null,
    closingBalancePaise: rows.at(-1)?.balancePaise ?? null,
    printed: null,
    warnings,
  };
}
