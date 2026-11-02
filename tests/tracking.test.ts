import assert from "node:assert/strict";
import * as tracking from "../convex/tracking";
import * as users from "../convex/users";
import { canViewAll, validateTrackingRows, validatePageRows, trackingDay } from "../src/lib/tracking";
import { pageOf } from "../career141-browser-tracker/core.js";

// Run the real Convex handlers against an in-memory database.
type Row = Record<string, any>;
const tables = new Map<string, Row[]>();
const table = (name: string) => { if (!tables.has(name)) tables.set(name, []); return tables.get(name)!; };
let sequence = 0;
const db = {
  get: async (id: string) => structuredClone([...tables.values()].flat().find(r => r._id === id) ?? null),
  insert: async (name: string, data: Row) => { const id = `${name}:${++sequence}`; table(name).push({ ...structuredClone(data), _id: id }); return id; },
  patch: async (id: string, data: Row) => Object.assign([...tables.values()].flat().find(r => r._id === id)!, structuredClone(data)),
  delete: async (id: string) => { for (const rows of tables.values()) { const i = rows.findIndex(r => r._id === id); if (i >= 0) rows.splice(i, 1); } },
  query: (name: string) => {
    const predicates: ((row: Row) => boolean)[] = [];
    const result = () => structuredClone(table(name).filter(r => predicates.every(p => p(r))));
    const query = {
      withIndex: (_: string, apply: (q: any) => unknown) => {
        const q = { eq: (key: string, value: unknown) => { predicates.push(r => r[key] === value); return q; }, lt: (key: string, value: number) => { predicates.push(r => r[key] < value); return q; } };
        apply(q); return query;
      }, collect: async () => result(), unique: async () => result()[0] ?? null, first: async () => result()[0] ?? null, take: async (count: number) => result().slice(0, count),
    };
    return query;
  },
};
const ctx = { db };
const run = (mod: any, name: string, args: Row) => mod[name]._handler(ctx, args);
const track = (name: keyof typeof tracking, args: Row) => run(tracking, name, args);
const account = (name: keyof typeof users, args: Row) => run(users, name, args);

assert.deepEqual(["admin", "lead", "user", "other"].map(canViewAll), [true, true, false, false]);

// The first admin is created once, and only into an empty table.
await account("bootstrap", { email: "Boss@career141.com" });
await account("bootstrap", { email: "second@career141.com" });
assert.equal(table("users").length, 1, "bootstrap runs only while there are no users");
assert.equal(table("users")[0].role, "admin");
const admin = table("users")[0]._id;

// User management is admin-only and validated.
const save = (actorId: string, over: Row = {}) => account("save", { actorId, email: "ana@career141.com", name: "Ana", role: "user", isActive: true, ...over });
await save(admin);
await save(admin, { email: "lee@career141.com", name: "Lee", role: "lead" });
const ana = table("users").find(u => u.email === "ana@career141.com")!._id;
const lee = table("users").find(u => u.email === "lee@career141.com")!._id;
await assert.rejects(() => save(ana), /Only admins/);
await assert.rejects(() => save(lee), /Only admins/);
await assert.rejects(() => save(admin, { email: "x@example.com" }), /Career141/);
await assert.rejects(() => save(admin, { email: "boss@career141.com", name: "Boss", role: "user" }), /own admin access/);
await assert.rejects(() => save(admin, { email: "boss@career141.com", name: "Boss", role: "admin", isActive: false }), /own admin access/);
assert.equal((await account("lookupByEmail", { email: " ANA@career141.com " }))._id, ana, "email lookup ignores case and spaces");
assert.equal((await account("list", { actorId: admin })).length, 3);
assert.deepEqual((await account("list", { actorId: ana })).map((u: Row) => u._id), [ana], "a user is shown only themselves");

