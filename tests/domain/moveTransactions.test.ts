import { test } from "node:test";
import assert from "node:assert/strict";
import { bankKeyOf, scopedKey } from "../../src/domain/groups";
import { describeMove, planMove } from "../../src/domain/moveTransactions";

const GROUPS = [
  { id: "main", parentId: null },
  { id: "g-trip", parentId: "main" },
  { id: "g-hotel", parentId: "g-trip" },
  { id: "g-other", parentId: null },
];

test("rows already in the target stay, and an entry never moves into the group made from it", () => {
  const rows = [
    { id: "a", groupId: "main", createdGroupId: null },
    { id: "b", groupId: "g-other", createdGroupId: null },
    { id: "c", groupId: "main", createdGroupId: "g-trip" },
  ];
  assert.deepEqual(planMove(rows, "g-other", GROUPS), { ids: ["a", "c"], alreadyThere: 1, intoOwnGroup: 0, createdGroups: 1 });
  assert.deepEqual(planMove(rows, "g-trip", GROUPS), { ids: ["a", "b"], alreadyThere: 0, intoOwnGroup: 1, createdGroups: 0 });
  assert.equal(planMove(rows, "g-hotel", GROUPS).intoOwnGroup, 1); // inside the group it made
});

test("the confirmation says what will happen", () => {
  assert.deepEqual(describeMove({ ids: ["a"], alreadyThere: 2, intoOwnGroup: 0, createdGroups: 0 }, "Trip"), ["1 entry will move to Trip.", "2 entries already there."]);
  assert.deepEqual(describeMove({ ids: [], alreadyThere: 1, intoOwnGroup: 0, createdGroups: 0 }, "Trip"), ["Nothing to move to Trip.", "1 entry already there."]);
});

test("the bank's key is found inside a stored key, and other keys are left alone", () => {
  for (const key of ["upi:629618527541:D", "row:2026-10-25|C|50000|269965|neft|refund"]) {
    assert.equal(bankKeyOf(scopedKey("main", key)), key);
    assert.equal(bankKeyOf(scopedKey("g-x", key)), key);
  }
  assert.equal(bankKeyOf("sip|INF000|2026-11-05|100000|1"), "sip|INF000|2026-11-05|100000|1");
});
