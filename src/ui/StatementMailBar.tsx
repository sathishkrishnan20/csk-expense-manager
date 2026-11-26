import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { countHeld } from "../db/heldTransactions";
import { useDataVersion } from "../import/dataVersion";
import { dismissMailNotice, useMailNotice } from "../import/mailNotice";
import { T } from "./Text";
import { colors } from "./theme";

// Lines at the top of Home about statements from email: possible duplicates waiting (until answered), and what the last collection
// did (until dismissed).
export function StatementMailBar() {
  const router = useRouter();
  const notice = useMailNotice();
  const dataVersion = useDataVersion();
  const [held, setHeld] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      countHeld().then((n) => alive && setHeld(n));
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dataVersion]),
  );

  return (
    <>
      {held > 0 ? (
        <Pressable style={[styles.bar, styles.body]} onPress={() => router.push("/held")} accessibilityRole="button">
          <MaterialIcons name="content-copy" size={22} color={colors.primary} />
          <T style={styles.text}>
            {held} possible duplicate{held === 1 ? "" : "s"} from your bank statement {held === 1 ? "is" : "are"} not counted yet. Tap to review.
          </T>
        </Pressable>
      ) : null}
      {notice ? (
        <View style={styles.bar}>
          <Pressable
            style={styles.body}
            onPress={() => router.navigate({ pathname: "/config", params: { open: "savingsMail", at: String(Date.now()) } })}
            accessibilityRole="button"
          >
            <MaterialIcons name={notice.isError ? "error-outline" : "mark-email-read"} size={22} color={notice.isError ? colors.error : colors.primary} />
            <T style={styles.text}>{notice.text}</T>
          </Pressable>
          <Pressable onPress={dismissMailNotice} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Dismiss">
            <MaterialIcons name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "flex-start", margin: 12, marginBottom: 0, borderRadius: 8, backgroundColor: colors.primaryTint },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 12 },
  text: { flex: 1, fontSize: 13, lineHeight: 18 },
  close: { padding: 12 },
});
