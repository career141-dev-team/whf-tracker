import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import * as core from "../career141-browser-tracker/core.js";

let clock = Date.now();
let listener: any;
let offline = false;
let badgeText = "";
const storage: Record<string, any> = {};
const uploads: any[] = [];
let authCount = 0;
let invalidSession = false;
let missingTab = false;
let activeUrl = "https://web.whatsapp.com/";
let activeTitle = "WhatsApp";
let focused = true;
let idleState = "active";
const appOrigin = "http://localhost:3700";
const startupListeners: (() => void)[] = [];
const event = () => ({ addListener() {} });
const chrome = {
  storage: { local: { async get(key: string) { return structuredClone({ [key]: storage[key] }); }, async set(data: any) { Object.assign(storage, structuredClone(data)); } } },
  tabs: { async query(query: any) { return query.url ? missingTab ? [] : [{ id: 20, url: `${appOrigin}/connect`, incognito: false }] : [{ id: 10, url: activeUrl, title: activeTitle, incognito: false }]; }, onActivated: event(), onUpdated: event(), onRemoved: event() },
  windows: { async getAll() { return [{ id: 1, focused, incognito: false }]; }, onFocusChanged: event() },
  idle: { async queryState() { return idleState; }, async setDetectionInterval() {}, onStateChanged: event() },
  alarms: { onAlarm: event(), async create() {} },
  action: { async setBadgeText({ text }: { text: string }) { badgeText = text; }, async setBadgeBackgroundColor() {}, async setTitle() {} },
  runtime: { getURL: (path: string) => `chrome-extension://test/${path}`, onInstalled: event(), onStartup: { addListener(fn: () => void) { startupListeners.push(fn); } }, onMessage: { addListener(fn: any) { listener = fn; } } },
  scripting: {
    async executeScript({ target, args, func }: any) {
      ++authCount;
      assert.equal(target.tabId, 20, "verification runs only in a matching website tab");
      assert.equal(args[0].email, "user@career141.com");
      assert.match(args[0].tokenHash, /^[a-f0-9]{64}$/);
      assert.equal("token" in args[0], false, "private credential never enters the website tab");
      const result = await vm.runInNewContext(`(${func.toString()})(request)`, {
        request: args[0], AbortSignal,
        fetch: async (path: string, options: any) => {
          assert.equal(path, "/api/track");
          assert.equal(options.method, "POST");
          assert.equal(options.credentials, "same-origin");
          assert.deepEqual(JSON.parse(options.body), JSON.parse(JSON.stringify(args[0])));
          return { ok: !invalidSession, async json() { return invalidSession ? { error: "Sign in with the matching email." } : { ok: true }; } };
        },
      });
      return [{ result }];
    },
  },
};
const context = { ...core, chrome, console, URL, URLSearchParams, TextEncoder, Uint8Array, btoa, crypto: webcrypto, AbortSignal, Date: class extends Date { static now() { return clock; } },
  fetch: async (url: string, init: any) => {
    uploads.push({ url, body: JSON.parse(init.body), headers: init.headers });
    if (offline) throw new Error("offline");
    return { ok: true, async json() { return { ok: true, name: "Verified User", email: "user@career141.com" }; } };
  },
};
const source = readFileSync(new URL("../career141-browser-tracker/background.js", import.meta.url), "utf8").replace(/^import .*?;\s*/, "");
vm.runInNewContext(source, { ...context });
const popup = { url: "chrome-extension://test/popup.html" };
const website = { url: "https://web.whatsapp.com/", tab: { id: 10, incognito: false } };
const send = (message: any, sender: any = popup): Promise<any> => new Promise(resolve => {
  if (!listener(message, sender, resolve)) resolve({ rejected: true });
});
const rowsUpload = () => uploads.findLast(u => u.body.rows.length)!;
const pagesUpload = () => uploads.findLast(u => u.body.pages?.length)!;
const signIn = { type: "sign-in", origin: appOrigin, email: "user@career141.com", consent: true };

