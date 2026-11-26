import { useSyncExternalStore } from "react";
import { plainStorage } from "../platform/secureStorage";

// What the last collection of emailed statements did: the Home line (kept in memory until dismissed) and, kept on the phone,
// the line under Config > Statements by email.
export interface MailNotice {
  at: string; // ISO time
  text: string;
  isError: boolean;
}

const LAST_KEY = "statement_mail_last";

let notice: MailNotice | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export async function reportMailNotice(next: MailNotice): Promise<void> {
  notice = next;
  emit();
  await plainStorage.set(LAST_KEY, JSON.stringify(next));
}

export function dismissMailNotice(): void {
  notice = null;
  emit();
}

export async function loadMailLast(): Promise<MailNotice | null> {
  try {
    const v = JSON.parse((await plainStorage.get(LAST_KEY)) ?? "null") as Partial<MailNotice> | null;
    return v && typeof v.at === "string" && typeof v.text === "string" ? { at: v.at, text: v.text, isError: v.isError === true } : null;
  } catch {
    return null;
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useMailNotice = (): MailNotice | null => useSyncExternalStore(subscribe, () => notice);
