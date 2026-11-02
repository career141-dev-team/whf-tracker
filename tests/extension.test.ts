import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import * as core from "../career141-browser-tracker/core.js";

let clock = Date.now();
let listener: any;
let offline = false;
const storage: Record<string, any> = {};
const uploads: any[] = [];
let authCount = 0;
let invalidSession = false;
let missingTab = false;
let activeUrl = "https://web.whatsapp.com/";
let activeTitle = "WhatsApp";
const appOrigin = "http://localhost:3700";
const startupListeners: (() => void)[] = [];
const event = () => ({ addListener() {} });
const chrome = {
  storage: { local: { async get(key: string) { return structuredClone({ [key]: storage[key] }); }, async set(data: any) { Object.assign(storage, structuredClone(data)); } } },
  tabs: { async query(query: any) { return query.url ? missingTab ? [] : [{ id: 20, url: `${appOrigin}/connect`, incognito: false }] : [{ id: 10, url: activeUrl, title: activeTitle, incognito: false }]; }, onActivated: event(), onUpdated: event(), onRemoved: event() },
  windows: { async getAll() { return [{ id: 1, focused: true, incognito: false }]; }, onFocusChanged: event() },
  idle: { async queryState() { return "active"; }, async setDetectionInterval() {}, onStateChanged: event() },
  alarms: { onAlarm: event(), async create() {} },
  action: { async setBadgeText() {}, async setBadgeBackgroundColor() {}, async setTitle() {} },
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
vm.runInNewContext(source, context);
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
assert.equal(Object.values(storage.tracker.rows).some((r: any) => r.domain === "example.com"), true, "domain totals continue");
assert.equal((await send({ type: "accept-page-detail", consent: false })).ok, false, "the notice must be ticked");
assert.equal((await send({ type: "accept-page-detail", consent: true }, website)).rejected, true, "websites cannot accept the notice");
assert.equal((await send({ type: "accept-page-detail", consent: true })).ok, true);
await visit("https://example.com/private/page", "Private page", 10000);
assert.equal(Object.values(storage.tracker.pages).some((p: any) => p.domain === "example.com" && p.path === "/private/page"), true, "pages are recorded once accepted");
await send({ type: "status" });
assert.equal(pagesUpload().body.pages.every((p: any) => !("name" in p)), true);

// Per-page cap: past 200 pages in a domain-day, the rest fold into one row so totals still add up.
const capped: any = core.newState(); capped.name = "x"; let t = Date.now();
for (let i = 0; i < 205; i++) { capped.cursor = { tabId: 1, domain: "a.com", page: { domain: "a.com", path: `/p${i}` }, title: `P${i}`, at: t, active: true }; t += 1000; core.settle(capped, t); }
const capPages = Object.values(capped.pages) as any[];
assert.equal(capPages.length, 201);
assert.equal(capPages.find(p => p.path === core.OTHER_PAGES).foregroundMs, 5000);
assert.equal(capPages.reduce((n, p) => n + p.foregroundMs, 0), 205000, "page times add up to the domain total");

console.log("Extension: sign-in checks, activity upload, offline retry, pause and restart passed.");
