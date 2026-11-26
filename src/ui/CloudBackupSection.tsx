import { useCallback, useEffect, useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  CAN_BACK_UP_BY_ITSELF,
  backUpToCloud,
  cloudStatus,
  deleteCloudBackup,
  ensureRecoveryCode,
  listCloudCopies,
  restoreFromCloud,
  showRecoveryCode,
  adoptRecoveryCode,
  type CloudCopy,
  type CloudStatus,
} from "../cloud/cloudBackup";
import { syncTrainAlarms } from "../alarms/sync";
import { CloudBackupError, MAX_COPIES } from "../domain/cloudBackup";
import { formatLongDate } from "../domain/format";
import { saveAutoBackup, saveCopiesToKeep } from "../settings/cloudBackup";
import { confirmAction } from "../platform/dialogs";
import { T } from "./Text";
import { Button, CheckOption, OutlinedInput, SelectField, TextButton } from "./forms";
import { describeRestore } from "./restoreMessage";
import { colors } from "./theme";

// Config > Cloud backup and restore: encrypted copies of everything on a free backup server (server/README.md), one per day at
// most, up to the number the owner chooses; made with the button, or by themselves when automatic backup is on. The only thing that identifies the owner is the recovery code made on
// this phone by the first backup; the server sees a hash of it and bytes it cannot read.
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : null);
const COPY_CHOICES = Array.from({ length: MAX_COPIES }, (_, i) => String(i + 1));
const copyLabel = (c: CloudCopy) =>
  `${c.day === "earlier" ? "Earlier backup" : formatLongDate(c.day)}${c.updatedAt ? ` · saved ${when(c.updatedAt)}` : ""} · ${Math.max(1, Math.round(c.size / 1000))} KB`;