assert.equal((await send({ type: "sign-in" }, website)).rejected, true, "websites cannot sign in accounts");
assert.equal((await send({ type: "start", consent: true })).ok, false, "unpaired collection is blocked");
assert.equal((await send({ ...signIn, origin: "http://external.example" })).ok, false, "remote HTTP refused");
assert.equal((await send({ ...signIn, consent: false })).ok, false);
assert.equal((await send({ ...signIn, email: "fake@example.com" })).ok, false);
missingTab = true;
assert.equal((await send(signIn)).ok, false, "missing signed-in website tab reports an error without opening a window");
missingTab = false;
invalidSession = true;
assert.equal((await send(signIn)).ok, false, "a different or signed-out account cannot start tracking");
assert.equal("pairing" in storage, false);
invalidSession = false;
assert.equal((await send(signIn)).ok, true);
assert.equal(storage.tracker.enabled, true, "tracking starts after verified email sign-in");
assert.equal(storage.pairing.email, "user@career141.com");
assert.equal(storage.tracker.name, "Verified User");
assert.equal((await send({ type: "start", consent: false })).ok, false);
assert.equal((await send({ type: "start", consent: true, name: "Forged" })).ok, true);
assert.equal(storage.tracker.name, "Verified User", "labels cannot override the paired account");
clock += 16000;
await send({ type: "activity", clicks: 4, scrolls: 2, movementSeconds: 3 }, website);
clock += 16000;
await send({ type: "status" });
assert.equal(rowsUpload().body.rows[0].clicks, 4);
assert.equal(pagesUpload().body.pages[0].path, "/", "page rows upload under the new notice");
assert.equal(pagesUpload().body.pages[0].title, "WhatsApp");
assert.equal(pagesUpload().body.pages[0].clicks, 4, "clicks are credited to the page too");
assert.equal("name" in pagesUpload().body.pages[0], false);
assert.equal("name" in rowsUpload().body.rows[0], false, "upload omits local identity labels");
assert.equal(uploads.at(-1).url, `${appOrigin}/api/track/upload`);
clock += 31000; offline = true;
await send({ type: "activity", clicks: 2, scrolls: 0, movementSeconds: 1 }, website);
assert.equal(storage.pairing.error, "offline");
assert.equal(Object.values(storage.tracker.rows).some((r: any) => r.clicks === 6), true, "offline data retained");
clock += 31000; offline = false;
await send({ type: "status" });
assert.equal(rowsUpload().body.rows[0].clicks, 6, "retry sends cumulative counts");
assert.equal(storage.pairing.error, "");
assert.equal((await send({ type: "pause" })).ok, true);
assert.equal(uploads.at(-1).body.enabled, false);
const previousAuthCount = authCount;
assert.equal((await send(signIn)).ok, true);
assert.equal(authCount, previousAuthCount, "resuming the same account does not require another sign-in");
assert.equal((await send({ type: "clear" }, website)).rejected, true);
assert.equal((await send({ type: "status" }, { url: "chrome-extension://test/report.html" })).rejected, true);
await send({ type: "pause" });
const totalTime = () => Object.values(storage.tracker.rows).reduce((sum: number, row: any) => sum + row.foregroundMs, 0);
const beforeWeekend = totalTime();
clock += 3 * 86400000;
for (const start of startupListeners) start();
await send({ type: "status" });
assert.equal(storage.tracker.enabled, false, "Friday Pause remains paused after a weekend/browser restart");
assert.equal(totalTime(), beforeWeekend, "paused weekend receives no website time");
await send(signIn);
const beforeClose = totalTime();
clock += 600000;
for (const start of startupListeners) start();
await send({ type: "status" });
assert.equal(storage.tracker.enabled, true, "closing without Pause resumes tracking on browser restart");
assert.equal(totalTime(), beforeClose, "time while the browser was closed is not credited");

