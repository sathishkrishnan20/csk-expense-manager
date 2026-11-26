import { Platform } from "react-native";
import { describeBankMail } from "../domain/bankMail";
import { isBankStatementPdf } from "../domain/pdfStatement";
import { describeImport } from "../domain/savings";
import { cloudBackupUrl } from "../settings/cloudBackup";
import { loadSavingsMail } from "../settings/savingsMail";
import { statementPasswordValues } from "../settings/statementPasswords";
import { importEmailedStatement } from "./bankMailImport";
import { bumpDataVersion } from "./dataVersion";
import { reportMailNotice } from "./mailNotice";
import { importSavingsPages, importSipText, readPdfBytes } from "./savingsImport";
import { collectMail, type MailPull } from "./savingsMailCollect";

export type StatementPull = MailPull & { bank: string[] }; // `bank`: a line per bank statement imported

// Collects the statement PDFs that have arrived by email at the owner's private inbox (server/src/mail.ts; the work of fetching is in
// savingsMailCollect.ts). A bank statement goes into the transactions (bankMailImport.ts); anything else is a savings statement and is
// imported like one picked on the Savings page. One collection runs at a time.
let running: Promise<StatementPull> | null = null;

export function pullSavingsMail(onProgress: (message: string) => void = () => {}): Promise<StatementPull> {
  running ??= (async () => {
    const [mail, baseUrl] = [await loadSavingsMail(), cloudBackupUrl()];
    if (!mail || !baseUrl) return { configured: false, found: 0, reports: [], errors: [], bank: [] };
    const bank: string[] = [];
    const result = await collectMail(
      { baseUrl, token: mail.token },
      {
        pdf: async (bytes, progress) => {
          const pages = await readPdfBytes(bytes, await statementPasswordValues(), progress);
          if (!isBankStatementPdf(pages)) return importSavingsPages(pages, progress);
          bank.push(describeBankMail(await importEmailedStatement(pages, progress)));
          return null;
        },
        text: importSipText,
      },
      onProgress,
    );
    // A server that cannot be reached finds nothing and is not worth a line; a statement that was found and failed is.
    if (result.found > 0) {
      const lines = [...bank, ...result.reports.flatMap(describeImport), ...result.errors.map((e) => `Email: ${e}`)];
      if (lines.length > 0) await reportMailNotice({ at: new Date().toISOString(), text: lines.join(" "), isError: result.errors.length > 0 }).catch(() => {});
      bumpDataVersion();
    }
    return { ...result, bank };
  })().finally(() => {
    running = null;
  });
  return running;
}

// Collecting by itself, when the app opens or comes to the front. Not in a browser: the saved passwords there need a passkey tap.
const COLLECTS_BY_ITSELF = Platform.select({ ios: true, android: true, web: false, default: false });
const AUTO_EVERY_MS = 10 * 60 * 1000; // the server's free plan limits how often the inbox can be listed
let lastAuto = 0;

export async function autoPullStatements(now: number = Date.now()): Promise<void> {
  if (!COLLECTS_BY_ITSELF || now - lastAuto < AUTO_EVERY_MS) return;
  lastAuto = now;
  await pullSavingsMail();
}
