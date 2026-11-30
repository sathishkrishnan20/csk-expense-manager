// The UPI reference number the owner may type on an entry of their own (one added by hand or made by the monthly template), for a payment the
// bank will also report: a statement or bank SMS with the same number, money the same way, is then not added again. Once one of them has
// carried it, the number is locked (db/upiRefSql.ts). A UPI ID (name@bank) is not this: it repeats on every payment to the same person.

// Pasted numbers often come with spaces in them.
export const cleanUpiRef = (text: string): string => text.replace(/\s+/g, "");

// Why the text cannot be saved, or null when it can (empty means no number).
export const upiRefProblem = (text: string): string | null =>
  text === "" || /^\d{12}$/.test(text) ? null : "A UPI reference number is 12 digits";