export function CloudBackupSection() {
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [code, setCode] = useState<string | null>(null); // shown while the owner looks at it
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [copies, setCopies] = useState<CloudCopy[] | null>(null); // what there is to restore for the typed code

  const refresh = useCallback(() => cloudStatus().then(setStatus), []);
  useEffect(() => {
    refresh().catch(() => {});
  }, [refresh]);

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ text, isError: false });
    } catch (err) {
      const text = err instanceof CloudBackupError || err instanceof Error ? err.message : String(err);
      setMessage({ text, isError: true });
    } finally {
      await refresh().catch(() => {});
      setBusy(false);
    }
  };

  // The first backup on a phone makes the recovery code and shows it before anything is sent.
  const backUp = () =>
    run(async () => {
      const first = !status?.hasCode;
      if (first) setCode(await ensureRecoveryCode());
      const r = await backUpToCloud();
      if (r.kind === "unchanged") return `Nothing has changed since the last cloud backup (${when(r.at)}).`;
      return `Backed up ${r.transactions} transaction${r.transactions === 1 ? "" : "s"} to the cloud.${first ? " Write down your recovery code below." : ""}`;
    });

  const showCopies = () =>
    run(async () => {
      setCopies(null);
      setCopies(await listCloudCopies(typed));
      return null;
    });

  const restore = async (copy: CloudCopy) => {
    const yes = await confirmAction({
      title: "Restore this copy?",
      message: `${copyLabel(copy)}. It adds what is missing on this device and changes nothing that is already here.`,
      confirmLabel: "Restore",
    });
    if (!yes) return;
    await run(async () => {
      const r = await restoreFromCloud(typed, copy.day);
      // Restored train journeys need their alarms set on this phone. A failure is not an error here: every launch rebuilds them.
      if (r.summary.journeysAdded > 0) await syncTrainAlarms({ ask: true }).catch(() => {});
      let code = "";
      if (r.otherCode) {
        const use = await confirmAction({
          title: "Use this recovery code from now on?",
          message: "This device has another recovery code. If you switch, new backups join the copies you restored from. Copies under the old code stay on the server, and you need the old code to see them, so write it down first.",
          confirmLabel: "Switch",
        });
        if (use) await adoptRecoveryCode(typed);
        code = use ? " This device now uses that recovery code." : " This device keeps its own recovery code.";
      }
      setTyping(false);
      setTyped("");
      setCopies(null);
      const from = r.updatedAt ? ` (backed up ${when(r.updatedAt)})` : "";
      return `Restored from the cloud${from}: ${describeRestore(r.summary)}${code}`;
    });
  };

  const setAutomatic = (on: boolean) =>
    run(async () => {
      if (!on) {
        await saveAutoBackup(false);
        return "Automatic backup is off. The copies in the cloud stay.";
      }
      const first = !status?.hasCode;
      if (first) setCode(await ensureRecoveryCode());
      await saveAutoBackup(true);
      const r = await backUpToCloud();
      const done = r.kind === "unchanged" ? "The cloud already has what is here." : "A backup was made now.";
      return `Automatic backup is on. ${done}${first ? " Write down your recovery code below." : ""}`;
    });

  const setKeep = async (value: string) => {
    const n = Number(value);
    const now = status?.copies ?? n;
    if (n === now) return;
    if (n < now) {
      const yes = await confirmAction({
        title: `Keep only ${n}?`,
        message: `At the next backup, copies older than the newest ${n} are removed from the cloud.`,
        confirmLabel: "Keep fewer",
      });
      if (!yes) return;
    }
    await run(async () => {
      await saveCopiesToKeep(n);
      return null;
    });
  };

  const toggleCode = () =>
    run(async () => {
      setCode(code ? null : await showRecoveryCode());
      return null;
    });

  const shareCode = () =>
    run(async () => {
      if (code) await Share.share({ message: `CSK Manager recovery code: ${code}` });
      return null;
    });

  const deleteCopy = async () => {
    const yes = await confirmAction({
      title: "Delete every cloud copy?",
      message: "All the backups on the server are removed and automatic backup is turned off. Your data on this phone stays, and you can back up again any time.",
      confirmLabel: "Delete",
    });
    if (yes) {
      await run(async () => {
        await deleteCloudBackup();
        return "Every cloud copy was deleted.";
      });
    }
  };

  if (status === null) return null;

  return (
    <View style={styles.box}>
      <T style={styles.note}>
        Keeps encrypted copies of your transactions, groups, gifts, assets, savings, upcoming train journeys, categories and payment modes on a free backup server, so you can get
        them back on a new phone. There is one copy per day at most; a copy is removed only when a newer one is saved.
        Each copy is encrypted on this phone before it is sent: the server cannot read it, and it holds no name, email or phone
        number, only a hash made from your recovery code. Your API key is not included.
      </T>

      {!status.configured ? (
        <T style={styles.error}>Cloud backup is not set up in this build. Set up the server in server/README.md and add its address to .env.</T>
      ) : (
        <>
          <View style={styles.lastRow}>
            <T style={[styles.note, { flex: 1 }]}>
              {status.hasCode
                ? status.lastBackupAt
                  ? `Last backed up ${when(status.lastBackupAt)}.`
                  : "Not backed up yet."
                : "The first backup makes your recovery code and shows it to you."}
            </T>
            {status.hasCode ? (
              <Pressable hitSlop={10} disabled={busy} onPress={deleteCopy} accessibilityLabel="Delete every cloud copy" style={{ opacity: busy ? 0.4 : 1 }}>
                <MaterialCommunityIcons name="cloud-remove-outline" size={26} color={colors.error} />
              </Pressable>
            ) : null}
          </View>
          {CAN_BACK_UP_BY_ITSELF ? (
            <CheckOption
              label="Back up automatically"
              hint="When you open the app, if something changed. It cannot run while the app is closed."
              checked={status.automatic}
              onPress={() => !busy && void setAutomatic(!status.automatic)}
            />
          ) : (
            <T style={styles.note}>In a browser backups are not automatic: use the button.</T>
          )}
          {status.automatic && !status.hasCode ? <T style={styles.error}>Back up once to make your recovery code; automatic backup starts after that.</T> : null}
          {status.autoError ? <T style={styles.error}>The last automatic backup failed: {status.autoError}</T> : null}
          <SelectField label="Copies to keep" value={String(status.copies)} options={COPY_CHOICES} onChange={(v) => void setKeep(v)} disabled={busy} />
          <Button label={status.hasCode ? "Back up now" : "Back up to cloud"} onPress={backUp} disabled={busy} />
          <Button
            label={typing ? "Cancel restore" : "Restore from cloud"}
            onPress={() => {
              setTyping(!typing);
              setCopies(null);
            }}
            disabled={busy}
            color={colors.importAction}
          />
          {typing ? (
            <>
              <OutlinedInput
                label="Recovery code"
                value={typed}
                onChangeText={(v) => {
                  setTyped(v);
                  setCopies(null);
                }}
                autoCapitalize="none"
              />
              <Button label="Show copies" onPress={showCopies} disabled={busy || typed.trim() === ""} />
              {copies?.map((c) => (
                <Pressable key={c.day} disabled={busy} onPress={() => void restore(c)} style={styles.copy} accessibilityRole="button">
                  <T style={styles.copyText}>{copyLabel(c)}</T>
                </Pressable>
              ))}
            </>
          ) : null}
          {status.hasCode ? <TextButton label={code ? "Hide recovery code" : "Show recovery code"} onPress={toggleCode} /> : null}
        </>
      )}

      {code ? (
        <View style={styles.codeBox}>
          <T weight="medium">Your recovery code</T>
          <T selectable weight="bold" style={styles.code}>
            {code}
          </T>
          <T style={styles.note}>
            Keep it somewhere safe, away from this phone (a password manager or paper). You need it to restore on a new phone, and
            nobody, including the person who runs the server, can recover your backup without it. Anyone who has it can read your backup.
          </T>
          <TextButton label="Share or copy code" onPress={shareCode} />
        </View>
      ) : null}

      {message ? <T style={message.isError ? styles.error : styles.note}>{message.text}</T> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12 },
  lastRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  note: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  error: { color: colors.error, fontSize: 14 },
  copy: { padding: 12, borderRadius: 6, borderWidth: 1, borderColor: colors.outline },
  copyText: { fontSize: 14, lineHeight: 20 },
  codeBox: { backgroundColor: colors.primaryTint, borderRadius: 6, padding: 12, gap: 8 },
  code: { fontSize: 18, letterSpacing: 1, lineHeight: 28 },
});
