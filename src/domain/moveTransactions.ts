// Moving selected entries to another group: which of them move, and what to tell the owner before they do.

import { descendantIds, type Linked } from "./groups";

export interface MovingRow {
  id: string;
  groupId: string;
  createdGroupId: string | null;
}

export interface MovePlan {
  ids: string[]; // the entries that will move
  alreadyThere: number;
  intoOwnGroup: number; // left where they are: the target is the group the entry created, or one inside it
  createdGroups: number; // moving entries that created a group; that group stays where it is
}

export function planMove(rows: readonly MovingRow[], targetId: string, groups: readonly Linked[]): MovePlan {
  const plan: MovePlan = { ids: [], alreadyThere: 0, intoOwnGroup: 0, createdGroups: 0 };
  const exists = new Set(groups.map((g) => g.id));
  for (const row of rows) {
    const own = row.createdGroupId;
    if (row.groupId === targetId) plan.alreadyThere++;
    else if (own && (own === targetId || descendantIds(groups, own).has(targetId))) plan.intoOwnGroup++;
    else {
      plan.ids.push(row.id);
      if (own && exists.has(own)) plan.createdGroups++;
    }
  }
  return plan;
}

const entries = (n: number) => `${n} entr${n === 1 ? "y" : "ies"}`;

export function describeMove(plan: MovePlan, targetName: string): string[] {
  const lines = [plan.ids.length > 0 ? `${entries(plan.ids.length)} will move to ${targetName}.` : `Nothing to move to ${targetName}.`];
  if (plan.alreadyThere > 0) lines.push(`${entries(plan.alreadyThere)} already there.`);
  if (plan.intoOwnGroup > 0) lines.push(`${entries(plan.intoOwnGroup)} cannot move into the group made from it.`);
  if (plan.createdGroups > 0) {
    lines.push(`${entries(plan.createdGroups)} created a group. The group stays where it is, so check the balances afterwards.`);
  }
  return lines;
}
