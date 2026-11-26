import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { listHeld, resolveHeld, type HeldRow, type HeldSide } from "../db/heldTransactions";
import { formatLongDate, formatRupees } from "../domain/format";
import { bumpDataVersion } from "../import/dataVersion";
import { AppHeader } from "../ui/Header";
import { T } from "../ui/Text";
import { Button, TextButton } from "../ui/forms";
import { useGoBack } from "../ui/useGoBack";
import { colors, shadow } from "../ui/theme";

const lineOf = (s: HeldSide) =>
  [formatLongDate(s.txnDate), s.payee || s.description || "No name", formatRupees(s.amountPaise), s.groupName].filter(Boolean).join(" · ");

// Rows from an emailed bank statement that look like an entry already here (same amount, a few days apart). Neither answer deletes
// the owner's own entry.
export default function HeldDuplicates() {
  const goBack = useGoBack();
  const router = useRouter();
  const [rows, setRows] = useState<HeldRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => listHeld().then(setRows), []);
  useFocusEffect(
    useCallback(() => {
      load().catch((err) => setError(String(err)));
    }, [load]),
  );

  const answer = async (id: string, add: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await resolveHeld(id, add);
      bumpDataVersion();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <AppHeader title="Possible duplicates" onBack={goBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <T style={styles.note}>
          These came in your bank statement and look like an entry you already have. They are not counted until you answer. "Same one" keeps
          your entry and leaves the statement's row out for good; "Add it" counts both.
        </T>
        {error ? <T style={styles.error}>{error}</T> : null}
        {rows && rows.length === 0 ? (
          <>
            <T style={styles.note}>Nothing is waiting.</T>
            <TextButton label="Go to Home" onPress={() => router.navigate("/")} />
          </>
        ) : null}
        {rows?.map((r) => (
          <View key={r.id} style={styles.card}>
            <T style={styles.label}>In the bank statement ({r.direction === "debit" ? "paid" : "received"})</T>
            <T style={styles.line}>{lineOf(r)}</T>
            <T style={styles.label}>Looks like your entry</T>
            <T style={styles.line}>{r.entry ? `${lineOf(r.entry)}${r.entry.deleted ? " (deleted since)" : ""}` : "That entry is no longer there."}</T>
            <View style={styles.actions}>
              <Button label="Same one" onPress={() => void answer(r.id, false)} disabled={busy} />
              <Button label="Add it" onPress={() => void answer(r.id, true)} disabled={busy} color={colors.importAction} />
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  body: { padding: 16, gap: 12 },
  note: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  error: { color: colors.error, fontSize: 14 },
  card: { backgroundColor: "#fff", borderRadius: 4, padding: 14, gap: 4, ...shadow.low },
  label: { color: colors.textSecondary, fontSize: 12 },
  line: { fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end", marginTop: 8 },
});
