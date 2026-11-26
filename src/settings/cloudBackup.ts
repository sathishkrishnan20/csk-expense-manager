import { DEFAULT_COPIES, parseCopies } from "../domain/cloudBackup";
import { plainStorage, secureStorage } from "../platform/secureStorage";

// The recovery code is the owner's whole cloud identity, so it lives in the iOS Keychain (encrypted with a passkey on web),
// never in the database or in a backup file. Where the last upload stands is not secret and is kept in plain storage.
const CODE_KEY = "cloud_backup_code";
const LAST_AT_KEY = "cloud_backup_last_at";
const LAST_FINGERPRINT_KEY = "cloud_backup_last_fingerprint";

// Where the backup server is, set in `.env` (see server/README.md). Expo puts EXPO_PUBLIC_ values into the app when it
// starts. Null when it is not set or is not a web address.
export function cloudBackupUrl(): string | null {
  const url = (process.env.EXPO_PUBLIC_BACKUP_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/\S+$/.test(url) ? url : null;
}

export const loadRecoveryCode = (): Promise<string | null> => secureStorage.get(CODE_KEY);
export const saveRecoveryCode = (code: string): Promise<void> => secureStorage.set(CODE_KEY, code);
export const hasRecoveryCode = (): Promise<boolean> => secureStorage.has(CODE_KEY);

export interface LastUpload {
  at: string; // ISO time
  fingerprint: string;
}

export async function loadLastUpload(): Promise<LastUpload | null> {
  const [at, fingerprint] = await Promise.all([plainStorage.get(LAST_AT_KEY), plainStorage.get(LAST_FINGERPRINT_KEY)]);
  return at && fingerprint ? { at, fingerprint } : null;
}

export async function saveLastUpload(upload: LastUpload): Promise<void> {
  await plainStorage.set(LAST_AT_KEY, upload.at);
  await plainStorage.set(LAST_FINGERPRINT_KEY, upload.fingerprint);
}

export async function clearLastUpload(): Promise<void> {
  await plainStorage.remove(LAST_AT_KEY);
  await plainStorage.remove(LAST_FINGERPRINT_KEY);
}

// Automatic backup (off until turned on) and how many copies to keep. Both are in the backup file; null = never chosen here.
const AUTO_KEY = "cloud_backup_auto";
const COPIES_KEY = "cloud_backup_copies";
const AUTO_ERROR_KEY = "cloud_backup_auto_error";

export const loadAutoBackup = async (): Promise<boolean | null> => {
  const v = await plainStorage.get(AUTO_KEY);
  return v === "on" ? true : v === "off" ? false : null;
};
export const saveAutoBackup = (on: boolean): Promise<void> => plainStorage.set(AUTO_KEY, on ? "on" : "off");

export const loadChosenCopies = async (): Promise<number | null> => parseCopies(await plainStorage.get(COPIES_KEY));
export const loadCopiesToKeep = async (): Promise<number> => (await loadChosenCopies()) ?? DEFAULT_COPIES;
export const saveCopiesToKeep = (n: number): Promise<void> => plainStorage.set(COPIES_KEY, String(n));

// Why the last automatic backup failed, shown in Config until one works.
export const loadAutoError = (): Promise<string | null> => plainStorage.get(AUTO_ERROR_KEY);
export const saveAutoError = (message: string | null): Promise<void> =>
  message === null ? plainStorage.remove(AUTO_ERROR_KEY) : plainStorage.set(AUTO_ERROR_KEY, message);
