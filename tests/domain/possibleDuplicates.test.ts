import { test } from "node:test";
import assert from "node:assert/strict";
import { describeBankMail } from "../../src/domain/bankMail";
import { findPossibleDuplicates, type UnmatchedEntry } from "../../src/domain/possibleDuplicates";
import { groupByBankKey, type StoredCopy } from "../../src/import/storedCopies";

const entry = (id: string, txnDate: string, amountPaise = 1000, over: Partial<UnmatchedEntry> = {}): UnmatchedEntry => ({ id, txnDate, direction: "debit", amountPaise, paymentMethod: "UPI", ...over });
const row = (dedupeKey: string, txnDate: string, amountPaise = 1000) => ({ dedupeKey, txnDate, direction: "debit" as const, amountPaise });

test("same direction and amount within three days is a possible duplicate, each entry once, the closest first", () => {
  const held = findPossibleDuplicates([row("a", "2026-11-01"), row("b", "2026-11-04")], [entry("e", "2026-11-04")]);
  assert.deepEqual([...held], [["b", "e"]]);
  assert.equal(findPossibleDuplicates([row("a", "2026-11-01")], [entry("e", "2026-11-05")]).size, 0);
  assert.equal(findPossibleDuplicates([row("a", "2026-11-01")], [entry("e", "2026-11-01", 999)]).size, 0);
  assert.equal(findPossibleDuplicates([row("a", "2026-11-01")], [entry("e", "2026-11-01", 1000, { direction: "credit" })]).size, 0);
  assert.equal(findPossibleDuplicates([row("a", "2026-11-01")], [entry("e", "2026-11-01", 1000, { paymentMethod: "Cash" })]).size, 0);
});

test("a row without a UPI number is found again although its description is spaced differently or has a name added", () => {
  const copy: StoredCopy = { id: "1", storedKey: "g-x|row:2026-11-05|D|200000|500000|nfs/cash wdl/1/city city/05", groupId: "g-x", deleted: false, declined: false, fromSms: false };
  for (const text of ["nfs/cash wdl/1/citycity/05", "nfs/cash wdl/1/city ci ty/05", "nfs/cash wdl/1/city city/05 some name"]) {
    const key = `row:2026-11-05|D|200000|500000|${text}`;
    assert.deepEqual([...groupByBankKey([copy], [key]).keys()], [key]);
  }
  assert.equal(groupByBankKey([copy], ["row:2026-11-05|D|200000|1|nfs/cash wdl/1/city city/05"]).size, 0); // another balance
  assert.equal(groupByBankKey([copy], ["row:2026-11-05|D|200000|500000|neft/other"]).size, 0);
});

test("the line about an emailed statement", () => {
  assert.equal(
    describeBankMail({ added: 3, alreadyThere: 2, deleted: 1, amountDiffers: 0, held: 1, groupName: "Main", uncategorised: null }),
    "Bank statement: 3 added to Main, 2 already there, 1 you deleted left out, 1 possible duplicate to review.",
  );
});