// Pages: split per URL, no fragments or search terms, webmail as time only, and only under the new notice.
const visit = async (url: string, title: string, ms = 20000) => { activeUrl = url; activeTitle = title; await send({ type: "status" }); clock += ms; await send({ type: "status" }); };
await visit("https://www.youtube.com/watch?v=aaa&t=9#frag", "Video A");
await visit("https://www.youtube.com/watch?v=bbb&list=PL1", "Video B", 10000);
const pages = Object.values(storage.tracker.pages) as any[];
const youtube = pages.filter(p => p.domain === "youtube.com");
assert.deepEqual(youtube.map(p => [p.path, p.title, p.foregroundMs]).sort(), [["/watch?v=aaa", "Video A", 20000], ["/watch?v=bbb", "Video B", 10000]], "each video is its own page");
assert.equal(Object.values(storage.tracker.rows).filter((r: any) => r.domain === "youtube.com").reduce((n: number, r: any) => n + r.foregroundMs, 0), 30000, "the domain row still holds the total");
assert.equal(JSON.stringify(storage.tracker).includes("frag") || JSON.stringify(storage.tracker).includes("PL1") || JSON.stringify(storage.tracker).includes("t=9"), false, "fragments and other query strings are never stored");
assert.equal(JSON.stringify(storage.tracker.cursor ?? {}).includes("http"), false, "the full URL is not kept in the cursor");

await visit("https://mail.google.com/mail/u/0/#inbox/abc", "Secret subject", 10000);
assert.equal(pages.length, Object.keys(storage.tracker.pages).length, "webmail records no page");
assert.equal(Object.values(storage.tracker.rows).some((r: any) => r.domain === "mail.google.com" && r.foregroundMs === 10000), true, "webmail time is still recorded");
assert.equal(JSON.stringify(storage.tracker).includes("Secret subject"), false, "webmail titles are never stored");

storage.tracker.consentVersion = 1; // an install from before page-level tracking
await visit("https://example.com/private/page", "Private page", 10000);
assert.equal(Object.values(storage.tracker.pages).some((p: any) => p.domain === "example.com"), false, "no pages before the new notice is accepted");
assert.equal(badgeText, "!", "the badge asks for the notice while pages are off");
await send({ type: "pause" });
assert.equal(uploads.at(-1)!.body.pageDetail, false, "uploads tell the report pages are off");
storage.tracker.enabled = true;
assert.equal(Object.values(storage.tracker.rows).some((r: any) => r.domain === "example.com"), true, "domain totals continue");
assert.equal((await send({ type: "accept-page-detail", consent: false })).ok, false, "the notice must be ticked");
assert.equal((await send({ type: "accept-page-detail", consent: true }, website)).rejected, true, "websites cannot accept the notice");
assert.equal((await send({ type: "accept-page-detail", consent: true })).ok, true);
await visit("https://example.com/private/page", "Private page", 10000);
assert.equal(Object.values(storage.tracker.pages).some((p: any) => p.domain === "example.com" && p.path === "/private/page"), true, "pages are recorded once accepted");
assert.equal(badgeText, "ON");
await visit("https://outlook.office.com/mail/inbox/id/AAQkADAwATM0MDAAMS1iNTcwLWI2NTEtMDACLTAwCgAQAE", "Re: Secret subject", 10000);
assert.equal(Object.values(storage.tracker.pages).some((p: any) => p.domain === "outlook.office.com" && p.path === "/mail/inbox" && p.title === ""), true, "Outlook is recorded by folder, without a title");
assert.equal(JSON.stringify(storage.tracker).includes("Secret subject"), false, "Outlook subjects are never stored");
await send({ type: "status" });
assert.equal(pagesUpload().body.pages.every((p: any) => !("name" in p)), true);

