// Cloudflare Worker that stores the app's encrypted backups, and (see mail.ts) keeps statement PDFs that arrive by email until the app collects them. It never sees anything it can read: the app compresses and
// encrypts the backup on the phone and names it with a hash, so the Worker only keeps one opaque text blob per hash.
//
//   PUT    /backup/<id>/<day>?keep=N  save the copy of that day (yyyy-mm-dd, replacing it), then keep only the newest N copies
//   GET    /backup/<id>/list          the copies, newest first: { copies: [{ day, updatedAt, size }] }
//   GET    /backup/<id>/<day>         one copy ("earlier" is the single copy an older app made), or 404
//   GET    /backup/<id>               the newest copy, or 404          <id> = 64 lowercase hex characters
//   PUT    /backup/<id>               save (replace) the single copy, as an older app does
//   DELETE /backup/<id>               remove every copy
//   GET /mail/<token>, GET and DELETE /mail/<token>/<id>   the savings inbox (mail.ts)
//
// Deploy with `npx wrangler deploy` from this folder (see README.md).
import { handleMail, receiveEmail, type EmailLike } from "./mail";

// The part of Cloudflare KV that is used, so the handler can be tested without Cloudflare.
export interface KvLike {
  get(key: string): Promise<string | null>;
  getWithMetadata<M>(key: string): Promise<{ value: string | null; metadata: M | null }>;
  put(key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string }): Promise<{ keys: { name: string; metadata?: unknown }[] }>;
}

export interface Env {
  BACKUPS: KvLike;
  FORWARD_TO?: string; // a secret: the owner's own address, where mail that is not a statement is passed on (see mail.ts)
  ALLOWED_SENDERS?: string; // optional: the sender domains whose PDFs are kept
}

interface BackupMetadata {
  updatedAt: string;
  size?: number;
}

export interface Copy {
  day: string; // yyyy-mm-dd, or "earlier"
  updatedAt: string;
  size: number; // characters stored
}

const copyKey = (id: string, day: string): string => (day === EARLIER ? id : `v:${id}:${day}`);

// Every copy of one id, newest first.
async function copiesOf(env: Env, id: string): Promise<Copy[]> {
  const listed = await env.BACKUPS.list({ prefix: `v:${id}:` });
  const copies = listed.keys.map((k) => {
    const meta = k.metadata as BackupMetadata | undefined;
    return { day: k.name.slice(`v:${id}:`.length), updatedAt: meta?.updatedAt ?? "", size: meta?.size ?? 0 };
  });
  const earlier = await env.BACKUPS.getWithMetadata<BackupMetadata>(id);
  if (earlier.value !== null) copies.push({ day: EARLIER, updatedAt: earlier.metadata?.updatedAt ?? "", size: earlier.value.length });
  return copies.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.day.localeCompare(a.day));
}

// The sealed backup in a PUT, or the reply that refuses it.
async function bodyOf(request: Request): Promise<string | Response> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_CHARS) return reply(413, "This backup is too large.");
  const body = await request.text();
  if (body.length > MAX_BODY_CHARS) return reply(413, "This backup is too large.");
  if (!BODY.test(body)) return reply(400, "This is not a backup from the app.");
  return body;
}

async function sendCopy(env: Env, id: string, day: string): Promise<Response> {
  const { value, metadata } = await env.BACKUPS.getWithMetadata<BackupMetadata>(copyKey(id, day));
  if (value === null) return reply(404, "No backup found");
  return reply(200, value, { "content-type": "text/plain", "x-updated-at": metadata?.updatedAt ?? "" });
}

// Saves the day's copy first and only then removes the oldest ones over the limit, so a failure never leaves fewer good copies.
// Nothing expires by time: a copy goes only when a newer one has been saved.
async function saveCopy(env: Env, id: string, day: string, body: string, keep: number | null): Promise<void> {
  const updatedAt = new Date().toISOString();
  await env.BACKUPS.put(copyKey(id, day), body, { metadata: { updatedAt, size: body.length } satisfies BackupMetadata });
  if (keep === null) return;
  // KV lists can lag, so the copy just saved is put in by hand.
  const others = (await copiesOf(env, id)).filter((c) => c.day !== day);
  for (const old of others.slice(keep - 1)) await env.BACKUPS.delete(copyKey(id, old.day));
}

// Same number as MAX_UPLOAD_CHARS in the app (src/domain/cloudBackup.ts). KV itself allows 25 MiB per value.
export const MAX_BODY_CHARS = 10_000_000;

const ID = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
// Same number as MAX_COPIES in the app (src/domain/cloudBackup.ts).
export const MAX_COPIES = 30;
// The single copy made before copies were dated (or by an older app): stored under the id itself, listed as this day.
const EARLIER = "earlier";
// Sealed backups start with the bytes "EMB" and format 1, which is "RU1CA" in base64. Anything else is not from the app.
const BODY = /^RU1CA[A-Za-z0-9+/]+={0,2}$/;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-expose-headers": "x-updated-at",
  "cache-control": "no-store",
};

const reply = (status: number, body: BodyInit | null = null, extra: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: { ...CORS, ...extra } });

export async function handle(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return reply(204);

  const { pathname } = new URL(request.url);
  if (pathname === "/") return reply(200, "CSK Manager backup server", { "content-type": "text/plain" });

  const mail = await handleMail(request.method, pathname, env, reply);
  if (mail) return mail;

  const match = /^\/backup\/([^/]+)(?:\/([^/]+))?$/.exec(pathname);
  if (!match || !ID.test(match[1])) return reply(404, "Not found");
  const [, id, part] = match;

  if (part === "list") {
    if (request.method !== "GET") return reply(405, "Method not allowed", { allow: "GET, OPTIONS" });
    return reply(200, JSON.stringify({ copies: await copiesOf(env, id) }), { "content-type": "application/json" });
  }
  if (part !== undefined) {
    if (!DAY.test(part) && part !== EARLIER) return reply(404, "Not found");
    if (request.method === "GET") return sendCopy(env, id, part);
    if (request.method !== "PUT" || part === EARLIER) return reply(405, "Method not allowed", { allow: "GET, PUT, OPTIONS" });
    const asked = new URL(request.url).searchParams.get("keep");
    const keep = asked === null ? null : Number(asked);
    if (keep !== null && !(Number.isInteger(keep) && keep >= 1 && keep <= MAX_COPIES)) return reply(400, "keep must be from 1 to 30.");
    const body = await bodyOf(request);
    if (typeof body !== "string") return body;
    await saveCopy(env, id, part, body, keep);
    return reply(200, "Saved");
  }

  switch (request.method) {
    case "PUT": {
      const body = await bodyOf(request);
      if (typeof body !== "string") return body;
      await env.BACKUPS.put(id, body, { metadata: { updatedAt: new Date().toISOString() } satisfies BackupMetadata });
      return reply(200, "Saved");
    }
    case "GET": {
      const [newest] = await copiesOf(env, id);
      return newest ? sendCopy(env, id, newest.day) : reply(404, "No backup found");
    }
    case "DELETE":
      for (const copy of await copiesOf(env, id)) await env.BACKUPS.delete(copyKey(id, copy.day));
      await env.BACKUPS.delete(id);
      return reply(200, "Deleted");
    default:
      return reply(405, "Method not allowed", { allow: "GET, PUT, DELETE, OPTIONS" });
  }
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
  email: async (message: EmailLike, env: Env): Promise<void> => {
    await receiveEmail(message, env);
  },
};
