import assert from "node:assert/strict";
import * as tracking from "../convex/tracking";
import * as users from "../convex/users";
import { canViewAll, categoryOf, linkedinKind, linkedinSessions, linkedinProjects, pageUrl, dayRollup, summarize, summarizeIdleSessions, mergeSegments, taJob, validClient, dateRange, validateTrackingRows, validatePageRows, validateTaskRows, checkPageRow, validateTimeline, validateClicks, trackingDay, validTrackingDate } from "../src/lib/tracking";
import { pageOf, titleAllowed } from "../career141-browser-tracker/core.js";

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
    // A range on an index field is the field rows come sorted by, as in Convex.
    let sortKey = "", desc = false;
    const sorted = (rows: Row[]) => sortKey ? rows.sort((a, b) => (a[sortKey] - b[sortKey]) * (desc ? -1 : 1)) : desc ? rows.reverse() : rows;
    const result = () => structuredClone(sorted(table(name).filter(r => predicates.every(p => p(r)))));
    const query = {
      withIndex: (_: string, apply: (q: any) => unknown) => {
        const q = { eq: (key: string, value: unknown) => { predicates.push(r => r[key] === value); return q; }, lt: (key: string, value: number) => { sortKey = key; predicates.push(r => r[key] < value); return q; }, gte: (key: string, value: unknown) => { if (typeof value === "number") sortKey = key; predicates.push(r => r[key] >= (value as any)); return q; }, lte: (key: string, value: unknown) => { predicates.push(r => r[key] <= (value as any)); return q; } };
        apply(q); return query;
      }, order: (direction: string) => { desc = direction === "desc"; return query; }, collect: async () => result(), unique: async () => { const found = result(); if (found.length > 1) throw new Error("unique() matched more than one document"); return found[0] ?? null; }, first: async () => result()[0] ?? null, take: async (count: number) => result().slice(0, count),
    };
    return query;
  },
};
const scheduled: unknown[][] = [];
const ctx = { db, scheduler: { runAfter: async (...args: unknown[]) => { scheduled.push(args); } } };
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
  ["https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#heading=h.1", { domain: "docs.google.com", path: "/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit" }],
  ["https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210/edit?gid=0#gid=0", { domain: "docs.google.com", path: "/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210/edit" }],
  ["https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345", { domain: "drive.google.com", path: "/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345" }],
  ["https://www.linkedin.com/talent/profile/AEMAAABCDEFGHIJKLMNOP1234567890qrstuv?project=1", { domain: "linkedin.com", path: "/talent/profile/AEMAAABCDEFGHIJKLMNOP1234567890qrstuv" }],
  ["https://outlook.office.com/mail/inbox/id/AAQkADAwATM0MDAAMS1iNTcwLWI2NTEtMDACLTAwCgAQAE", { domain: "outlook.office.com", path: "/mail/inbox" }],
  ["https://outlook.office.com/mail/AAMkADAwATM0MDAAMS1iNTcwLWI2NTEtMDACLTAwCgAuAAA/id/AAQk1", { domain: "outlook.office.com", path: "/mail" }],
  ["https://outlook.office.com/calendar/view/week", { domain: "outlook.office.com", path: "/calendar/view/week" }],
  ["https://example.com/reset/ABCDEFGHIJKLMNOPQRSTUVWXYZab12?token=x", { domain: "example.com", path: "/reset/*" }],
  ["https://news.example.com/a-very-long-article-title-about-things", { domain: "news.example.com", path: "/a-very-long-article-title-about-things" }],
  ["https://mail.google.com/mail/u/0/#inbox/FMfcg", null],
  ["https://vault.bitwarden.com/", null],
  ["chrome://extensions", null], ["about:blank", null], ["not a url", null],
];
for (const [url, expected] of pageCases) assert.deepEqual(pageOf(url), expected, url);
assert.equal(titleAllowed("outlook.office.com"), false, "Outlook titles hold subjects");
assert.equal(titleAllowed("linkedin.com"), true);

// Page rows are re-checked on the server with the same rules.
const goodPage = { ...row, domain: "youtube.com", path: "/watch?v=abc", title: "A video" };
assert.deepEqual(validatePageRows(undefined), [], "an older extension that sends no pages still works");
assert.equal(validatePageRows([{ ...goodPage, title: "A\u0000 \nvideo", userId: "x" }])[0].title, "A   video", "control characters are stripped");
assert.equal("userId" in validatePageRows([{ ...goodPage, userId: "x" }])[0], false);
for (const bad of [
  { path: "/watch?v=abc#t=1" }, { path: "/watch?v=abc&list=PL1" }, { path: "watch" }, { path: "/a b" }, { path: "/" + "a".repeat(300) },
  { domain: "example.com", path: "/search?q=secret" }, { domain: "mail.google.com", path: "/mail/u/0/" }, { domain: "www.youtube.com" },
  { path: "/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" }, { domain: "outlook.office.com", path: "/mail/inbox/id/x" }, { title: 5 }, { activeMs: 1 },
]) {
  assert.throws(() => checkPageRow({ ...goodPage, ...bad }), /page paths|page title|daily totals/, JSON.stringify(bad));
  assert.deepEqual(validatePageRows([{ ...goodPage, ...bad }, goodPage]).map(p => p.path), [goodPage.path], "a bad page is dropped without blocking the rest");
}
assert.equal(validatePageRows([{ ...goodPage, domain: "outlook.office.com", path: "/mail/inbox", title: "Re: salary" }])[0].title, "", "Outlook titles are dropped on the server too");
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
await uploadPages("ana-token", [page("/watch?v=a#frag")]);
assert.equal(table("trackingPages").some(p => p.path.includes("#")), false, "a refused page is never stored");
await track("upload", { tokenHash: "ana-token", rows: [], enabled: true, pageDetail: true });
assert.equal((await track("report", { actorId: ana, date: row.date })).devices[0].pageDetail, true, "the report shows whether a browser shares pages");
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