// Timeline: page stretches with their clicks and mouse time, then outside the browser and away.
assert.equal(storage.tracker.consentVersion, core.CONSENT_VERSION, "accepting the notice accepts the timeline too");
storage.tracker.timeline = []; storage.tracker.clickLog = [];
const sentClicks = () => uploads.flatMap(u => u.body.clicks ?? []);
const linkedinTime = () => Object.values(storage.tracker.rows).filter((r: any) => r.domain === "linkedin.com").reduce((n: number, r: any) => n + r.foregroundMs, 0);
activeUrl = "https://www.linkedin.com/talent/search?keywords=secret"; activeTitle = "Recruiter search";
const linkedin = { url: activeUrl, tab: { id: 10, incognito: false } };
await send({ type: "status" });
clock += 10000;
const arrived = clock;
await send({ type: "activity", clicks: 2, scrolls: 1, movementSeconds: 4, events: [
  { at: clock - 1000, label: "  Send\n  InMail ", href: "https://www.linkedin.com/talent/profile/ABC123?trk=x#y" },
  { at: 0, label: "", href: "" },
] }, linkedin);
focused = false; clock += 20000; await send({ type: "status" });
clock += 30000; idleState = "idle"; await send({ type: "status" });
clock += 30000; idleState = "active"; focused = true; await send({ type: "status" });
const timeline = storage.tracker.timeline as any[];
assert.deepEqual(timeline.map(s => [s.kind, s.domain, s.path, s.end - s.start]), [["page", "linkedin.com", "/talent/search", 30000], ["outside", "", "", 30000], ["away", "", "", 30000]], "one growing stretch per page, then outside, then away");
assert.deepEqual([timeline[0].clicks, timeline[0].movementSeconds, timeline[0].title], [2, 4, "Recruiter search"], "clicks and mouse seconds land on the page stretch");
assert.equal(linkedinTime(), 30000, "time outside the browser is not added to the website");
assert.deepEqual(sentClicks().map((c: any) => [c.label, c.link, c.path]), [["Send InMail", "linkedin.com/talent/profile/ABC123", "/talent/search"], ["", "", "/talent/search"]], "clicks upload with clean labels and link paths");
assert.equal(sentClicks()[1].at, arrived, "a click time from the page that is out of range becomes the time it arrived");
assert.equal(storage.tracker.clickLog.length, 0, "uploaded clicks leave the browser");
assert.equal(JSON.stringify(uploads).includes("keywords=secret") || JSON.stringify(uploads).includes("trk=x"), false, "search terms never leave the browser");
await send({ type: "status" }); clock += 31000; await send({ type: "status" });
assert.equal(uploads.flatMap(u => u.body.timeline ?? []).some((s: any) => s.kind === "away"), true, "the timeline is uploaded");
activeUrl = "https://mail.google.com/mail/u/0/#inbox"; activeTitle = "Inbox";
await send({ type: "status" }); clock += 5000;
await send({ type: "activity", clicks: 1, scrolls: 0, movementSeconds: 0, events: [{ at: clock, label: "Salary review", href: "https://mail.google.com/mail/u/0/#inbox/abc" }] }, { url: activeUrl, tab: { id: 10, incognito: false } });
assert.deepEqual(storage.tracker.clickLog.concat(sentClicks()).filter((c: any) => c.domain === "mail.google.com").map((c: any) => [c.label, c.link, c.path]), [["", "", ""]], "webmail clicks keep no label or link");
storage.tracker.consentVersion = core.PAGE_CONSENT_VERSION; storage.tracker.timeline = [];
clock += 5000; await send({ type: "status" });
assert.equal(storage.tracker.timeline.length, 0, "no timeline before the new notice is accepted");
assert.equal(badgeText, "!", "the badge asks for the new notice");