// Row validation.
const now = Date.now();
const row = { date: trackingDay(now), domain: "web.whatsapp.com", foregroundMs: 10000, activeMs: 8000, idleMs: 2000, clicks: 3, scrolls: 2, movementSeconds: 4, lastSeen: now };
assert.throws(() => validateTrackingRows([{ ...row, domain: "web.whatsapp.com/private?message=secret" }]), /domains only/);
assert.throws(() => validateTrackingRows([{ ...row, clicks: -1 }]), /Invalid activity/);
assert.throws(() => validateTrackingRows([{ ...row, activeMs: 9999 }]), /daily totals/);
assert.throws(() => validateTrackingRows([{ ...row, date: "2020-01-01" }]), /30 days/);
const stripped = validateTrackingRows([{ ...row, userId: admin, name: "Forged", fullUrl: "secret" }])[0];
assert.equal("userId" in stripped, false);
assert.equal("fullUrl" in stripped, false);

// What a page is recorded as: path plus an allowlisted query, never fragments, search terms or ids.
const pageCases: [string, { domain: string; path: string } | null][] = [
  ["https://www.youtube.com/watch?v=abc123&list=PL1&t=5s#x", { domain: "youtube.com", path: "/watch?v=abc123" }],
  ["https://m.youtube.com/watch?v=abc123", { domain: "m.youtube.com", path: "/watch?v=abc123" }],
  ["https://www.linkedin.com/in/jane-doe-1a2b3c/?trk=public", { domain: "linkedin.com", path: "/in/jane-doe-1a2b3c/" }],
  ["https://www.google.com/search?q=private+thing", { domain: "google.com", path: "/search" }],
  ["https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#heading=h.1", { domain: "docs.google.com", path: "/document/d/*/edit" }],
  ["https://example.com/reset/ABCDEFGHIJKLMNOPQRSTUVWXYZab12?token=x", { domain: "example.com", path: "/reset/*" }],
  ["https://news.example.com/a-very-long-article-title-about-things", { domain: "news.example.com", path: "/a-very-long-article-title-about-things" }],
  ["https://mail.google.com/mail/u/0/#inbox/FMfcg", null],
  ["https://outlook.office.com/mail/", null],
  ["https://vault.bitwarden.com/", null],
  ["chrome://extensions", null], ["about:blank", null], ["not a url", null],
];
for (const [url, expected] of pageCases) assert.deepEqual(pageOf(url), expected, url);

// Page rows are re-checked on the server with the same rules.
const goodPage = { ...row, domain: "youtube.com", path: "/watch?v=abc", title: "A video" };
assert.deepEqual(validatePageRows(undefined), [], "an older extension that sends no pages still works");
assert.equal(validatePageRows([{ ...goodPage, title: "A\u0000 \nvideo", userId: "x" }])[0].title, "A   video", "control characters are stripped");
assert.equal("userId" in validatePageRows([{ ...goodPage, userId: "x" }])[0], false);
for (const bad of [
  { path: "/watch?v=abc#t=1" }, { path: "/watch?v=abc&list=PL1" }, { path: "watch" }, { path: "/a b" }, { path: "/" + "a".repeat(300) },
  { domain: "example.com", path: "/search?q=secret" }, { domain: "mail.google.com", path: "/mail/u/0/" }, { domain: "www.youtube.com" },
  { path: "/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" }, { title: 5 }, { activeMs: 1 },
]) assert.throws(() => validatePageRows([{ ...goodPage, ...bad }]), /page paths|page title|daily totals/, JSON.stringify(bad));
assert.throws(() => validatePageRows(Array.from({ length: 101 }, () => goodPage)), /at most 100/);

