import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { deleteBackup, downloadCopy, listCopies, uploadCopy } from "../../src/cloud/client";
import { MAX_COPIES, NONCE_BYTES, SECRET_BYTES, deriveKeys, fromUploadBody, hasNothingToBackUp, parseCopies, toUploadBody } from "../../src/domain/cloudBackup";
import { handle, MAX_COPIES as SERVER_MAX_COPIES } from "../../server/src/worker";
import { fakeKv } from "../server/fakeKv";

const BASE = "https://backup.example.workers.dev";

// A fetch that goes straight into the Worker code with an in-memory store, so the app side and server side are tested together.
function serverFetch() {
  const kv = fakeKv();
  const data = kv.data;
  const fetchFn = ((url: string, init?: RequestInit) => handle(new Request(url, init), { BACKUPS: kv })) as typeof fetch;
  return { fetchFn, data };
}

const bytes = (n: number) => new Uint8Array(randomBytes(n));

// The same stored data behind a second Worker call, as an older app would reach it.
const fakeKvOver = (data: Map<string, { value: string; metadata: unknown }>) => {
  const kv = fakeKv();
  return {
    ...kv,
    put: async (key: string, value: string, options?: { metadata?: unknown }) => void data.set(key, { value, metadata: options?.metadata }),
  };
};

const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
const seal = (text: string, keys: ReturnType<typeof deriveKeys>) => toUploadBody(text, keys, bytes(NONCE_BYTES));
// Each upload gets its own moment, as on different days.
const tick = () => new Promise((resolve) => setTimeout(resolve, 3));

test("a copy per day, the same day replaced, and another phone with the code reads any of them", async () => {
  const { fetchFn } = serverFetch();
  const secret = bytes(SECRET_BYTES);
  const phoneA = deriveKeys(secret);

  await uploadCopy(BASE, phoneA.id, day(1), 7, seal("first", phoneA), fetchFn);
  await tick();
  await uploadCopy(BASE, phoneA.id, day(2), 7, seal("second", phoneA), fetchFn);
  await tick();
  await uploadCopy(BASE, phoneA.id, day(2), 7, seal("second again", phoneA), fetchFn);

  const phoneB = deriveKeys(secret); // another phone, only the code typed in
  const copies = await listCopies(BASE, phoneB.id, fetchFn);
  assert.deepEqual(copies.map((c) => c.day), [day(2), day(1)]);
  assert.equal(fromUploadBody((await downloadCopy(BASE, phoneB.id, day(2), fetchFn))!.body, phoneB), "second again");
  assert.equal(fromUploadBody((await downloadCopy(BASE, phoneB.id, day(1), fetchFn))!.body, phoneB), "first");
});

test("only the newest copies are kept, however long ago the others were made, and only a new copy removes one", async () => {
  const { fetchFn, data } = serverFetch();
  const keys = deriveKeys(bytes(SECRET_BYTES));
  for (const n of [1, 2, 3]) {
    await uploadCopy(BASE, keys.id, day(n), 3, seal(`d${n}`, keys), fetchFn);
    await tick();
  }
  await uploadCopy(BASE, keys.id, "2027-01-15", 3, seal("much later", keys), fetchFn);
  assert.deepEqual((await listCopies(BASE, keys.id, fetchFn)).map((c) => c.day), ["2027-01-15", day(3), day(2)]);
  assert.equal(data.size, 3);

  await tick();
  await uploadCopy(BASE, keys.id, "2027-01-16", 1, seal("fewer", keys), fetchFn); // the owner lowered the number
  assert.deepEqual((await listCopies(BASE, keys.id, fetchFn)).map((c) => c.day), ["2027-01-16"]);
});

