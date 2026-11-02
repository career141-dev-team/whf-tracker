import assert from "node:assert/strict";
import * as tracking from "../convex/tracking";
import * as users from "../convex/users";
import { canViewAll, validateTrackingRows, trackingDay } from "../src/lib/tracking";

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

// Deactivation and revocation stop uploads and reports.
const anaRow = table("users").find(u => u._id === ana)!;
anaRow.isActive = false;
assert.equal((await upload("ana-token", [row])).ok, false, "deactivated accounts cannot upload");
await assert.rejects(() => track("report", { actorId: ana, date: row.date }), /unavailable/);
anaRow.isActive = true;
await track("disconnect", { actorId: ana });
assert.equal((await upload("ana-token", [row])).ok, false, "revoked pairing cannot upload");
assert.equal((await upload("lee-token", [row])).ok, true, "disconnecting one user leaves others connected");

// Retention.
table("trackingRows").push({ ...row, _id: "expired", lastSeen: now - 31 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingRows").some(r => r._id === "expired"), false);
console.log("Tracking backend: roles, validation, pairing, deduplication, report access, revocation and retention passed.");