// TA System jobs: both TA domains, merged across a person's browsers, readable only by the right people.
const opening = "k57abcdefghjkmnpqrstvwxyz0123456";
const taPage = (path: string, over: Row = {}) => page(path, { domain: "ta-system.career141.com", title: "Career141 — Talent Acquisition", ...over });
await uploadPages("ana-token", [taPage(`/openings/${opening}/pipeline/shortlisted`), taPage(`/openings/${opening}/jd`), taPage("/database", { domain: "aura.career141.com" })]);
await uploadPages("ana-token-2", [taPage(`/openings/${opening}/pipeline/shortlisted`, { foregroundMs: 60000, activeMs: 60000, idleMs: 0 })]);
const jobsOf = (actorId: string, userId?: string) => track("jobs", { actorId, date: row.date, ...(userId ? { userId } : {}) });
const anaJobs = await jobsOf(admin, ana);
assert.deepEqual(anaJobs.map((p: Row) => [p.domain, p.path, p.foregroundMs]).sort(), [["aura.career141.com", "/database", 600000], ["ta-system.career141.com", `/openings/${opening}/jd`, 600000], ["ta-system.career141.com", `/openings/${opening}/pipeline/shortlisted`, 660000]], "TA pages only, merged across browsers");
assert.equal((await jobsOf(ana, lee)).length, 3, "a user asking for someone else gets only their own");
await assert.rejects(() => jobsOf(admin), /Choose a person/);

// Browser names and website access reach the report; an invalid name is ignored.
await track("upload", { tokenHash: "ana-token", rows: [], enabled: true, client: "Chrome · Windows" });
await track("upload", { tokenHash: "ana-token-2", rows: [], enabled: true, client: "Chrome · Windows", hostAccess: false });
await track("upload", { tokenHash: "ana-token-2", rows: [], enabled: true, client: "<script>", hostAccess: false });
assert.deepEqual((await track("report", { actorId: ana, date: row.date })).devices.map((d: Row) => [d.client, d.hostAccess]), [["Chrome · Windows", true], ["Chrome · Windows", false]]);
assert.equal(typeof (await upload("ana-token", [])).now, "number", "uploads return the server clock");

// Timeline and clicks: re-checked, deduplicated, and readable only by the right people.
const at = now - 60000, day = trackingDay(at);
const seg = { date: day, start: at, end: at + 30000, kind: "page", domain: "linkedin.com", path: "/talent/search", title: "Search", activeMs: 30000, idleMs: 0, movementSeconds: 10, clicks: 2 };
const outside = { ...seg, start: at + 30000, end: at + 60000, kind: "outside", domain: "", path: "", title: "", movementSeconds: 0, clicks: 0 };
const click = { date: day, at: at + 1000, domain: "linkedin.com", path: "/talent/search", label: "Send\n  InMail", link: "linkedin.com/talent/profile/ABC123" };
for (const bad of [{ kind: "app" }, { path: "/talent/search?keywords=x" }, { path: "/a#b" }, { activeMs: 1 }, { end: at - 1 }, { date: "2020-01-01" }, { kind: "outside" }, { movementSeconds: 1000 }])
  assert.equal(validateTimeline([{ ...seg, ...bad }]).length, 0, JSON.stringify(bad));
assert.equal(validateTimeline([{ ...outside, title: "x", domain: "" }])[0].title, "", "outside time has no title");
assert.equal(validateTimeline([{ ...seg, domain: "mail.google.com", path: "", title: "Inbox" }])[0].title, "", "time-only sites have no title");
assert.equal(validateTimeline([{ ...seg, domain: "mail.google.com", path: "/mail/u/0/" }]).length, 0, "webmail has no page");
assert.equal(validateClicks([click])[0].label, "Send InMail");
assert.equal(validateClicks([{ ...click, domain: "outlook.office.com", path: "/mail/inbox", link: "" }])[0].label, "", "Outlook clicks keep no label");
for (const bad of [{ link: "linkedin.com/talent?q=secret" }, { link: "mail.google.com/mail/u/0/" }, { link: "nope" }, { domain: "mail.google.com", path: "" }, { path: "/a?b=c" }, { at: now + 3600000 }])
  assert.equal(validateClicks([{ ...click, ...bad }]).length, 0, JSON.stringify(bad));
