import { Platform } from "react-native";
import { getRandomBytesAsync } from "expo-crypto";
import { exportBackup, restoreBackup, type RestoreSummary } from "../db/backup";
import { parseBackup, serializeBackup } from "../domain/backup";
import { toISODate } from "../domain/format";
import {
  CloudBackupError,
  NONCE_BYTES,
  SECRET_BYTES,
  contentFingerprint,
  deriveKeys,
  encodeRecoveryCode,
  fromUploadBody,
  hasNothingToBackUp,
  normalizeRecoveryCode,
  parseRecoveryCode,
  toUploadBody,
} from "../domain/cloudBackup";
import {
  cloudBackupUrl,
  clearLastUpload,
  hasRecoveryCode,
  loadAutoBackup,
  loadAutoError,
  loadCopiesToKeep,
  loadLastUpload,
  loadRecoveryCode,
  saveAutoBackup,
  saveAutoError,
  saveLastUpload,
  saveRecoveryCode,
} from "../settings/cloudBackup";
import { deleteBackup, downloadCopy, listCopies, uploadCopy, type CloudCopy } from "./client";

export type { CloudCopy };

// Cloud backup as the Config screen uses it. The recovery code is the only thing that identifies the owner: it is made on
// this phone, kept in the Keychain, and the server only ever sees a hash of it and encrypted bytes (domain/cloudBackup.ts).

export interface CloudStatus {
  configured: boolean; // the server address is set
  hasCode: boolean; // this phone has a recovery code
  lastBackupAt: string | null;
  automatic: boolean;
  copies: number; // how many to keep
  autoError: string | null;
}

// Does not read the code itself, so it also works while the web build is locked.
export async function cloudStatus(): Promise<CloudStatus> {
  const [hasCode, last, automatic, copies, autoError] = await Promise.all([
    hasRecoveryCode(),
    loadLastUpload(),
    loadAutoBackup(),
    loadCopiesToKeep(),
    loadAutoError(),
  ]);
  return { configured: cloudBackupUrl() !== null, hasCode, lastBackupAt: last?.at ?? null, automatic: automatic === true, copies, autoError };
}

function serverUrl(): string {
  const url = cloudBackupUrl();
  if (!url) throw new CloudBackupError("Cloud backup is not set up in this build. Set EXPO_PUBLIC_BACKUP_URL (see server/README.md).");
  return url;
}

async function codeOnThisPhone(): Promise<string> {
  const code = await loadRecoveryCode();
  if (!code) throw new CloudBackupError("This phone has no recovery code yet. Back up to the cloud first.");
  return code;
}

// This phone's recovery code, to show to the owner.
export const showRecoveryCode = codeOnThisPhone;

// The first backup on a phone makes its recovery code; after that this returns the same code.
export async function ensureRecoveryCode(): Promise<string> {
  serverUrl();
  const existing = await loadRecoveryCode();
  if (existing) return existing;
  const code = encodeRecoveryCode(await getRandomBytesAsync(SECRET_BYTES));
  await saveRecoveryCode(code);
  return code;
}

export type BackUpResult = { kind: "uploaded"; at: string; transactions: number } | { kind: "unchanged"; at: string };

// Sends everything to the server as today's copy (replacing one made earlier today), and the server keeps the newest copies up to
// the owner's number. When nothing changed since the last upload nothing is sent, so identical copies never push older ones out.
let running: Promise<BackUpResult> | null = null;

export function backUpToCloud(): Promise<BackUpResult> {
  running ??= upload().finally(() => {
    running = null;
  });
  return running;
}

async function upload(): Promise<BackUpResult> {
  const url = serverUrl();
  const keys = deriveKeys(parseRecoveryCode(await codeOnThisPhone()));

  const backup = await exportBackup();
  if (hasNothingToBackUp(backup)) throw new CloudBackupError("There is nothing to back up yet.");
  const csv = serializeBackup(backup);
  const fingerprint = contentFingerprint(keys, csv);
  const last = await loadLastUpload();
  if (last && last.fingerprint === fingerprint) {
    await saveAutoError(null);
    return { kind: "unchanged", at: last.at };
  }

  const body = toUploadBody(csv, keys, await getRandomBytesAsync(NONCE_BYTES));
  await uploadCopy(url, keys.id, toISODate(new Date()), await loadCopiesToKeep(), body);
  const at = new Date().toISOString();
  await saveLastUpload({ at, fingerprint });
  await saveAutoError(null);
  return { kind: "uploaded", at, transactions: backup.transactions.length };
}

// Automatic backup, when the app opens or comes to the front. Not in a browser: reading the recovery code there needs a passkey tap.
export const CAN_BACK_UP_BY_ITSELF = Platform.select({ ios: true, android: true, web: false, default: false });
const AUTO_EVERY_MS = 30 * 60 * 1000;
let lastAuto = 0;

export async function autoBackUp(now: number = Date.now()): Promise<void> {
  if (!CAN_BACK_UP_BY_ITSELF || now - lastAuto < AUTO_EVERY_MS) return;
  if (cloudBackupUrl() === null || (await loadAutoBackup()) !== true || !(await hasRecoveryCode())) return;
  lastAuto = now;
  try {
    await backUpToCloud();
  } catch (err) {
    lastAuto = 0; // try again the next time the app comes to the front
    await saveAutoError(err instanceof Error ? err.message : String(err));
  }
}

// The copies kept for a recovery code, newest first. The owner always types the code.
export async function listCloudCopies(typedCode: string): Promise<CloudCopy[]> {
  const url = serverUrl();
  const keys = deriveKeys(parseRecoveryCode(normalizeRecoveryCode(typedCode)));
  const copies = await listCopies(url, keys.id);
  if (copies.length === 0) throw new CloudBackupError("No backup was found for that recovery code. Check the code, and that a backup was made with it.");
  return copies;
}

export interface CloudRestoreResult {
  summary: RestoreSummary;
  updatedAt: string | null;
  otherCode: boolean; // this phone already had a different recovery code, which was left as it is
}

// Adds whatever is missing from one cloud copy to this phone (it never changes what is already here). A phone with no recovery code
// takes the typed one, so its backups carry on among the same copies; a phone with another code is asked (adoptRecoveryCode).
export async function restoreFromCloud(typedCode: string, day: string): Promise<CloudRestoreResult> {
  const url = serverUrl();
  const code = normalizeRecoveryCode(typedCode);
  const keys = deriveKeys(parseRecoveryCode(code));

  const found = await downloadCopy(url, keys.id, day);
  if (!found) throw new CloudBackupError("That copy is not there any more. Show the copies again.");
  const { backup, skipped } = parseBackup(fromUploadBody(found.body, keys));
  const summary = await restoreBackup(backup, skipped);

  let otherCode = false;
  if (await hasRecoveryCode()) otherCode = (await loadRecoveryCode()) !== code;
  else await adoptRecoveryCode(code);
  return { summary, updatedAt: found.updatedAt, otherCode };
}

export async function adoptRecoveryCode(typedCode: string): Promise<void> {
  await saveRecoveryCode(normalizeRecoveryCode(typedCode));
  await clearLastUpload();
}

// Removes every copy from the server and turns automatic backup off, so they are not simply made again. The recovery code stays.
export async function deleteCloudBackup(): Promise<void> {
  const url = serverUrl();
  const keys = deriveKeys(parseRecoveryCode(await codeOnThisPhone()));
  await deleteBackup(url, keys.id);
  await saveAutoBackup(false);
  await saveAutoError(null);
  await clearLastUpload();
}
