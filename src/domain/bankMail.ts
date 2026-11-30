// What became of a bank statement that arrived by email, in one sentence for the Home line and Config.

export interface BankMailResult {
  added: number;
  alreadyThere: number;
  deleted: number; // deleted by the owner earlier, so left out
  held: number; // possible duplicates waiting for an answer
  amountDiffers: number; // not added: an entry has the same UPI number but another amount
  groupName: string;
  uncategorised: string | null; // why the AI could not categorise, if it could not
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function describeBankMail(r: BankMailResult): string {
  const parts = [`${r.added} added to ${r.groupName}`];
  if (r.alreadyThere > 0) parts.push(`${r.alreadyThere} already there`);
  if (r.deleted > 0) parts.push(`${r.deleted} you deleted left out`);
  if (r.amountDiffers > 0) parts.push(`${r.amountDiffers} not added because your entry with that UPI number has another amount`);
  if (r.held > 0) parts.push(`${count(r.held, "possible duplicate")} to review`);
  const ai = r.uncategorised && r.added > 0 ? " The AI was not available, so new ones are in Others : Uncategorised until you run Re-classify." : "";
  return `Bank statement: ${parts.join(", ")}.${ai}`;
}