assert.equal(validateClicks([{ ...click, domain: "mail.google.com", path: "", link: "" }])[0].label, "", "webmail clicks keep no label");
const uploadTimeline = (tokenHash: string, timeline: Row[], clicks: Row[] = []) => track("upload", { tokenHash, rows: [], timeline, clicks, enabled: true });
await uploadTimeline("ana-token", [seg, outside], [click]);
await uploadTimeline("ana-token", [seg], [click]);
assert.equal(table("trackingTimeline").length, 2, "a resent segment is updated, not added");
assert.equal(table("trackingClicks").length, 1, "a resent click is stored once");
await uploadTimeline("ana-token", [{ ...seg, end: at + 40000, activeMs: 40000, clicks: 3 }]);
await uploadTimeline("ana-token", [seg]);
assert.equal(table("trackingTimeline").find(s => s.start === at)!.end, at + 40000, "a segment grows and never rolls back");
await uploadTimeline("lee-token", [{ ...seg, start: at + 5 , end: at + 30005 }], [{ ...click, at: at + 7 }]);
const timelineOf = (actorId: string, userId?: string) => track("timeline", { actorId, date: day, ...(userId ? { userId } : {}) });
const anaLog = await timelineOf(ana);
assert.deepEqual(anaLog.segments.map((s: Row) => s.kind), ["outside", "page"], "newest first");
assert.equal("deviceId" in anaLog.segments[0] || "userId" in anaLog.clicks[0], false);
assert.equal((await timelineOf(ana, lee)).segments.length, 2, "a user asking for someone else gets only their own");
assert.equal((await timelineOf(lee, ana)).clicks.length, 1, "a lead can read anyone's log");
assert.equal((await timelineOf(admin, lee)).segments.length, 1);
await assert.rejects(() => timelineOf(admin), /Choose a person/);