// Per-page cap: past 200 pages in a domain-day, the rest fold into one row so totals still add up.
const capped: any = core.newState(); capped.name = "x"; let t = Date.now();
for (let i = 0; i < 205; i++) { capped.cursor = { tabId: 1, domain: "a.com", page: { domain: "a.com", path: `/p${i}` }, title: `P${i}`, at: t, active: true }; t += 1000; core.settle(capped, t); }
const capPages = Object.values(capped.pages) as any[];
assert.equal(capPages.length, 201);
assert.equal(capPages.find(p => p.path === core.OTHER_PAGES).foregroundMs, 5000);
assert.equal(capPages.reduce((n, p) => n + p.foregroundMs, 0), 205000, "page times add up to the domain total");

const ta: any = core.newState(); ta.name = "x"; t = Date.now();
for (let i = 0; i < 1001; i++) { ta.cursor = { tabId: 1, domain: "ta-system.career141.com", page: { domain: "ta-system.career141.com", path: `/openings/k57abcdefghjkmnpqrstvwxyz${i}/jd` }, title: "", at: t, active: true }; t += 1000; core.settle(ta, t); }
assert.equal((Object.values(ta.pages) as any[]).filter(p => p.path !== core.OTHER_PAGES).length, 1000, "the TA System keeps up to 1000 pages a day");
const ops: any = core.newState(); ops.name = "x"; t = Date.now();
for (let i = 0; i < 300; i++) { ops.cursor = { tabId: 1, domain: "ops.career141.com", page: { domain: "ops.career141.com", path: `/p${i}` }, title: "", at: t, active: true }; t += 1000; core.settle(ops, t); }
assert.equal(Object.keys(ops.pages).length, 300, "any career141.com site gets the higher page cap");

assert.deepEqual([uploads.at(-1).body.client, uploads.at(-1).body.hostAccess], ["Browser", true], "uploads name the browser and report website access");

// Safari: no idle API, website access withheld, and a badge that throws. Tracking and uploads carry on.
const safari = { ...chrome, idle: undefined, permissions: { async contains() { return false; } },
  action: { async setBadgeText() { throw new Error("unsupported"); }, async setBadgeBackgroundColor() {}, async setTitle() {} } };
vm.runInNewContext(source, { ...context, chrome: safari, navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15" } });
Object.assign(storage.tracker, { enabled: true, consentVersion: core.CONSENT_VERSION, timeline: [], cursor: null });
activeUrl = "https://www.linkedin.com/feed/"; activeTitle = "Feed"; focused = true;
const feed = { url: activeUrl, tab: { id: 10, incognito: false } };
const sentBefore = uploads.length;
assert.equal((await send({ type: "status" })).ok, true, "a badge failure does not fail the checkpoint");
clock += 10000; await send({ type: "activity", clicks: 0, scrolls: 0, movementSeconds: 0, typed: true, events: [] }, feed);
clock += 10000; await send({ type: "status" });
for (let i = 0; i < 9; i++) { clock += 70000; await send({ type: "status" }); }
clock += 10000; await send({ type: "status" });
const safariPage = storage.tracker.timeline.at(-1);
assert.deepEqual([safariPage.kind, safariPage.activeMs, safariPage.idleMs], ["page", 640000, 20000], "without an idle API, typing on a website marks the browser active for 10 minutes");
focused = false; clock += 10000; await send({ type: "status" }); clock += 10000; await send({ type: "status" });
assert.equal(storage.tracker.timeline.some((s: any) => s.kind !== "page"), false, "without an idle API, time outside the browser is not guessed");
assert.equal(uploads.length > sentBefore, true, "uploads continue");
assert.deepEqual([uploads.at(-1).body.client, uploads.at(-1).body.hostAccess], ["Safari · macOS", false]);

// Task context detection & lunch/break mode.
assert.equal(core.taskOf("aura.career141.com", "/candidates/123", "CV Upload | Attach Resume"), "cv_upload");
assert.equal(core.taskOf("new.career141.com", "/openings/45/jd", "Job Description"), "jd_prep");
assert.equal(core.taskOf("ta-system.career141.com", "/snippets/new", "Create Snippet"), "snippet_create");
assert.equal(core.taskOf("www.linkedin.com", "/talent/post", "Create Recruiter Post"), "linkedin_recruiter_post");
assert.equal(core.taskOf("www.linkedin.com", "/search/results/people/", "Search"), "linkedin_search");
assert.equal(core.taskOf("www.linkedin.com", "/in/john-doe/", "Profile"), "candidate_research");
assert.equal(core.taskOf("chatgpt.com", "/c/123", "", "Salary benchmark for Senior Dev"), "market_benchmarking");
assert.equal(core.taskOf("chatgpt.com", "/c/456", "", "Target company mapping"), "company_mapping");
assert.equal(core.taskOf("docs.google.com", "/spreadsheets/d/abc/edit", "", "Client Candidate Tracker"), "candidate_addition");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/strategies", ""), "strategy_execution");
assert.equal(core.taskOf("new.career141.com", "/strategy/45", ""), "strategy_execution");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/hh/research", "Benchmark"), "market_benchmarking");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/hh", ""), "candidate_research");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/database", ""), "candidate_addition");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/pipeline/shortlist", ""), "job_allocation");
assert.equal(core.taskOf("ta-system.career141.com", "/openings/45/eod", ""), "eod_midday_report");
assert.equal(core.taskOf("ta-system.career141.com", "/search", ""), "search_refinement");
assert.equal(core.taskOf("www.facebook.com", "/groups/jobs123", "Create Post"), "social_media_post");