// Pairing and uploads: identity comes from the pairing, retries never double count.
const upload = (tokenHash: string, rows: Row[]) => track("upload", { tokenHash, rows, enabled: true });
assert.equal((await upload("unknown", [row])).ok, false);
await track("pair", { actorId: ana, tokenHash: "ana-token" });
await track("pair", { actorId: ana, tokenHash: "ana-token" });
assert.equal(table("trackingDevices").length, 1, "repeating sign-in confirmation is idempotent");
await assert.rejects(() => track("pair", { actorId: lee, tokenHash: "ana-token" }), /new browser sign-in/);
await upload("ana-token", [row]); await upload("ana-token", [row]);
assert.equal(table("trackingRows").length, 1);
assert.equal(table("trackingRows")[0].clicks, 3, "retries do not double count");
assert.equal(table("trackingRows")[0].userId, ana, "identity comes from pairing");
await upload("ana-token", [{ ...row, foregroundMs: 11000, activeMs: 9000, clicks: 5, lastSeen: now + 1000 }]);
await upload("ana-token", [row]);
assert.equal(table("trackingRows")[0].clicks, 5, "stale uploads cannot roll totals back");
await track("pair", { actorId: lee, tokenHash: "lee-token" });
await upload("lee-token", [{ ...row, domain: "mail.google.com" }]);

// Reports: admins and leads see everyone, a user only themselves.
for (const actor of [admin, lee]) {
  assert.equal((await track("report", { actorId: actor, date: row.date })).rows.length, 2);
  assert.equal((await track("report", { actorId: actor, date: row.date, userId: ana })).rows.length, 1);
}
const own = await track("report", { actorId: ana, date: row.date });
assert.equal(own.rows.length, 1, "a user's report holds only their rows");
const forged = await track("report", { actorId: ana, date: row.date, userId: lee });
assert.deepEqual(forged.rows.map((r: Row) => r.userId), [ana], "a user cannot ask for someone else");
assert.deepEqual(forged.devices.map((d: Row) => d.userId), [ana], "nor see someone else's devices");
assert.equal("tokenHash" in own.devices[0], false);
await assert.rejects(() => track("report", { actorId: "nobody", date: row.date }), /unavailable/);
await assert.rejects(() => track("report", { actorId: ana, date: "2020-01-01" }), /30 days/);

// Pages: stored per page, merged across a person's browsers, longest first, readable only by the right people.
const page = (path: string, over: Row = {}) => ({ date: row.date, domain: "youtube.com", path, title: `Video ${path}`, foregroundMs: 600000, activeMs: 500000, idleMs: 100000, clicks: 1, scrolls: 2, movementSeconds: 3, lastSeen: now, ...over });
const uploadPages = (tokenHash: string, pages: Row[]) => track("upload", { tokenHash, rows: [], pages, enabled: true });
const pagesOf = (actorId: string, userId: string, over: Row = {}) => track("pages", { actorId, date: row.date, userId, domain: "youtube.com", offset: 0, limit: 10, ...over });
assert.equal((await uploadPages("ana-token", [page("/watch?v=a"), page("/watch?v=b", { foregroundMs: 300000, activeMs: 300000, idleMs: 0 }), page("/watch?v=c", { foregroundMs: 100000, activeMs: 100000, idleMs: 0 })])).ok, true);
await uploadPages("ana-token", [page("/watch?v=a")]);
assert.equal(table("trackingPages").length, 3, "replaying an upload adds no pages");
await uploadPages("ana-token", [page("/watch?v=a", { foregroundMs: 1000, activeMs: 1000, idleMs: 0, lastSeen: now - 1000 })]);
assert.equal(table("trackingPages").find(p => p.path === "/watch?v=a")!.foregroundMs, 600000, "a stale upload cannot roll a page back");
await assert.rejects(() => uploadPages("ana-token", [page("/watch?v=a#frag")]), /page paths/);
await track("pair", { actorId: ana, tokenHash: "ana-token-2" });
await uploadPages("ana-token-2", [page("/watch?v=a", { foregroundMs: 60000, activeMs: 60000, idleMs: 0, title: "Video A (laptop)" })]);
const list = await pagesOf(ana, ana);
assert.equal(list.total, 3);
assert.deepEqual(list.pages.map((p: Row) => p.path), ["/watch?v=a", "/watch?v=b", "/watch?v=c"], "longest first");
assert.equal(list.pages[0].foregroundMs, 660000, "a person's browsers are merged");
assert.equal("lastSeen" in list.pages[0], false);
assert.deepEqual((await pagesOf(ana, ana, { offset: 1, limit: 1 })).pages.map((p: Row) => p.path), ["/watch?v=b"], "pagination");
assert.equal((await pagesOf(ana, ana, { offset: 5 })).pages.length, 0);
await uploadPages("lee-token", [page("/watch?v=lee")]);
assert.equal((await pagesOf(lee, ana)).total, 3, "a lead can read anyone's pages");
assert.equal((await pagesOf(admin, ana)).total, 3, "an admin can read anyone's pages");
assert.deepEqual((await pagesOf(ana, lee)).pages.map((p: Row) => p.path).sort(), ["/watch?v=a", "/watch?v=b", "/watch?v=c"], "a user asking for someone else still gets only their own pages");
assert.equal((await pagesOf(ana, ana, { domain: "example.com" })).total, 0, "other websites have their own lists");
await assert.rejects(() => pagesOf(ana, ana, { date: "2020-01-01" }), /30 days/);
await assert.rejects(() => pagesOf("nobody", ana), /unavailable/);