// Analytics: worked = active time in and out of the browser; away = idle time.
const analyticsOf = (actorId: string, userId?: string) => track("analytics", { actorId, from: day, to: day, ...(userId ? { userId } : {}) });
const anaDay = (await analyticsOf(ana)).days[0];
// The page stretch grew into the outside one (30–40s): that overlap counts once, as page time.
assert.deepEqual([anaDay.workedMs, anaDay.insideMs, anaDay.outsideMs, anaDay.awayMs, anaDay.hasTimeline], [60000, 40000, 20000, 0, true]);
assert.equal((await analyticsOf(ana, lee)).days[0].insideMs, 40000, "a user asking for someone else gets only their own");
assert.equal((await analyticsOf(lee, ana)).days[0].outsideMs, 20000, "a lead can read anyone's analytics");
await assert.rejects(() => analyticsOf(admin), /Choose a person/);
// The team views read the daily rollups, which the cron builds per person and day.
const teamOf = (actorId: string) => track("team", { actorId, from: day, to: day });
assert.equal((await teamOf(admin)).people.find((p: any) => p.userId === ana).days[0].workedMs, 0, "before the rollup runs a day is empty");
for (const userId of [ana, lee, admin]) await track("rollupOne", { userId, date: day });
assert.equal(table("trackingDaily").some(d => d.userId === admin), false, "a day with no activity has no rollup");
await track("rollupOne", { userId: ana, date: day });
assert.equal(table("trackingDaily").filter(d => d.userId === ana).length, 1, "rolling up again updates the same row");
const teamAna = (await teamOf(admin)).people.find((p: any) => p.userId === ana);
assert.equal(teamAna.days[0].workedMs, anaDay.workedMs, "the team dashboard shows the same numbers as one person's analytics");
assert.equal((await teamOf(lee)).people.length, (await teamOf(admin)).people.length, "a lead sees everyone");
await assert.rejects(() => teamOf(ana), /admins and leads/, "a plain user cannot see the team");
await assert.rejects(() => track("analytics", { actorId: admin, userId: ana, from: day, to: "2020-01-01" }), /30 days/);
const wide = { from: trackingDay(now - 2 * 86400000), to: day };
const wideTeam = (await track("team", { actorId: admin, ...wide })).people.find((p: any) => p.userId === ana);
assert.deepEqual([wideTeam.days.length, wideTeam.days[0].workedMs, wideTeam.days[2].workedMs], [3, 0, anaDay.workedMs], "days without a rollup are filled with zeros");
const wideGroup = await track("group", { actorId: admin, ...wide });
assert.deepEqual([wideGroup.days.map((d: any) => d.date), wideGroup.days[0].people, wideGroup.days[0].workedMs], [wideTeam.days.map((d: any) => d.date), 0, 0]);
const groupOfDay = (actorId: string) => track("group", { actorId, from: day, to: day });
const grp = await groupOfDay(lee);
assert.equal(grp.people.find((p: any) => p.userId === ana).workedMs, anaDay.workedMs, "the group totals match one person's analytics");
assert.equal(grp.days[0].workedMs, grp.people.reduce((sum: number, p: any) => sum + p.workedMs, 0), "day totals add up the people");
assert.deepEqual([grp.days[0].people, grp.people.find((p: any) => p.userId === ana).daysActive], [grp.people.filter((p: any) => p.daysActive > 0).length, 1]);
assert.equal(grp.people.every((p: any) => typeof p.hasTimeline === "boolean"), true, "everyone active is listed, with or without activity");
assert.equal(grp.domains.length > 0 && grp.categories.length > 0, true);
await assert.rejects(() => groupOfDay(ana), /admins and leads/, "a plain user cannot see the group");
// Linkedin pages, merged across browsers, readable by lead; a plain user gets only their own.
const li = (path: string, over: Row = {}) => page(path, { domain: "linkedin.com", title: "LinkedIn", foregroundMs: 30000, activeMs: 30000, idleMs: 0, ...over });
await uploadPages("ana-token", [li("/in/jane-doe"), li("/talent/hire/1/profile"), li("/in/*", { foregroundMs: 5000, activeMs: 5000 })]);
await uploadPages("ana-token-2", [li("/in/jane-doe", { clicks: 2 })]);
await uploadPages("lee-token", [li("/jobs/view/123")]);
const linkedinOf = (actorId: string, userId?: string) => track("linkedin", { actorId, from: row.date, to: row.date, ...(userId ? { userId } : {}) });
const visits = (await linkedinOf(lee, ana)).pages;
assert.deepEqual(visits.map((p: any) => [p.kind, p.path, p.foregroundMs, p.url]), [["profile", "/in/jane-doe", 60000, "https://www.linkedin.com/in/jane-doe"], ["profile", "/talent/hire/1/profile", 30000, "https://www.linkedin.com/talent/hire/1/profile"], ["profile", "/in/*", 5000, null]], "merged across browsers, masked addresses have no url");
assert.equal(visits[0].clicks, 3);
assert.deepEqual((await linkedinOf(ana, lee)).pages.map((p: any) => p.kind), ["profile", "profile", "profile"], "a user asking for someone else gets only their own");
await assert.rejects(() => linkedinOf(admin), /Choose a person/);
assert.deepEqual(["/in/jane", "/in/jane?x=1", "/talent/search", "/recruiter/x", "/jobs/view/1", "/hiring/x", "/feed/", "/in", "/jobsearch", "/talent/profile/ABC", "/talent/hire/1/profile/x", "/talent/hire/1/projects", "/talent/hire/2186070122/discover/applicants/profile/AEMAxyz"].map(linkedinKind), ["profile", "profile", "recruiter", "recruiter", "job", "job", "other", "other", "other", "profile", "profile", "recruiter", "profile"]);
assert.deepEqual([pageUrl("linkedin.com", "/in/jane"), pageUrl("youtube.com", "/watch?v=a"), pageUrl("x.com", "/a/*"), pageUrl("x.com", "/*other*"), pageUrl("mail.google.com", ""), pageUrl("mail.google.com", "/mail/u/0/"), pageUrl("x.com", "")], ["https://linkedin.com/in/jane", "https://youtube.com/watch?v=a", null, null, null, null, null]);
const rollBase = { foregroundMs: 0, activeMs: 0, idleMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, date: "2026-02-01", lastSeen: 1 };
const roll = dayRollup([{ ...rollBase, domain: "linkedin.com", foregroundMs: 9000, activeMs: 9000, clicks: 2 }, { ...rollBase, domain: "uk.linkedin.com", foregroundMs: 1000, activeMs: 1000 }, { ...rollBase, domain: "youtube.com", foregroundMs: 4000, activeMs: 4000 }, ...Array.from({ length: 20 }, (_, i) => ({ ...rollBase, domain: `s${i}.example.org`, foregroundMs: 10 + i, activeMs: 10 + i }))], [], "2026-02-01");
assert.deepEqual([roll.workedMs, roll.recruitingMs, roll.clicks, roll.topDomains.length, roll.topDomains[0].domain], [14000 + 20 * 10 + 190, 10000, 2, 15, "linkedin.com"]);
assert.deepEqual(roll.categories.map(c => [c.category, c.foregroundMs]).sort(), [["Entertainment", 4000], ["Other", 390], ["Recruiting", 10000]]);
assert.deepEqual(dayRollup([], [], "2026-02-01"), { date: "2026-02-01", workedMs: 0, insideMs: 0, outsideMs: 0, awayMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, hasTimeline: false, taMs: 0, recruitingMs: 0, categories: [], topDomains: [] });
assert.deepEqual([categoryOf("linkedin.com"), categoryOf("www.uk.linkedin.com"), categoryOf("mail.google.com"), categoryOf("google.com"), categoryOf("example.org")], ["Recruiting", "Recruiting", "Email", "Other", "Other"]);
assert.deepEqual(dateRange("2026-01-30", "2026-02-02"), ["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"]);
const base = { foregroundMs: 0, activeMs: 0, idleMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, lastSeen: 0 };
const summary = summarize(
  [{ ...base, date: "2026-02-01", domain: "linkedin.com", foregroundMs: 9000, activeMs: 6000, idleMs: 3000, clicks: 4 }, { ...base, date: "2026-02-02", domain: "www.youtube.com", foregroundMs: 5000, activeMs: 5000, scrolls: 7 }, { ...base, date: "2026-02-02", domain: "linkedin.com", foregroundMs: 1000, activeMs: 1000 }],
  [{ date: "2026-02-01", kind: "page", start: 0, end: 9000, activeMs: 6000, idleMs: 3000 }, { date: "2026-02-01", kind: "outside", start: 9000, end: 11000, activeMs: 2000, idleMs: 0 }, { date: "2026-02-01", kind: "away", start: 11000, end: 15000, activeMs: 0, idleMs: 4000 }],
  ["2026-02-01", "2026-02-02"]);
