import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { listGroupsWithBalances } from "../db/groups";
import { flattenTree, type GroupWithBalance } from "../domain/groups";
import { describeMove, planMove, type MovePlan, type MovingRow } from "../domain/moveTransactions";
import { T } from "./Text";
import { Sheet, TextButton } from "./forms";
import { colors } from "./theme";

// "Move" on selected entries: pick an open group, then confirm. The confirmation stays inside the same sheet, because an
// alert raised while a sheet is closing can be lost on iOS.
export function MoveSheet({
  visible,
  rows,
  onClose,
  onMove,
}: {
  visible: boolean;
  rows: MovingRow[];
  onClose: () => void;
  onMove: (ids: string[], groupId: string, groupName: string) => void;
}) {
  const [groups, setGroups] = useState<GroupWithBalance[]>([]);
  const [target, setTarget] = useState<{ id: string; name: string; plan: MovePlan } | null>(null);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setTarget(null);
    listGroupsWithBalances().then((all) => alive && setGroups(all));
    return () => {
      alive = false;
    };
  }, [visible]);

  const choices = flattenTree(groups.filter((g) => g.status === "ACTIVE"));

  return (
    <Sheet visible={visible} title={target ? `Move to ${target.name}` : "Move to group"} onClose={onClose}>
      {target ? (
        <>
          <View style={styles.lines}>
            {describeMove(target.plan, target.name).map((line) => (
              <T key={line} style={styles.line}>
                {line}
              </T>
            ))}
          </View>
          <View style={styles.actions}>
            <TextButton label="Back" onPress={() => setTarget(null)} />
            {target.plan.ids.length > 0 ? <TextButton label="Move" onPress={() => onMove(target.plan.ids, target.id, target.name)} /> : null}
          </View>
        </>
      ) : (
        <FlatList
          data={choices}
          keyExtractor={(item) => item.group.id}
          style={{ maxHeight: 380 }}
          renderItem={({ item: { group, depth } }) => (
            <Pressable
              onPress={() => setTarget({ id: group.id, name: group.name, plan: planMove(rows, group.id, groups) })}
              style={styles.option}
            >
              <T>{`${"– ".repeat(depth)}${group.name}`}</T>
            </Pressable>
          )}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  lines: { paddingHorizontal: 16, gap: 8, paddingBottom: 8 },
  line: { fontSize: 15, lineHeight: 22, color: colors.text },
  actions: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 8, paddingBottom: 4 },
  option: { paddingHorizontal: 16, paddingVertical: 14 },
});