vm.runInNewContext(source, { ...context });
Object.assign(storage.tracker, { enabled: true, consentVersion: core.CONSENT_VERSION, tasks: {}, timeline: [], cursor: null, breakMode: "", stoppedAt: 0, manualTask: "" });
activeUrl = "https://aura.career141.com/candidates/99"; activeTitle = "Candidate Profile"; focused = true; idleState = "active";
await send({ type: "status" });
clock += 15000;
await send({ type: "activity", clicks: 2, scrolls: 0, movementSeconds: 3, events: [], context: "Salary Details | Expected CTC" }, { url: activeUrl, tab: { id: 10, incognito: false } });
clock += 15000;
await send({ type: "status" });
assert.equal(Object.values(storage.tracker.tasks).some((r: any) => r.task === "salary_details" && r.domain === "aura.career141.com" && r.foregroundMs === 15000 && r.clicks === 2), true, "task time and clicks are accumulated");

// Manual task override for outside-browser work (e.g. desktop Excel) and Stop (End Day) button.
await send({ type: "set-task", task: "market_benchmarking" });
assert.equal(storage.tracker.manualTask, "market_benchmarking");
focused = false;
await send({ type: "status" });
clock += 10000;
await send({ type: "status" });
assert.equal(Object.values(storage.tracker.tasks).some((r: any) => r.task === "market_benchmarking" && r.domain === "desktop.app" && r.foregroundMs === 10000), true, "outside-browser work credits selected manual task");

await send({ type: "stop" });
assert.equal(storage.tracker.enabled, false);
assert.equal(storage.tracker.stoppedAt > 0, true, "stop records end-of-day timestamp");
assert.equal(storage.tracker.manualTask, "");
assert.equal(uploads.some((u: any) => u.body.stoppedAt === storage.tracker.stoppedAt), true, "stop syncs stoppedAt to server");

await send({ type: "start-break", breakType: "lunch" });
assert.equal(storage.tracker.breakMode, "", "cannot start break after stopping for the day");
storage.tracker.enabled = true;
await send({ type: "start-break", breakType: "lunch" });
assert.equal(storage.tracker.breakMode, "lunch");
clock += 20000;
await send({ type: "end-break" });
assert.equal(storage.tracker.breakMode, "");
assert.equal(storage.tracker.timeline.some((s: any) => s.kind === "lunch" && s.end - s.start === 20000), true, "lunch break recorded on timeline");

console.log("Extension: sign-in checks, activity upload, offline retry, pause and restart passed.");