assert.deepEqual(summary.days.map(d => [d.workedMs, d.insideMs, d.outsideMs, d.awayMs, d.hasTimeline]), [[8000, 9000, 2000, 7000, true], [6000, 6000, 0, 0, false]], "a day without a timeline falls back to browser rows");
assert.deepEqual(summary.domains.map(d => [d.domain, d.category, d.foregroundMs]), [["linkedin.com", "Recruiting", 10000], ["www.youtube.com", "Entertainment", 5000]], "domains add up across days");
assert.equal(summary.days[1].scrolls, 7);
const ta = summarize([{ ...base, date: "2026-02-01", domain: "ta-system.career141.com", foregroundMs: 3000, activeMs: 3000 }, { ...base, date: "2026-02-01", domain: "x.aura.career141.com", foregroundMs: 1000, activeMs: 1000 }, { ...base, date: "2026-02-01", domain: "career141.com", foregroundMs: 500, activeMs: 500 }, { ...base, date: "2026-02-01", domain: "uk.linkedin.com", foregroundMs: 2000, activeMs: 2000 }], [], ["2026-02-01"]).days[0];
assert.deepEqual([ta.taMs, ta.recruitingMs], [4000, 2000], "TA System counts its subdomains but not the main career141.com site; recruiting counts subdomains");

// Two browsers: while one is on a page the other logs outside, and both can log the same outside or away minutes.
const span = (kind: string, start: number, end: number, activeMs = end - start) => ({ date: "2026-02-01", kind, start, end, activeMs, idleMs: end - start - activeMs }) as any;
const two = summarize([], [span("page", 0, 10000), span("outside", 0, 20000), span("outside", 15000, 25000), span("away", 25000, 30000, 0), span("away", 25000, 30000, 0)], ["2026-02-01"]).days[0];
assert.deepEqual([two.workedMs, two.insideMs, two.outsideMs, two.awayMs], [25000, 10000, 15000, 5000], "each moment counts once: page beats outside beats away");
assert.deepEqual(mergeSegments([span("page", 0, 10000, 4000)]).map(s => [s.start, s.end, s.activeMs, s.idleMs]), [[0, 10000, 4000, 6000]], "one browser is unchanged");
assert.deepEqual(mergeSegments([span("away", 0, 10000, 0), span("page", 2000, 4000, 1000)]).map(s => [s.kind, s.end - s.start, s.activeMs]), [["away", 2000, 0], ["page", 2000, 1000], ["away", 6000, 0]], "a page splits an away stretch from another browser");

// The TA System: pages keep their opening ids and are grouped by job.
assert.deepEqual(pageOf("https://ta-system.career141.com/openings/k57abcdefghjkmnpqrstvwxyz0123456/pipeline/shortlisted?x=1#y"), { domain: "ta-system.career141.com", path: "/openings/k57abcdefghjkmnpqrstvwxyz0123456/pipeline/shortlisted" });
assert.deepEqual(pageOf("https://aura.career141.com/candidates/k57abcdefghjkmnpqrstvwxyz0123456"), { domain: "aura.career141.com", path: "/candidates/k57abcdefghjkmnpqrstvwxyz0123456" });
assert.deepEqual(pageOf("https://ops.career141.com/openings/k57abcdefghjkmnpqrstvwxyz0123456"), { domain: "ops.career141.com", path: "/openings/k57abcdefghjkmnpqrstvwxyz0123456" }, "every career141.com site keeps ids");
assert.deepEqual(pageOf("https://www.career141.com/jobs/k57abcdefghjkmnpqrstvwxyz0123456"), { domain: "career141.com", path: "/jobs/k57abcdefghjkmnpqrstvwxyz0123456" });
assert.deepEqual(pageOf("https://evilcareer141.com/openings/k57abcdefghjkmnpqrstvwxyz0123456"), { domain: "evilcareer141.com", path: "/openings/*" }, "look-alike domains still mask ids");
const job = "k57abcdefghjkmnpqrstvwxyz0123456";
assert.deepEqual(taJob(`/openings/${job}/pipeline/shortlisted`), { job, section: "Pipeline › Shortlisted" });
assert.deepEqual(taJob(`/openings/${job}/candidate/${job}`), { job, section: "Candidate › k57abc…" });
assert.deepEqual(taJob(`/openings/${job}/hh/links`), { job, section: "HH › Links" });
assert.deepEqual(taJob(`/openings/${job}`), { job, section: "Overview" });
assert.deepEqual(taJob(`/review/${job}`), { job, section: "Review" });
assert.deepEqual(taJob("/openings/*/jd"), { job: "*", section: "JD" }, "older extensions masked the id");
assert.deepEqual([taJob("/openings/new"), taJob("/strategy/manage"), taJob("/openings"), taJob(`/candidates/${job}`), taJob("/database")], [null, null, null, null, null]);
assert.deepEqual(["Safari · macOS", "Chrome · Windows", "Browser", "", "x".repeat(41), "<b>", 7].map(validClient), [true, true, true, false, false, false, false]);

