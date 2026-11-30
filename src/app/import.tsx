import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { listGroupsWithBalances } from "../db/groups";
import { resolveHomeGroupId } from "../db/homeGroup";
import { MAIN_GROUP_ID, type Group } from "../domain/groups";
import type { ImportSummary } from "../import/importStatement";
import { formatLongDate, formatRupees } from "../domain/format";
import { MissingApiKeyError, declineRestoreRows, restoreDeletedRows, runImport } from "../import/services";
import { suggestionCount, unsuggestedCount } from "../import/suggestionStore";
import type { PickedFile } from "../platform/files";
import { PdfPasswordError } from "../pdf/errors";
import { ActiveAiLine } from "../ui/ActiveAi";
import { AppHeader } from "../ui/Header";
import { T } from "../ui/Text";
import { Button, SelectField, TextButton } from "../ui/forms";
import { UnlockGate } from "../ui/UnlockGate";
import { colors, shadow } from "../ui/theme";

// The file's name from its address, for showing which file was shared.
function sharedFileName(uri: string): string {
  const last = uri.split(/[?#]/)[0].split("/").pop() ?? uri;
  try {
    return decodeURIComponent(last) || uri;
  } catch {
    return last || uri;
  }
}

export default function ImportStatement() {
  const router = useRouter();
  // Set when a statement was shared to the app from Mail or Files (see +native-intent.tsx).
  // ?group= comes from a group's own Import button; a shared file goes to the Home group unless the owner picks another group.
  const { file: sharedFile, group } = useLocalSearchParams<{ file?: string; group?: string }>();
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState(group || MAIN_GROUP_ID);
  // Set once the owner changes "Import into", so the Home group arriving a moment later does not overwrite the choice.
  const groupTouched = useRef(false);
  // A statement shared to the app waits here until the owner taps Import, so the group can be chosen first.
  const [sharedPending, setSharedPending] = useState<string | null>(null);
  // Where the last import went; "Import into" can be changed afterwards, and the answers below the summary must not follow it.
  const [importedInto, setImportedInto] = useState({ id: MAIN_GROUP_ID, name: "Main" });
  // Every group's name, closed ones too, for saying where skipped rows are.
  const [groupNames, setGroupNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsKey, setNeedsKey] = useState(false);
  const [restoreNote, setRestoreNote] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!group) resolveHomeGroupId().then((id) => alive && !groupTouched.current && setGroupId(id));
    listGroupsWithBalances().then((all) => {
      if (!alive) return;
      setGroups(all.filter((g) => g.status === "ACTIVE" || g.id === groupId));
      setGroupNames(new Map(all.map((g) => [g.id, g.name])));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const groupName = groups.find((g) => g.id === groupId)?.name ?? "Main";

  const start = async (file: PickedFile) => {
    setBusy(true);
    try {
      setImportedInto({ id: groupId, name: groupName });
      const done = await runImport(file, setProgress, groupId);
      setSummary(done);
      // A shared file that did not finish stays, so it can be tried again.
      if (!done.error) setSharedPending(null);
    } catch (err) {
      setNeedsKey(err instanceof MissingApiKeyError || err instanceof PdfPasswordError);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const reset = () => {
    setError(null);
    setNeedsKey(false);
    setSummary(null);
    setRestoreNote(null);
  };

  const pick = async () => {
    reset();
    const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (picked.canceled) return;
    setSharedPending(null);
    await start(picked.assets[0]);
  };

  // A statement shared to the app is held until the owner taps Import (once per shared file), so "Import into" can be set first.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!sharedFile || handled.current === sharedFile) return;
    handled.current = sharedFile;
    reset();
    setSharedPending(sharedFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedFile]);

  const restore = async () => {
    if (!summary) return;
    setError(null);
    setBusy(true);
    try {
      const r = await restoreDeletedRows(summary.deletedEarlier, setProgress, importedInto.id);
      const parts = [`${r.restored} deleted transaction${r.restored === 1 ? "" : "s"} added back`];
      if (r.summary) {
        parts.push(`${r.summary.moved} categorised, ${r.summary.stillUncategorised} still uncategorised`);
        if (r.summary.notProcessed > 0) parts.push(`${r.summary.notProcessed} not processed`);
      }
      if (r.keptManual > 0) parts.push(`${r.keptManual} kept the category you chose`);
      const problem = r.error ?? r.summary?.error;
      setRestoreNote(`${parts.join(", ")}.${problem ? ` The AI step stopped: ${problem}. They keep the categories they had.` : ""}`);
      setSummary({ ...summary, deletedEarlier: [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const decline = async () => {
    if (!summary) return;
    setError(null);
    setBusy(true);
    try {
      await declineRestoreRows(summary.deletedEarlier);
      const n = summary.deletedEarlier.length;
      setRestoreNote(`${n === 1 ? "It was" : "They were"} not added. Importing again will not ask about ${n === 1 ? "it" : "them"}.`);
      setSummary({ ...summary, deletedEarlier: [], leftOut: summary.leftOut + n });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const skippedWhere = (summary?.alreadyIn ?? []).map((g) => `${g.count} in ${groupNames.get(g.groupId) ?? "another group"}`).join(", ");

  return (
    <View style={styles.page}>
      <AppHeader title="Import Statement" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body}>
        <T style={styles.text}>
          {
            "Choose the CSV, Excel (.xls, .xlsx) or PDF statement from your bank, or share it to this app from Mail or Files. For a locked PDF, save its password first under Config > Statement passwords. New transactions are categorised with AI from their UPI notes, using your own categories (anything that does not fit goes to Others : Uncategorised). A transaction that is already in any group is skipped, so it is never in two groups. Every new row in the file goes into the group chosen below."
          }
        </T>

        <ActiveAiLine />
        <SelectField
          label="Import into"
          value={groupName}
          options={groups.map((g) => g.name)}
          onChange={(name) => {
            groupTouched.current = true;
            setGroupId(groups.find((g) => g.name === name)?.id ?? MAIN_GROUP_ID);
          }}
          disabled={busy}
        />
        <UnlockGate>
          {sharedPending ? (
            <View style={{ gap: 8 }}>
              <T style={styles.text} numberOfLines={1}>
                Shared file: {sharedFileName(sharedPending)}
              </T>
              <Button
                label={busy ? "Working…" : `Import shared file into ${groupName}`}
                onPress={() => {
                  reset();
                  void start({ uri: sharedPending });
                }}
                disabled={busy}
              />
            </View>
          ) : null}
          <Button label={busy ? "Working…" : "Choose statement file"} onPress={pick} disabled={busy} />
        </UnlockGate>

        {busy ? (
          <View style={styles.progress}>
            <ActivityIndicator color={colors.primary} />
            <T style={styles.text}>{progress}</T>
          </View>
        ) : null}

        {error ? <T style={styles.error}>{error}</T> : null}
        {needsKey ? <Button label="Open Config" onPress={() => router.navigate("/config")} /> : null}

        {summary ? (
          <View style={styles.card}>
            <T weight="bold">{summary.error ? "Import stopped" : "Import finished"}</T>
            <T style={styles.text}>
              New transactions saved: {summary.imported} (into {importedInto.name})
            </T>
            <T style={styles.text}>
              Already imported (skipped): {summary.alreadyStored}
              {skippedWhere ? ` — ${skippedWhere}` : ""}
            </T>
            {summary.refsLocked > 0 ? (
              <T style={styles.text}>Matched by the UPI number you typed: {summary.refsLocked} (not added again, number now locked)</T>
            ) : null}
            {summary.amountDiffers.map((d) => (
              <T key={`${d.txnDate}-${d.bankPaise}-${d.entryPaise}`} style={styles.error}>
                {formatLongDate(d.txnDate)}: the bank has {formatRupees(d.bankPaise)}, your entry with the same UPI number has {formatRupees(d.entryPaise)}. It was
                not added. Correct your entry's amount and import again.
              </T>
            ))}
            {summary.leftOut > 0 ? <T style={styles.text}>Deleted earlier and left out, as you chose: {summary.leftOut}</T> : null}
            {summary.enriched > 0 ? (
              <T style={styles.text}>
                Filled in from this statement: {summary.enriched} payment{summary.enriched === 1 ? "" : "s"} that came from a bank SMS (full name, UPI note, balance)
                {summary.recategorised > 0 ? `; ${summary.recategorised} got a better category from the note` : ""}
              </T>
            ) : null}
            {summary.deletedEarlier.length > 0 ? (
              <View style={styles.deleted}>
                <T weight="medium" style={styles.text}>
                  {summary.deletedEarlier.length} transaction{summary.deletedEarlier.length === 1 ? " in this file was" : "s in this file were"}{" "}
                  deleted by you earlier. Add {summary.deletedEarlier.length === 1 ? "it" : "them"} to {importedInto.name}?
                </T>
                {summary.deletedEarlier.slice(0, 5).map((r) => (
                  <T key={r.dedupeKey} style={styles.small} numberOfLines={1}>
                    {formatLongDate(r.txnDate)} · {r.payee ?? "—"} · {formatRupees(r.amountPaise)}
                  </T>
                ))}
                {summary.deletedEarlier.length > 5 ? (
                  <T style={styles.small}>and {summary.deletedEarlier.length - 5} more</T>
                ) : null}
                <Button
                  label={`Add ${summary.deletedEarlier.length === 1 ? "it" : "them"} back and categorise`}
                  onPress={restore}
                  disabled={busy}
                />
                <TextButton label="Don't add, don't ask again" onPress={() => !busy && void decline()} />
                <T style={styles.small}>
                  Uses your selected AI to categorise afresh. A category you chose by hand is kept.
                </T>
              </View>
            ) : null}
            {restoreNote ? <T style={styles.text}>{restoreNote}</T> : null}
            {summary.duplicatesInFile > 0 ? (
              <T style={styles.text}>Repeated within the file (skipped): {summary.duplicatesInFile}</T>
            ) : null}
            {summary.skippedLines > 0 ? (
              <T style={styles.text}>Lines that were not transactions: {summary.skippedLines}</T>
            ) : null}
            {summary.notSaved > 0 ? (
              <T style={styles.error}>
                Not saved: {summary.notSaved}
                {summary.error ? ` — ${summary.error}` : ""}. Fix the cause and upload the same file again; saved rows
                will be skipped.
              </T>
            ) : null}
            {suggestionCount() > 0 ? (
              <View style={{ gap: 8 }}>
                <T style={styles.small}>
                  The AI could not place {suggestionCount()} of them, but has an idea where {suggestionCount() === 1 ? "it" : "they"} could go.
                  These ideas are kept only until you close the app.
                </T>
                <Button
                  label={`Review ${suggestionCount()} AI suggestion${suggestionCount() === 1 ? "" : "s"}`}
                  onPress={() => router.push("/suggestions")}
                  color={colors.importAction}
                />
              </View>
            ) : null}
            {unsuggestedCount() > 0 ? (
              <View style={{ gap: 8 }}>
                <T style={styles.small}>
                  The AI could not place {unsuggestedCount()} of them and has no idea where {unsuggestedCount() === 1 ? "it" : "they"} could go. Choose
                  {unsuggestedCount() === 1 ? " its" : " their"} category yourself.
                </T>
                <Button
                  label={`Choose a category for ${unsuggestedCount()}`}
                  onPress={() => router.push("/suggestions")}
                  color={colors.importAction}
                />
              </View>
            ) : null}
            <View style={styles.cardAction}>
              {importedInto.id === MAIN_GROUP_ID ? (
                <Button label="Continue to Home" onPress={() => router.navigate("/")} />
              ) : (
                <Button label={`Open ${importedInto.name}`} onPress={() => router.replace(`/groups/${importedInto.id}`)} />
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 16 },
  text: { fontSize: 15, lineHeight: 22, color: colors.text },
  small: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  deleted: { gap: 6, padding: 12, borderRadius: 8, backgroundColor: colors.primaryTint },
  progress: { flexDirection: "row", alignItems: "center", gap: 10 },
  error: { color: colors.error, fontSize: 15, lineHeight: 22 },
  cardAction: { marginTop: 10 },
  card: { backgroundColor: "#fff", padding: 16, borderRadius: 4, gap: 6, ...shadow.low },
});