test("the single copy from an older app is listed, can be read, and ages out like the others", async () => {
  const { fetchFn, data } = serverFetch();
  const keys = deriveKeys(bytes(SECRET_BYTES));
  await handle(new Request(`${BASE}/backup/${keys.id}`, { method: "PUT", body: seal("old", keys) }), { BACKUPS: { ...fakeKvOver(data) } });
  assert.deepEqual((await listCopies(BASE, keys.id, fetchFn)).map((c) => c.day), ["earlier"]);
  assert.equal(fromUploadBody((await downloadCopy(BASE, keys.id, "earlier", fetchFn))!.body, keys), "old");
  await tick();
  await uploadCopy(BASE, keys.id, day(5), 2, seal("a", keys), fetchFn);
  await tick();
  await uploadCopy(BASE, keys.id, day(6), 2, seal("b", keys), fetchFn);
  assert.deepEqual((await listCopies(BASE, keys.id, fetchFn)).map((c) => c.day), [day(6), day(5)]);
});

test("the server never holds the plain text, the secret or the key", async () => {
  const { fetchFn, data } = serverFetch();
  const secret = bytes(SECRET_BYTES);
  const keys = deriveKeys(secret);
  await uploadCopy(BASE, keys.id, day(1), 7, seal("Payee,Amount\nSATHISH KR,1355", keys), fetchFn);

  const [[id, entry]] = [...data];
  const stored = Buffer.from(entry.value, "base64").toString("latin1");
  assert.ok(!stored.includes("SATHISH"));
  assert.ok(!entry.value.includes("SATHISH"));
  assert.ok(!id.includes(Buffer.from(secret).toString("hex")));
  assert.ok(!id.includes(Buffer.from(keys.key).toString("hex")));
});

test("someone else's code finds nothing, and deleting removes every copy", async () => {
  const { fetchFn, data } = serverFetch();
  const mine = deriveKeys(bytes(SECRET_BYTES));
  await uploadCopy(BASE, mine.id, day(1), 7, seal("a", mine), fetchFn);
  await uploadCopy(BASE, mine.id, day(2), 7, seal("b", mine), fetchFn);
  assert.deepEqual(await listCopies(BASE, deriveKeys(bytes(SECRET_BYTES)).id, fetchFn), []);
  await deleteBackup(BASE, mine.id, fetchFn);
  assert.equal(data.size, 0);
  assert.equal(await downloadCopy(BASE, mine.id, day(1), fetchFn), null);
});

test("errors from the server and the network become readable messages", async () => {
  const status = (code: number, text = "") => (async () => new Response(text, { status: code })) as unknown as typeof fetch;
  const id = "a".repeat(64);
  await assert.rejects(uploadCopy(BASE, id, day(1), 7, "x", status(413)), /too large/);
  await assert.rejects(uploadCopy(BASE, id, day(1), 7, "x", status(429)), /busy/);
  await assert.rejects(uploadCopy(BASE, id, day(1), 7, "x", status(500, "boom")), /error \(500: boom\)/);
  await assert.rejects(uploadCopy(BASE, id, day(1), 7, "x", status(404)), /out of date/);
  await assert.rejects(listCopies(BASE, id, status(404)), /out of date/);
  await assert.rejects(downloadCopy(BASE, id, day(1), status(503)), /503/);
  await assert.rejects(deleteBackup(BASE, id, status(500)), /500/);
  const offline = (async () => {
    throw new TypeError("Network request failed");
  }) as unknown as typeof fetch;
  await assert.rejects(listCopies(BASE, id, offline), /Could not reach the backup server/);
});

test("the number of copies, and an app with nothing in it", () => {
  assert.equal(MAX_COPIES, SERVER_MAX_COPIES);
  assert.deepEqual(["7", "1", "30", "0", "31", "2.5", "", null].map(parseCopies), [7, 1, 30, null, null, null, null, null]);
  const empty = { transactions: [], gifts: [], assets: [], journeys: [], savings: { months: [], accounts: [], holdings: [] }, monthTemplate: { lines: [] } };
  assert.equal(hasNothingToBackUp(empty), true);
  assert.equal(hasNothingToBackUp({ ...empty, gifts: [1] }), false);
});