// One person, two browsers with the same name (two Chrome profiles): each row says which one.
await uploadTimeline("ana-token-2", [{ ...seg, start: at + 2, end: at + 30002 }]);
assert.deepEqual([...new Set((await timelineOf(ana)).segments.map((s: Row) => s.client))].sort(), ["Chrome · Windows", "Chrome · Windows (2)"]);

// Pairing: browsers that stopped syncing a month ago do not count toward the limit of 10.
for (let i = 0; i < 10; i++) table("trackingDevices").push({ _id: `stale${i}`, userId: admin, tokenHash: `stale${i}`, createdAt: now - 40 * 86400000, lastSyncAt: now - 35 * 86400000, expiresAt: now + 86400000, enabled: false });
await track("pair", { actorId: admin, tokenHash: "admin-token" });
for (let i = 0; i < 9; i++) await track("pair", { actorId: admin, tokenHash: `admin-token-${i}` });
await assert.rejects(() => track("pair", { actorId: admin, tokenHash: "admin-token-x" }), /Disconnect an existing browser/);

// Deactivation and revocation stop uploads and reports.
const anaRow = table("users").find(u => u._id === ana)!;
anaRow.isActive = false;
assert.equal((await teamOf(admin)).people.some((p: any) => p.userId === ana) || (await groupOfDay(admin)).people.some((p: any) => p.userId === ana), false, "deactivated people are left out of the team and group");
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
assert.equal(table("trackingDaily").some(d => d.userId === lee), false, "their rollups are deleted");
assert.equal(table("trackingTimeline").some(s => s.userId === lee) || table("trackingClicks").some(c => c.userId === lee), false, "their timeline and clicks are deleted");
assert.equal(table("trackingTimeline").some(s => s.userId === ana), true, "other users keep their timeline");
assert.equal((await upload("lee-token", [row])).ok, false, "a removed user's browser cannot upload");
assert.equal(await account("lookupByEmail", { email: "lee@career141.com" }), null);
assert.deepEqual(await remove(admin, "lee@career141.com"), { done: true }, "removing twice is harmless");

