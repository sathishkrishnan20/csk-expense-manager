// A payment is kept once, whatever the group: these find the stored rows of a statement's keys across all groups. Pure, so the tests
// run it without a database.

import { bankKeyOf } from "../domain/groups";

export interface StoredCopy {
  id: string;
  storedKey: string; // the dedupe key as stored (may have a group in front, see scopedKey)
  groupId: string; // the group the row is in now
  deleted: boolean; // deleted by the owner (a row held as a possible duplicate is not: it is waiting for an answer)
  declined: boolean; // a deleted row the owner said not to add back, and not to ask about again
  fromSms: boolean; // added from a bank SMS and not yet filled in by a statement
}

// A row without a UPI number is keyed by date, direction, amount, balance and description. The same entry reads slightly differently
// from file to file (a PDF wraps the description and so adds spaces; the emailed PDF may add the payee's name at the end), so those are
// compared on the first four and then on the description without spaces, one being the start of the other.
function rowParts(key: string): { facts: string; text: string; hasBalance: boolean } | null {
  const m = /^row:([^|]*\|[^|]*\|[^|]*\|([^|]*))\|([\s\S]*)$/.exec(key);
  return m ? { facts: m[1], hasBalance: m[2] !== "", text: m[3].replace(/\s+/g, "") } : null;
}

// The stored rows for each of the bank keys that has any, in any group, deleted ones included.
export function groupByBankKey(rows: readonly StoredCopy[], bankKeys: readonly string[]): Map<string, StoredCopy[]> {
  const wanted = new Set(bankKeys);
  const byFacts = new Map<string, { key: string; text: string; hasBalance: boolean }[]>();
  for (const key of wanted) {
    const p = rowParts(key);
    if (p) byFacts.set(p.facts, [...(byFacts.get(p.facts) ?? []), { key, text: p.text, hasBalance: p.hasBalance }]);
  }
  const found = new Map<string, StoredCopy[]>();
  const add = (key: string, row: StoredCopy) => {
    const list = found.get(key);
    if (list) list.push(row);
    else found.set(key, [row]);
  };
  for (const row of rows) {
    const key = bankKeyOf(row.storedKey);
    if (wanted.has(key)) {
      add(key, row);
      continue;
    }
    const p = rowParts(key);
    if (!p || p.text === "") continue;
    const same = (byFacts.get(p.facts) ?? []).find(
      (w) => w.text !== "" && (p.hasBalance ? w.text.startsWith(p.text) || p.text.startsWith(w.text) : w.text === p.text),
    );
    if (same) add(same.key, row);
  }
  return found;
}

// Data from before this rule can hold a payment in two groups: the copy in the group being imported into counts first.
export const pickCopy = (copies: readonly StoredCopy[], groupId: string): StoredCopy | undefined =>
  copies.find((c) => c.groupId === groupId) ?? copies[0];