// Deactivation and revocation stop uploads and reports.
const anaRow = table("users").find(u => u._id === ana)!;
anaRow.isActive = false;
assert.equal((await upload("ana-token", [row])).ok, false, "deactivated accounts cannot upload");
await assert.rejects(() => track("report", { actorId: ana, date: row.date }), /unavailable/);
anaRow.isActive = true;
await track("disconnect", { actorId: ana });
assert.equal((await upload("ana-token", [row])).ok, false, "revoked pairing cannot upload");
assert.equal((await uploadPages("ana-token", [page("/watch?v=z")])).ok, false, "revoked pairing cannot upload pages");
assert.equal((await upload("lee-token", [row])).ok, true, "disconnecting one user leaves others connected");

// Removing a user deletes their browsers and activity, and is admin-only.
const remove = (actorId: string, email: string) => account("remove", { actorId, email });
await assert.rejects(() => remove(lee, "ana@career141.com"), /Only admins/);
await assert.rejects(() => remove(ana, "lee@career141.com"), /Only admins/);
await assert.rejects(() => remove(admin, "boss@career141.com"), /own account/);
assert.equal(table("trackingRows").some(r => r.userId === lee), true);
assert.deepEqual(await remove(admin, "LEE@career141.com"), { done: true });
assert.equal(table("users").some(u => u._id === lee), false);
assert.equal(table("trackingRows").some(r => r.userId === lee), false, "their activity is deleted");
assert.equal(table("trackingDevices").some(d => d.userId === lee), false, "their browsers are deleted");
assert.equal(table("trackingRows").some(r => r.userId === ana), true, "other users keep their data");
assert.equal(table("trackingPages").some(p => p.userId === lee), false, "their pages are deleted");
assert.equal(table("trackingPages").some(p => p.userId === ana), true, "other users keep their pages");
assert.equal((await upload("lee-token", [row])).ok, false, "a removed user's browser cannot upload");
assert.equal(await account("lookupByEmail", { email: "lee@career141.com" }), null);
assert.deepEqual(await remove(admin, "lee@career141.com"), { done: true }, "removing twice is harmless");

// Retention.
table("trackingRows").push({ ...row, _id: "expired", lastSeen: now - 31 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingRows").some(r => r._id === "expired"), false);
table("trackingPages").push({ ...page("/watch?v=old"), _id: "expiredPage", userId: ana, lastSeen: now - 31 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingPages").some(p => p._id === "expiredPage"), false, "old pages are purged too");
console.log("Tracking backend: roles, validation, pairing, deduplication, report access, revocation and retention passed.");