// Retention.
table("trackingRows").push({ ...row, _id: "expired", lastSeen: now - 32 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingRows").some(r => r._id === "expired"), false);
table("trackingPages").push({ ...page("/watch?v=old"), _id: "expiredPage", userId: ana, lastSeen: now - 32 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingPages").some(p => p._id === "expiredPage"), false, "old pages are purged too");
table("trackingTimeline").push({ ...seg, _id: "oldSegment", end: now - 32 * 86400000 });
table("trackingClicks").push({ ...click, _id: "oldClick", at: now - 32 * 86400000 });
await track("purgeExpired", {});
assert.equal(table("trackingTimeline").some(s => s._id === "oldSegment") || table("trackingClicks").some(c => c._id === "oldClick"), false, "old timeline and clicks are purged");
assert.equal(scheduled.length, 0, "a small purge does not reschedule");
for (let i = 0; i < 1001; i++) table("trackingClicks").push({ ...click, _id: `old${i}`, at: now - 32 * 86400000 });
await track("purgeExpired", {});
assert.equal(scheduled.length, 1, "a full batch schedules another purge right away");
await track("purgeExpired", {});
assert.equal(table("trackingClicks").some(c => c.at < now - 31 * 86400000), false, "the next run clears the rest");
assert.equal(scheduled.length, 1);
// Rollups: purged after 31 days, refreshed only for recently synced browsers, and backfilled where missing.
table("trackingDaily").push({ ...table("trackingDaily")[0], _id: "oldDaily", date: trackingDay(now - 40 * 86400000) });
await track("purgeExpired", {});
assert.equal(table("trackingDaily").some(d => d._id === "oldDaily"), false, "old rollups are purged");
assert.equal(table("trackingDaily").some(d => d.userId === ana), true, "recent rollups stay");
// Uploads mark their dates dirty; the cron rebuilds exactly those dates (even old ones) and clears the mark.
const old = trackingDay(now - 3 * 86400000);
await track("rollupRecent", {});
assert.equal((await upload("admin-token", [{ ...row, date: old, lastSeen: Date.parse(`${old}T12:00:00+05:30`) }])).ok, true);
await track("upload", { tokenHash: "admin-token", rows: [], enabled: true });
scheduled.length = 0;
await track("rollupRecent", {});
assert.deepEqual(scheduled.map(s => [(s[2] as Row).userId, (s[2] as Row).date]).sort(), [[admin, old]], "only the date that changed, however old");
await track("rollupRecent", {});
assert.equal(scheduled.length, 1, "an idle cron does nothing");
await track("rollupOne", { userId: admin, date: old });
const stamp = table("trackingDaily").find(d => d.userId === admin && d.date === old)!;
stamp.updatedAt = 1;
await track("rollupOne", { userId: admin, date: old });
assert.equal(stamp.updatedAt, 1, "an unchanged day is not rewritten");
// Backfill: one person per run, then the next.
scheduled.length = 0;
const queued = await track("backfillDaily", {});
assert.equal(queued, scheduled.filter(s => (s[2] as Row).date).length);
assert.equal(scheduled.filter(s => (s[2] as Row).date).length <= 31, true);
assert.equal(scheduled.some(s => (s[2] as Row).userId === table("users")[0]._id && (s[2] as Row).date === day), table("trackingDaily").every(d => d.userId !== table("users")[0]._id || d.date !== day), "days that have a rollup are not queued again");
assert.equal(scheduled.filter(s => !(s[2] as Row).date).length, table("users").length > 1 ? 1 : 0, "it schedules itself for the next person");
scheduled.length = 0;
assert.equal(await track("backfillDaily", { force: true, skip: table("users").length - 1 }), 31, "force rebuilds days that already have a rollup");
assert.equal(scheduled.length, 31, "the last person has no next run");
assert.equal(await track("backfillDaily", { skip: 99 }), 0);
// A rollup for a removed person is ignored.
await track("rollupOne", { userId: lee, date: day });
assert.equal(table("trackingDaily").some(d => d.userId === lee), false, "no rollup for a removed user");
assert.equal(pageUrl("not a domain", "/x"), null);
// Today plus 30 full past days can be viewed; the 31st day back cannot.
assert.equal(validTrackingDate(trackingDay(now - 30 * 86400000), now), true);
assert.equal(validTrackingDate(trackingDay(now - 31 * 86400000), now), false);

// Task row validation and idle/break session summary.
const validTasks = validateTaskRows([
  { date: day, task: "cv_upload", domain: "aura.career141.com", foregroundMs: 12000, activeMs: 10000, idleMs: 2000, clicks: 4, sessions: 1, lastSeen: now },
  { date: day, task: "linkedin_search", domain: "linkedin.com", foregroundMs: 15000, activeMs: 15000, idleMs: 0, clicks: 2, sessions: 1, lastSeen: now },
  { date: day, task: "market_benchmarking", domain: "chatgpt.com", foregroundMs: 18000, activeMs: 18000, idleMs: 0, clicks: 1, sessions: 1, lastSeen: now },
  { date: day, task: "unknown_task", domain: "aura.career141.com", foregroundMs: 12000, activeMs: 12000, idleMs: 0, clicks: 0, sessions: 1, lastSeen: now },
], now);
assert.equal(validTasks.length, 3);
assert.equal(validTasks[0].task, "cv_upload");

const liSessions = linkedinSessions([
  { date: day, kind: "page", domain: "linkedin.com", path: "/search/results/people/", title: "Search | LinkedIn", task: "linkedin_search", start: now - 900000, end: now - 840000, activeMs: 60000, idleMs: 0 },
  { date: day, kind: "page", domain: "linkedin.com", path: "/in/jane-doe/", title: "Jane Doe | LinkedIn", task: "candidate_research", start: now - 800000, end: now - 740000, activeMs: 60000, idleMs: 0 },
  { date: day, kind: "page", domain: "linkedin.com", path: "/search/results/people/", title: "Search | LinkedIn", task: "linkedin_search", start: now - 120000, end: now - 60000, activeMs: 50000, idleMs: 10000 },
], [
  { at: now - 810000, domain: "linkedin.com", path: "/search/results/people/", label: "John Smith", link: "www.linkedin.com/in/john-smith/" },
]);
assert.equal(liSessions.length, 2, "LinkedIn segments separated by >5m form two individual search sessions");
assert.equal(liSessions[0].durationMs, 60000);
assert.equal(liSessions[1].pages, 2);
assert.equal(liSessions[1].profiles?.length, 3);
assert.equal(liSessions[1].profiles?.[1].url, "https://www.linkedin.com/in/jane-doe/");
assert.equal(liSessions[1].profiles?.[2].url, "https://www.linkedin.com/in/john-smith/");

// Admins are excluded from team-wide report & group tracking lists.
await track("pair", { actorId: admin, tokenHash: "admin-token" });
await upload("admin-token", [row]);
const teamReport = await track("report", { actorId: admin, date: row.date });
assert.equal(teamReport.rows.some((r: Row) => r.userId === admin), false, "admins are excluded from team report");
const teamGroup = await track("group", { actorId: admin, from: row.date, to: row.date });
assert.equal(teamGroup.people.some((p: Row) => p.userId === admin), false, "admins are excluded from overview group list");
const teamMatrix = await track("team", { actorId: admin, from: row.date, to: row.date });
assert.equal(teamMatrix.people.some((p: Row) => p.userId === admin), false, "admins are excluded from team matrix");
const hiddenAnalytics = await track("analytics", { actorId: admin, from: row.date, to: row.date, userId: admin });
assert.equal(hiddenAnalytics.days.length, 0, "hidden admin analytics are empty");

// Turning on trackAdminDetails reveals that admin in report, group, team, and analytics.
const adminDoc = table("users").find(u => u._id === admin)!;
await account("save", { actorId: admin, email: adminDoc.email, name: adminDoc.name, role: "admin", isActive: true, trackAdminDetails: true });
assert.equal((await track("report", { actorId: admin, date: row.date })).rows.some((r: Row) => r.userId === admin), true, "toggled-on admin appears in team report");
assert.equal((await track("group", { actorId: admin, from: row.date, to: row.date })).people.some((p: Row) => p.userId === admin), true, "toggled-on admin appears in overview group");
assert.equal((await track("team", { actorId: admin, from: row.date, to: row.date })).people.some((p: Row) => p.userId === admin), true, "toggled-on admin appears in team matrix");
assert.equal((await track("analytics", { actorId: admin, from: row.date, to: row.date, userId: admin })).days.length > 0, true, "toggled-on admin analytics are visible");

// Turning trackAdminDetails back off hides the admin again.
await account("save", { actorId: admin, email: adminDoc.email, name: adminDoc.name, role: "admin", isActive: true, trackAdminDetails: false });
assert.equal((await track("group", { actorId: admin, from: row.date, to: row.date })).people.some((p: Row) => p.userId === admin), false, "toggled-off admin is hidden again");

// LinkedIn Recruiter project grouping & candidate attribution across brief tab switches.
const projSummary = linkedinProjects([
  { date: day, kind: "page", domain: "linkedin.com", path: "/talent/hire/9001/discover/recruiterSearch", title: "Senior Java Dev | LinkedIn Recruiter", start: now - 600000, end: now - 480000, activeMs: 120000 },
  { date: day, kind: "page", domain: "chatgpt.com", path: "/c/1", title: "Research", start: now - 480000, end: now - 420000, activeMs: 60000 },
  { date: day, kind: "page", domain: "linkedin.com", path: "/talent/profile/cand-1", title: "Jane Doe | LinkedIn Recruiter", start: now - 420000, end: now - 300000, activeMs: 120000 },
]);
assert.equal(projSummary.projects.length, 1);
assert.equal(projSummary.projects[0].projectId, "9001");
assert.equal(projSummary.projects[0].title, "Senior Java Dev");
assert.equal(projSummary.projects[0].candidates.length, 1);
assert.equal(projSummary.projects[0].candidates[0].name, "Jane Doe");

// Idle & break cleanup: merges nearby lunch segments, filters <2m accidental clicks and <60s micro-idle noise.
const cleanedIdle = summarizeIdleSessions([
  { date: day, start: now - 1100000, end: now - 1080000, kind: "away", domain: "", path: "", title: "", activeMs: 0, idleMs: 20000, movementSeconds: 0, clicks: 0 },
  { date: day, start: now - 1000000, end: now - 950000, kind: "break", domain: "", path: "", title: "", activeMs: 0, idleMs: 50000, movementSeconds: 0, clicks: 0 },
  { date: day, start: now - 800000, end: now - 500000, kind: "lunch", domain: "", path: "", title: "", activeMs: 0, idleMs: 300000, movementSeconds: 0, clicks: 0 },
  { date: day, start: now - 450000, end: now - 150000, kind: "lunch", domain: "", path: "", title: "", activeMs: 0, idleMs: 300000, movementSeconds: 0, clicks: 0 },
]);
assert.equal(cleanedIdle.shortBreakCount, 1);
assert.equal(cleanedIdle.lunchMs, 600000);
assert.equal(cleanedIdle.idleFrequency, 1);

const idleSum = summarizeIdleSessions([
  { date: day, start: now - 3600000, end: now - 2400000, kind: "page", domain: "aura.career141.com", path: "/candidates", title: "", activeMs: 1100000, idleMs: 100000, movementSeconds: 0, clicks: 0 },
  { date: day, start: now - 2400000, end: now - 1100000, kind: "away", domain: "", path: "", title: "", activeMs: 0, idleMs: 1300000, movementSeconds: 0, clicks: 0 },
  { date: day, start: now - 1100000, end: now - 500000, kind: "lunch", domain: "", path: "", title: "", activeMs: 0, idleMs: 600000, movementSeconds: 0, clicks: 0 },
]);
assert.equal(idleSum.idleFrequency, 2);
assert.equal(idleSum.extended20mCount, 1);
assert.equal(idleSum.lunchMs, 600000);

console.log("Tracking backend: roles, validation, pairing, deduplication, report access, revocation and retention passed.");
