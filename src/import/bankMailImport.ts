// A bank statement that arrived by email, imported by itself into the group chosen under Config > Bank SMS (otherwise Main). Unlike a
// statement imported by hand, nobody is watching: a row the owner deleted earlier is left out, a row that looks like an entry typed
// by hand or made from the template is held for the owner (db/heldTransactions.ts), and a row the AI cannot categorise is still saved.
import { listGroupsWithBalances } from "../db/groups";
import { listUnmatchedEntries } from "../db/heldTransactions";
import { resolveSmsGroupId } from "../db/smsGroup";
import { createSqliteStore } from "../db/transactions";
import type { BankMailResult } from "../domain/bankMail";
import { parseStatementPdf, type PdfTextItem } from "../domain/pdfStatement";
import { findPossibleDuplicates } from "../domain/possibleDuplicates";
import { PENDING_AI } from "../domain/taxonomy";
import { importParsed } from "./importStatement";
import { classifyOrFallback } from "./safeClassify";
import { createClassifier } from "./services";

export async function importEmailedStatement(pages: PdfTextItem[][], onProgress: (message: string) => void): Promise<BankMailResult> {
  const statement = parseStatementPdf(pages);
  if (statement.warnings.length > 0) {
    throw new Error(`This bank statement could not be read reliably, so nothing was imported. ${statement.warnings.join(" ")}`);
  }

  const groupId = await resolveSmsGroupId();
  const existing = await createSqliteStore(groupId).existingKeys(statement.rows.map((r) => r.dedupeKey));
  const fresh = [...new Map(statement.rows.filter((r) => !existing.has(r.dedupeKey)).map((r) => [r.dedupeKey, r])).values()];
  const holds = findPossibleDuplicates(fresh, await listUnmatchedEntries());

  let problem: string | null = null;
  const classifier = await createClassifier().catch((err: unknown) => {
    problem = err instanceof Error ? err.message : String(err);
    return null;
  });
  const summary = await importParsed(
    { rows: statement.rows, skippedLines: 0 },
    {
      store: createSqliteStore(groupId, "import", holds),
      classify: classifyOrFallback(classifier?.classify ?? null, (reason) => (problem ??= reason)),
      classifierLabel: classifier?.label ?? PENDING_AI,
      onProgress,
    },
  );

  const groups = await listGroupsWithBalances();
  return {
    added: summary.imported - holds.size,
    alreadyThere: summary.alreadyStored,
    deleted: summary.deletedEarlier.length + summary.leftOut,
    held: holds.size,
    amountDiffers: summary.amountDiffers.length,
    groupName: groups.find((g) => g.id === groupId)?.name ?? "Main",
    uncategorised: problem,
  };
}
