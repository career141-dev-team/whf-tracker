// The page rules live in the extension; the server re-checks everything it receives with the same code.
import { pageOf, titleAllowed, cleanLabel, TA_DOMAINS, TASK_CATALOG, TASK_IDS } from "../../career141-browser-tracker/core.js";
export { TA_DOMAINS, TASK_CATALOG, TASK_IDS };

// Today plus 30 full past days, so the oldest day shown is never partly deleted.
export const TRACKING_RETENTION_MS = 31 * 86400000;
export type Role = "admin" | "lead" | "user";
/** Admins and leads see everyone; a user sees only their own activity. */
export const canViewAll = (role: string) => role === "admin" || role === "lead";

export interface TrackingRow {
  date: string;
  domain: string;
  foregroundMs: number;
  activeMs: number;
  idleMs: number;
  clicks: number;
  scrolls: number;
  movementSeconds: number;
  lastSeen: number;
}
export interface TrackingPageRow extends TrackingRow { path: string; title: string }
export interface TrackingReportRow extends TrackingRow { userId: string; name: string }
export interface TrackingReport {
  rows: TrackingReportRow[];
  /** `client` is the browser and system ("Safari · macOS"); `hostAccess` false means the browser blocks the extension from seeing websites. */
  devices: { userId: string; lastSyncAt: number; enabled: boolean; pageDetail: boolean; client: string; hostAccess: boolean }[];
}
export type TimelineKind = "page" | "outside" | "away" | "lunch" | "break";
export type BreakClassification = "lunch" | "approved_break";
/** One stretch of time: on one page, outside the browser, away, or on break. */
export interface TimelineSegment {
  date: string; start: number; end: number; kind: TimelineKind;
  domain: string; path: string; title: string;
  task?: string; classifiedAs?: BreakClassification;
  activeMs: number; idleMs: number; movementSeconds: number; clicks: number;
  /** Which browser sent it, on reads only. */
  client?: string;
}
export interface TaskRow {
  date: string; task: string; domain: string;
  foregroundMs: number; activeMs: number; idleMs: number;
  clicks: number; sessions: number; lastSeen: number;
}
/** One click: where, and the clicked link or button label. `link` is the destination as domain + path. */
export interface ClickEvent { date: string; at: number; domain: string; path: string; label: string; link: string; client?: string }
/** One page of the log, newest first. `next` is the `before` cursor for the following page, null at the end. */
export interface Timeline { segments: TimelineSegment[]; clicks: ClickEvent[]; next: number | null }
export interface PageList {
  pages: (Omit<TrackingPageRow, "date" | "domain" | "lastSeen">)[];
  total: number;
}

/** One TA System opening's pages for a day, merged across browsers. */
export interface JobPage { domain: string; path: string; foregroundMs: number; activeMs: number; clicks: number }

/** Browser and system label an extension sends, such as "Safari · macOS". Anything else is ignored. */
export const validClient = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9 ·.()-]{1,40}$/.test(value);

const SHORT = new Set(["hh", "jd", "eod"]);
const readable = (part: string) => part.length >= 20 ? `${part.slice(0, 6)}…` : SHORT.has(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1).replaceAll("-", " ");
/**
 * The TA System opening a page belongs to, and a readable name for the page inside it:
 * `/openings/:id/**`, `/review/:id` and `/strategy/:id`. Null for pages outside a job. An id of `*` came from an older extension that masked it.
 */
export function taJob(path: string): { job: string; section: string } | null {
  const [top, job, ...rest] = path.split("?")[0].split("/").filter(Boolean);
  if (!job || !(top === "openings" && job !== "new" || top === "review" || top === "strategy" && job !== "manage")) return null;
  return { job, section: top !== "openings" ? readable(top) : rest.length ? rest.map(readable).join(" › ") : "Overview" };
}

export const duration = (ms: number) => `${Math.floor(ms / 3600000)}h ${Math.floor(ms / 60000) % 60}m ${Math.floor(ms / 1000) % 60}s`;
export function trackingDay(time = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
}
export function validTrackingDate(value: string, now = Date.now()) {
  const start = Date.parse(`${value}T00:00:00+05:30`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(start) && trackingDay(start) === value && value <= trackingDay(now) && start > now - TRACKING_RETENTION_MS;
}

const FIELDS = ["foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds", "lastSeen"] as const;
export const validDomain = (domain: unknown): domain is string =>
  typeof domain === "string" && domain.length <= 253 && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(domain) && !domain.includes("..");

/** The checks a domain row and a page row share. */
function checkRow(value: unknown, now: number): TrackingRow {
  if (!value || typeof value !== "object") throw new Error("Invalid website row.");
  const row = value as TrackingRow;
  if (typeof row.date !== "string" || !validTrackingDate(row.date, now)) throw new Error("Date must be within the last 30 days.");
  if (!validDomain(row.domain)) throw new Error("Send website domains only.");
  for (const field of FIELDS) if (!Number.isSafeInteger(row[field]) || row[field] < 0) throw new Error("Invalid activity count.");
  if (row.foregroundMs > 86400000 || row.activeMs + row.idleMs !== row.foregroundMs || row.movementSeconds > 86400 || row.clicks > 10000000 || row.scrolls > 10000000) throw new Error("Invalid daily totals.");
  if (row.lastSeen < now - TRACKING_RETENTION_MS || row.lastSeen > now + 60000 || trackingDay(row.lastSeen - 1) !== row.date && trackingDay(row.lastSeen) !== row.date) throw new Error("Invalid activity timestamp.");
  return row;
}
const pick = <T extends TrackingRow>(row: T, extra: string[] = []) =>
  Object.fromEntries(["date", "domain", ...extra, ...FIELDS].map(field => [field, row[field as keyof T]])) as unknown as T;

export function validateTrackingRows(input: unknown, now = Date.now()): TrackingRow[] {
  if (!Array.isArray(input) || input.length > 200) throw new Error("Send at most 200 website rows at a time.");
  return input.map(value => pick(checkRow(value, now)));
}

/** Pages are optional, so an older extension that sends none keeps working. */
export function validatePageRows(input: unknown = [], now = Date.now()): TrackingPageRow[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Send at most 100 pages at a time.");
  // A refused page is dropped on its own: one bad page must not block every page after it.
  return input.flatMap(value => { try { return [checkPageRow(value, now)]; } catch { return []; } });
}

/** True when `path` is exactly what the extension records for this domain ("" for time-only sites). */
function normalPath(domain: string, path: unknown) {
  if (path === "") return pageOf(`https://${domain}/`) === null;
  const normal = typeof path === "string" && path.length <= 300 && path.startsWith("/") && !/[\s#]/.test(path) ? pageOf(`https://${domain}${path}`) : null;
  return !!normal && normal.path === path && normal.domain === domain;
}
const recent = (time: unknown, now: number): time is number =>
  Number.isSafeInteger(time) && (time as number) >= now - TRACKING_RETENTION_MS && (time as number) <= now + 60000;

/** Task rows are dropped one by one when refused, like pages. */
export function validateTaskRows(input: unknown = [], now = Date.now()): TaskRow[] {
  if (!Array.isArray(input) || input.length > 200) throw new Error("Send at most 200 task rows at a time.");
  return input.flatMap(value => {
    try {
      const r = (value ?? {}) as TaskRow;
      if (typeof r.date !== "string" || !validTrackingDate(r.date, now)) throw new Error("Invalid task date.");
      if (typeof r.task !== "string" || !TASK_IDS.has(r.task)) throw new Error("Invalid task.");
      if (!validDomain(r.domain)) throw new Error("Invalid task domain.");
      for (const f of ["foregroundMs", "activeMs", "idleMs", "clicks", "sessions", "lastSeen"] as const) {
        if (!Number.isSafeInteger(r[f]) || r[f] < 0) throw new Error("Invalid task count.");
      }
      if (r.foregroundMs > 86400000 || r.activeMs + r.idleMs !== r.foregroundMs || r.clicks > 10000000 || r.sessions > 100000) throw new Error("Invalid task totals.");
      if (r.lastSeen < now - TRACKING_RETENTION_MS || r.lastSeen > now + 60000) throw new Error("Invalid task timestamp.");
      return [{ date: r.date, task: r.task, domain: r.domain, foregroundMs: r.foregroundMs, activeMs: r.activeMs, idleMs: r.idleMs, clicks: r.clicks, sessions: r.sessions, lastSeen: r.lastSeen }];
    } catch { return []; }
  });
}

/** Timeline segments are dropped one by one when refused, like pages. */
export function validateTimeline(input: unknown = [], now = Date.now()): TimelineSegment[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Send at most 100 timeline segments at a time.");
  return input.flatMap(value => { try { return [checkSegment(value, now)]; } catch { return []; } });
}

export function checkSegment(value: unknown, now = Date.now()): TimelineSegment {
  const s = (value ?? {}) as TimelineSegment;
  if (!["page", "outside", "away", "lunch", "break"].includes(s.kind)) throw new Error("Invalid timeline kind.");
  if (!recent(s.start, now) || !recent(s.end, now) || s.end < s.start || trackingDay(s.start) !== s.date) throw new Error("Invalid timeline time.");
  for (const field of ["activeMs", "idleMs", "movementSeconds", "clicks"] as const) if (!Number.isSafeInteger(s[field]) || s[field] < 0) throw new Error("Invalid timeline count.");
  if (s.activeMs + s.idleMs !== s.end - s.start || s.movementSeconds > (s.end - s.start) / 1000 + 60 || s.clicks > 1000000) throw new Error("Invalid timeline totals.");
  const page = s.kind === "page";
  if (page ? !validDomain(s.domain) || !normalPath(s.domain, s.path) : s.domain !== "" || s.path !== "") throw new Error("Send page paths only.");
  if (typeof s.title !== "string") throw new Error("Invalid page title.");
  const title = page && s.path && titleAllowed(s.domain) ? s.title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";
  const task = page && typeof s.task === "string" && TASK_IDS.has(s.task) ? s.task : undefined;
  return { date: s.date, start: s.start, end: s.end, kind: s.kind, domain: s.domain, path: s.path, title, ...(task ? { task } : {}), activeMs: s.activeMs, idleMs: s.idleMs, movementSeconds: s.movementSeconds, clicks: s.clicks };
}

export function validateClicks(input: unknown = [], now = Date.now()): ClickEvent[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Send at most 100 clicks at a time.");
  return input.flatMap(value => { try { return [checkClick(value, now)]; } catch { return []; } });
}

export function checkClick(value: unknown, now = Date.now()): ClickEvent {
  const c = (value ?? {}) as ClickEvent;
  if (!recent(c.at, now) || trackingDay(c.at) !== c.date) throw new Error("Invalid click time.");
  if (!validDomain(c.domain) || !normalPath(c.domain, c.path)) throw new Error("Send page paths only.");
  if (typeof c.label !== "string" || typeof c.link !== "string") throw new Error("Invalid click.");
  // Labels and links only where the extension keeps them: pages with titles allowed.
  const detail = c.path !== "" && titleAllowed(c.domain);
  const slash = c.link.indexOf("/");
  if (c.link && (!detail || slash < 1 || !validDomain(c.link.slice(0, slash)) || !normalPath(c.link.slice(0, slash), c.link.slice(slash)))) throw new Error("Send link paths only.");
  return { date: c.date, at: c.at, domain: c.domain, path: c.path, label: detail ? cleanLabel(c.label) : "", link: c.link };
}

/** One page row, re-checked with the extension's own rules. Throws if it would change. */
export function checkPageRow(value: unknown, now = Date.now()): TrackingPageRow {
  const row = checkRow(value, now) as TrackingPageRow;
  // Re-run the extension's own rules: anything they would change (a #fragment, an
  // unlisted query string, an unmasked id, a webmail address) is refused, not trusted.
  if (row.path === "" || !normalPath(row.domain, row.path)) throw new Error("Send page paths only.");
  if (typeof row.title !== "string") throw new Error("Invalid page title.");
  const title = titleAllowed(row.domain) ? row.title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";
  return { ...pick(row, ["path"]), title };
}

/** Website categories for the analytics charts. A subdomain takes its parent's category; anything unlisted is "Other". */
export const CATEGORIES: Record<string, string> = Object.fromEntries(Object.entries({
  "Recruiting": ["linkedin.com", "indeed.com", "glassdoor.com", "monster.com", "ziprecruiter.com", "naukri.com", "topjobs.lk", "xpress.jobs", "workable.com", "greenhouse.io", "lever.co"],
  "Email": ["mail.google.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com"],
  "Communication": ["slack.com", "teams.microsoft.com", "teams.live.com", "meet.google.com", "zoom.us", "web.whatsapp.com", "calendar.google.com", "chat.google.com"],
  "Docs & work": ["career141.com", "docs.google.com", "drive.google.com", "sheets.google.com", "notion.so", "office.com", "excel.office.com", "onedrive.live.com", "sheets.live.com", "sharepoint.com", "trello.com", "asana.com", "clickup.com", "monday.com", "atlassian.net", "chatgpt.com", "chat.openai.com", "claude.ai", "gemini.google.com", "perplexity.ai", "localhost"],
  "Social": ["facebook.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "reddit.com", "pinterest.com", "snapchat.com"],
  "Entertainment": ["youtube.com", "netflix.com", "primevideo.com", "spotify.com", "twitch.tv", "disneyplus.com"],
  "Shopping": ["amazon.com", "ebay.com", "aliexpress.com", "daraz.lk", "temu.com"],
  "News": ["bbc.com", "cnn.com", "dailymirror.lk", "newsfirst.lk", "news.google.com"],
}).flatMap(([category, domains]) => domains.map(domain => [domain, category])));
export function categoryOf(domain: string) {
  for (let d = domain.replace(/^www\./, ""); d; d = d.slice(d.indexOf(".") + 1 || d.length)) if (CATEGORIES[d]) return CATEGORIES[d];
  return "Other";
}

/** One day for the charts. Outside and away are only known from the timeline (`hasTimeline`). */
export interface DaySummary {
  date: string; workedMs: number; insideMs: number; outsideMs: number; awayMs: number;
  clicks: number; scrolls: number; movementSeconds: number; hasTimeline: boolean;
  /** Website time on the TA System, and on recruiting websites (the "Recruiting" category). */
  taMs: number; recruitingMs: number;
}
export interface Analytics { days: DaySummary[]; domains: { domain: string; category: string; foregroundMs: number; activeMs: number; clicks: number }[] }
/** Every active person's days for a range, for the team dashboard. */
export interface Team { people: { userId: string; name: string; days: DaySummary[] }[] }
type Ms = { category: string; foregroundMs: number };
type SiteMs = { domain: string; category: string; foregroundMs: number };
/** One person's day as stored in trackingDaily: the day's numbers, time per category and the top 15 websites. */
export interface DailyRollup extends DaySummary { categories: Ms[]; topDomains: SiteMs[] }
/** `people` counts who was active that day. */
export type GroupDay = DaySummary & { people: number };
export interface GroupPerson { userId: string; name: string; workedMs: number; insideMs: number; outsideMs: number; awayMs: number; taMs: number; recruitingMs: number; clicks: number; daysActive: number; avgWorkedMs: number; hasTimeline: boolean; days?: DaySummary[]; topDomains?: SiteMs[]; enabled?: boolean; stoppedAt?: number; lastSyncAt?: number }
/** The whole team for a range: per-day totals, time per category, top 15 websites, and each person's totals (most worked first). */
/** `people` lists everyone active, including those with no activity in the range. */
export interface Group { days: GroupDay[]; categories: Ms[]; domains: SiteMs[]; people: GroupPerson[] }
/** One LinkedIn page a person visited, merged across browsers. `url` is null when the address is masked. */
export interface LinkedinPage { date: string; kind: LinkedinKind; path: string; title: string; url: string | null; foregroundMs: number; clicks: number }
export type LinkedinKind = "profile" | "recruiter" | "job" | "other";
export interface LinkedinSession { date: string; start: number; end: number; durationMs: number; activeMs: number; idleMs: number; tasks: string[]; pages: number; profiles?: { title: string; url: string | null; path: string }[] }
export interface LinkedinProjectCandidate { path: string; name: string; url: string | null; totalMs: number; activeMs: number }
export interface LinkedinProject { projectId: string; title: string; totalMs: number; activeMs: number; sourcingMs: number; profileReviewMs: number; candidates: LinkedinProjectCandidate[] }
export interface LinkedinProjectSummary { totalRecruiterMs: number; totalActiveMs: number; unassignedMs: number; projects: LinkedinProject[] }
/** Newest day first. `truncated` is true when more than 1000 pages were found: the oldest are cut. */
export interface LinkedinVisits { pages: LinkedinPage[]; sessions?: LinkedinSession[]; projects?: LinkedinProjectSummary; truncated: boolean }

/** What a LinkedIn path is: a profile (including a Recruiter profile), a Recruiter page, a job page, or anything else. */
export function linkedinKind(path: string): LinkedinKind {
  const p = path.split("?")[0];
  if (/^\/in\/[^/]+/.test(p) || /^\/talent\/(.*\/)?profile(\/|$)/.test(p)) return "profile";
  if (/^\/(talent|recruiter)(\/|$)/.test(p)) return "recruiter";
  if (/^\/(jobs|hiring)(\/|$)/.test(p)) return "job";
  return "other";
}

/** A page's address, or null when it was masked (`*`), is a time-only site, or has no page. */
export function pageUrl(domain: string, path: string): string | null {
  if (!validDomain(domain) || !path.startsWith("/") || path.includes("*") || pageOf(`https://${domain}/`) === null) return null;
  return `https://${domain}${path}`;
}

/** One person's day for trackingDaily, from their rows and timeline for that date. */
export function dayRollup(rows: TrackingRow[], segments: Span[], date: string): DailyRollup {
  const { days: [day], domains } = summarize(rows, segments, [date]);
  const categories = new Map<string, number>();
  for (const d of domains) categories.set(d.category, (categories.get(d.category) ?? 0) + d.foregroundMs);
  return { ...day, categories: [...categories].map(([category, foregroundMs]) => ({ category, foregroundMs })), topDomains: domains.slice(0, 15).map(({ domain, category, foregroundMs }) => ({ domain, category, foregroundMs })) };
}

const SUMS = ["workedMs", "insideMs", "outsideMs", "awayMs", "clicks", "scrolls", "movementSeconds", "taMs", "recruitingMs"] as const;
/** Team-wide totals from everyone's stored days. A person is active on a day with any time inside the browser or worked. */
export function groupOf(rollups: (DailyRollup & { userId: string })[], names: Map<string, string>, dates: string[]): Group {
  const days = new Map<string, GroupDay>(dates.map(date => [date, { date, workedMs: 0, insideMs: 0, outsideMs: 0, awayMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, taMs: 0, recruitingMs: 0, hasTimeline: false, people: 0 }]));
  const people = new Map<string, GroupPerson>([...names].map(([userId, name]) => [userId, { userId, name, workedMs: 0, insideMs: 0, outsideMs: 0, awayMs: 0, taMs: 0, recruitingMs: 0, clicks: 0, daysActive: 0, avgWorkedMs: 0, hasTimeline: false }])), categories = new Map<string, number>(), sites = new Map<string, SiteMs>();
  const active = new Map<string, typeof rollups>();
  const personSites = new Map<string, Map<string, SiteMs>>();
  for (const r of rollups) {
    const day = days.get(r.date), name = names.get(r.userId);
    if (!day || name === undefined) continue;
    const person = people.get(r.userId)!;
    day.hasTimeline ||= r.hasTimeline; person.hasTimeline ||= r.hasTimeline;
    for (const f of SUMS) day[f] += r[f];
    for (const f of ["workedMs", "insideMs", "outsideMs", "awayMs", "taMs", "recruitingMs", "clicks"] as const) person[f] += r[f];
    if (r.workedMs > 0 || r.insideMs > 0) { day.people++; person.daysActive++; active.set(r.userId, [...(active.get(r.userId) ?? []), r]); }
    for (const c of r.categories) categories.set(c.category, (categories.get(c.category) ?? 0) + c.foregroundMs);
    let pSites = personSites.get(r.userId);
    if (!pSites) personSites.set(r.userId, pSites = new Map());
    for (const s of r.topDomains) {
      const site = sites.get(s.domain) ?? { ...s, foregroundMs: 0 }; site.foregroundMs += s.foregroundMs; sites.set(s.domain, site);
      const ps = pSites.get(s.domain) ?? { ...s, foregroundMs: 0 }; ps.foregroundMs += s.foregroundMs; pSites.set(s.domain, ps);
    }
  }
  // Today is a partial day, so the average leaves it out when the person has other active days.
  for (const p of people.values()) {
    const mine = active.get(p.userId) ?? [], done = mine.filter(r => r.date !== trackingDay()), use = done.length ? done : mine;
    p.avgWorkedMs = use.length ? Math.round(use.reduce((sum, r) => sum + r.workedMs, 0) / use.length) : 0;
    p.days = mine.map(({ categories: _c, topDomains: _t, ...d }) => d).sort((a, b) => b.date.localeCompare(a.date));
    const pSites = personSites.get(p.userId);
    if (pSites) p.topDomains = [...pSites.values()].sort((a, b) => b.foregroundMs - a.foregroundMs).slice(0, 8);
  }
  return {
    days: [...days.values()],
    categories: [...categories].map(([category, foregroundMs]) => ({ category, foregroundMs })).sort((a, b) => b.foregroundMs - a.foregroundMs),
    // shortcut: each person's top 15 sites are summed, so a site just outside everyone's top 15 is undercounted.
    domains: [...sites.values()].sort((a, b) => b.foregroundMs - a.foregroundMs).slice(0, 15),
    people: [...people.values()].sort((a, b) => b.workedMs - a.workedMs),
  };
}

export const isTaDomain = (domain: string) => TA_DOMAINS.some(ta => domain === ta || domain.endsWith(`.${ta}`));

/** Every date from `from` to `to`, inclusive. Colombo has no DST, so a day is always 24h. */
export function dateRange(from: string, to: string) {
  const dates: string[] = [];
  for (let t = Date.parse(`${from}T12:00:00+05:30`); trackingDay(t) <= to && dates.length < 31; t += 86400000) dates.push(trackingDay(t));
  return dates;
}

type Span = Pick<TimelineSegment, "date" | "kind" | "start" | "end" | "activeMs" | "idleMs">;
const RANK: Record<TimelineKind, number> = { page: 3, outside: 2, away: 1, lunch: 1, break: 1 };
/**
 * Two browsers log the same minutes: while someone works in browser B, browser A logs "outside".
 * Each moment counts once, as the best kind any browser saw (page > outside > away), with that segment's share of active time.
 */
export function mergeSegments(segments: Span[]): Span[] {
  const sorted = segments.filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
  const cuts = [...new Set(sorted.flatMap(s => [s.start, s.end]))].sort((a, b) => a - b);
  const ratio = (s: Span) => s.activeMs / (s.end - s.start);
  const merged: Span[] = [];
  let open: Span[] = [], next = 0;
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    while (next < sorted.length && sorted[next].start <= a) open.push(sorted[next++]);
    open = open.filter(s => s.end > a);
    if (!open.length) continue;
    const best = open.reduce((x, y) => RANK[y.kind] > RANK[x.kind] || RANK[y.kind] === RANK[x.kind] && ratio(y) > ratio(x) ? y : x);
    const activeMs = Math.round((b - a) * ratio(best));
    merged.push({ date: best.date, kind: best.kind, start: a, end: b, activeMs, idleMs: b - a - activeMs });
  }
  return merged;
}

/** Worked = active time on pages and in other apps; away = idle time anywhere. Days without a timeline fall back to browser rows. */
export function summarize(rows: TrackingRow[], segments: Span[], dates: string[]): Analytics {
  const days = new Map(dates.map(date => [date, { date, workedMs: 0, insideMs: 0, outsideMs: 0, awayMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, hasTimeline: false, taMs: 0, recruitingMs: 0 }]));
  const domains = new Map<string, Analytics["domains"][number]>();
  for (const s of mergeSegments(segments)) {
    const day = days.get(s.date);
    if (!day) continue;
    day.hasTimeline = true;
    if (s.kind !== "away" && s.kind !== "lunch" && s.kind !== "break") day.workedMs += s.activeMs;
    if (s.kind === "page") day.insideMs += s.end - s.start;
    if (s.kind === "outside") day.outsideMs += s.end - s.start;
    day.awayMs += s.idleMs;
  }
  for (const row of rows) {
    const day = days.get(row.date);
    if (!day) continue;
    day.clicks += row.clicks; day.scrolls += row.scrolls; day.movementSeconds += row.movementSeconds;
    const site = domains.get(row.domain) ?? { domain: row.domain, category: categoryOf(row.domain), foregroundMs: 0, activeMs: 0, clicks: 0 };
    if (isTaDomain(row.domain)) day.taMs += row.foregroundMs;
    if (site.category === "Recruiting") day.recruitingMs += row.foregroundMs;
    site.foregroundMs += row.foregroundMs; site.activeMs += row.activeMs; site.clicks += row.clicks;
    domains.set(row.domain, site);
  }
  for (const day of days.values()) if (!day.hasTimeline) {
    const own = rows.filter(r => r.date === day.date);
    day.workedMs = own.reduce((sum, r) => sum + r.activeMs, 0);
    day.insideMs = own.reduce((sum, r) => sum + r.foregroundMs, 0);
  }
  return { days: [...days.values()], domains: [...domains.values()].sort((a, b) => b.foregroundMs - a.foregroundMs) };
}

export interface IdleSession {
  id?: string;
  date: string;
  start: number;
  end: number;
  durationMs: number;
  kind: "away" | "lunch" | "break";
  classification: "lunch" | "approved_break" | "unclassified";
  short?: boolean;
}

export interface IdleSummary {
  totalIdleMs: number;
  totalActiveMs: number;
  lunchMs: number;
  approvedBreakMs: number;
  unclassifiedIdleMs: number;
  shortBreakCount?: number;
  shortBreakMs?: number;
  idleFrequency: number;
  extended10mCount: number;
  extended10mMs: number;
  extended15mCount: number;
  extended15mMs: number;
  extended20mCount: number;
  extended20mMs: number;
  sessions: IdleSession[];
}

const MIN_BREAK_MS = 2 * 60000;
const MIN_IDLE_SESSION_MS = 60000;
const MERGE_BREAK_GAP_MS = 5 * 60000;

export function summarizeIdleSessions(segments: (TimelineSegment & { _id?: string })[]): IdleSummary {
  let totalActiveMs = 0, totalIdleMs = 0, lunchMs = 0, approvedBreakMs = 0, unclassifiedIdleMs = 0;
  let shortBreakCount = 0, shortBreakMs = 0;
  let extended10mCount = 0, extended10mMs = 0, extended15mCount = 0, extended15mMs = 0, extended20mCount = 0, extended20mMs = 0;
  const raw: IdleSession[] = [];
  for (const s of segments) {
    if (s.end <= s.start) continue;
    if (s.kind === "page" || s.kind === "outside") {
      totalActiveMs += s.activeMs;
      totalIdleMs += s.idleMs;
      unclassifiedIdleMs += s.idleMs;
      continue;
    }
    const durationMs = s.end - s.start;
    const classification: IdleSession["classification"] =
      s.kind === "lunch" || s.classifiedAs === "lunch" ? "lunch" :
      s.kind === "break" || s.classifiedAs === "approved_break" ? "approved_break" : "unclassified";
    raw.push({ ...(s._id ? { id: String(s._id) } : {}), date: s.date, start: s.start, end: s.end, durationMs, kind: s.kind, classification });
  }
  // Merge consecutive lunch/break sessions of the same type within 5 minutes.
  raw.sort((a, b) => a.start - b.start);
  const merged: IdleSession[] = [];
  for (const cur of raw) {
    const prev = merged.at(-1);
    if (
      prev &&
      prev.date === cur.date &&
      prev.classification !== "unclassified" &&
      prev.classification === cur.classification &&
      cur.start - prev.end <= MERGE_BREAK_GAP_MS
    ) {
      prev.end = Math.max(prev.end, cur.end);
      prev.durationMs += cur.durationMs;
    } else {
      merged.push({ ...cur });
    }
  }
  const sessions: IdleSession[] = [];
  for (const s of merged) {
    totalIdleMs += s.durationMs;
    if (s.classification !== "unclassified" && s.durationMs < MIN_BREAK_MS) {
      shortBreakCount++;
      shortBreakMs += s.durationMs;
      unclassifiedIdleMs += s.durationMs;
      sessions.push({ ...s, short: true });
      continue;
    }
    if (s.classification === "unclassified" && s.durationMs < MIN_IDLE_SESSION_MS) {
      unclassifiedIdleMs += s.durationMs;
      continue;
    }
    if (s.classification === "lunch") lunchMs += s.durationMs;
    else if (s.classification === "approved_break") approvedBreakMs += s.durationMs;
    else {
      unclassifiedIdleMs += s.durationMs;
      if (s.durationMs >= 20 * 60000) { extended20mCount++; extended20mMs += s.durationMs; }
      else if (s.durationMs >= 15 * 60000) { extended15mCount++; extended15mMs += s.durationMs; }
      else if (s.durationMs >= 10 * 60000) { extended10mCount++; extended10mMs += s.durationMs; }
    }
    sessions.push(s);
  }
  sessions.sort((a, b) => b.start - a.start);
  return {
    totalIdleMs, totalActiveMs, lunchMs, approvedBreakMs, unclassifiedIdleMs,
    shortBreakCount, shortBreakMs,
    idleFrequency: sessions.filter(s => !s.short).length,
    extended10mCount, extended10mMs, extended15mCount, extended15mMs, extended20mCount, extended20mMs,
    sessions,
  };
}

const cleanLinkedinTitle = (title: string) =>
  title.replace(/\s*[|\-–]\s*(LinkedIn Recruiter|LinkedIn Talent Solutions|LinkedIn).*$/i, "").trim();

/** Group LinkedIn Recruiter segments by Project ID and attribute candidate profile views to the active project. */
export function linkedinProjects(
  segments: Pick<TimelineSegment, "date" | "kind" | "domain" | "path" | "title" | "start" | "end" | "activeMs">[],
): LinkedinProjectSummary {
  const sorted = segments
    .filter(s => s.kind === "page" && (s.domain === "linkedin.com" || s.domain.endsWith(".linkedin.com")) && s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const projects = new Map<string, {
    projectId: string;
    title: string;
    totalMs: number;
    activeMs: number;
    sourcingMs: number;
    profileReviewMs: number;
    candidates: Map<string, LinkedinProjectCandidate>;
  }>();

  let totalRecruiterMs = 0, totalActiveMs = 0, unassignedMs = 0;
  let activeDate = "", activeProjectId = "";

  for (const s of sorted) {
    const dur = s.end - s.start;
    const path = (s.path || "").split("?")[0];
    const kind = linkedinKind(path);
    const hireMatch = path.match(/^\/talent\/hire\/([^/]+)|^\/recruiter\/projects\/([^/]+)/);
    const explicitProjectId = hireMatch?.[1] || hireMatch?.[2] || "";
    const isRecruiter = kind === "recruiter" || /^\/(talent|recruiter)(\/|$)/.test(path);

    if (s.date !== activeDate) { activeDate = s.date; activeProjectId = ""; }
    if (explicitProjectId) activeProjectId = explicitProjectId;

    const projectId = explicitProjectId || (kind === "profile" && activeProjectId ? activeProjectId : "");
    if (!isRecruiter && !projectId) continue;

    totalRecruiterMs += dur;
    totalActiveMs += s.activeMs;

    if (!projectId) {
      unassignedMs += dur;
      continue;
    }

    let proj = projects.get(projectId);
    if (!proj) {
      proj = { projectId, title: `Project ${projectId}`, totalMs: 0, activeMs: 0, sourcingMs: 0, profileReviewMs: 0, candidates: new Map() };
      projects.set(projectId, proj);
    }
    proj.totalMs += dur;
    proj.activeMs += s.activeMs;

    const isProfile = kind === "profile" || /\/profile\/[^/]+/.test(path);
    if (isProfile) {
      proj.profileReviewMs += dur;
      const candKey = path.match(/^\/in\/[^/]+|^\/talent\/(?:.*\/)?profile\/[^/]+/)?.[0] ?? path;
      const existing = proj.candidates.get(candKey);
      const candName = cleanLinkedinTitle(s.title) || candKey;
      if (existing) {
        existing.totalMs += dur;
        existing.activeMs += s.activeMs;
        if (candName && existing.name === candKey) existing.name = candName;
      } else {
        proj.candidates.set(candKey, { path: candKey, name: candName, url: pageUrl("www.linkedin.com", path), totalMs: dur, activeMs: s.activeMs });
      }
    } else {
      proj.sourcingMs += dur;
      const cleaned = cleanLinkedinTitle(s.title);
      if (cleaned && proj.title === `Project ${projectId}`) proj.title = cleaned;
    }
  }

  return {
    totalRecruiterMs,
    totalActiveMs,
    unassignedMs,
    projects: [...projects.values()]
      .map(p => ({ ...p, candidates: [...p.candidates.values()].sort((a, b) => b.totalMs - a.totalMs) }))
      .sort((a, b) => b.totalMs - a.totalMs),
  };
}

/** Group consecutive LinkedIn timeline segments (within a 5-minute gap) into Individual Search Sessions, including all clicked/visited links. */
export function linkedinSessions(
  segments: Pick<TimelineSegment, "date" | "kind" | "domain" | "path" | "title" | "task" | "start" | "end" | "activeMs" | "idleMs">[],
  clicks: Pick<ClickEvent, "at" | "domain" | "path" | "label" | "link">[] = [],
): LinkedinSession[] {
  const GAP_MS = 5 * 60000;
  const li = segments
    .filter(s => s.kind === "page" && (s.domain === "linkedin.com" || s.domain.endsWith(".linkedin.com")) && s.end > s.start)
    .sort((a, b) => a.start - b.start);
  const sessions: (LinkedinSession & { _tasks: Set<string>; _paths: Set<string>; _profiles: Map<string, { title: string; url: string | null; path: string }> })[] = [];
  const addLink = (map: Map<string, { title: string; url: string | null; path: string }>, path: string, title: string, explicitUrl?: string | null) => {
    if (!path) return;
    const url = explicitUrl !== undefined ? explicitUrl : pageUrl("www.linkedin.com", path);
    const label = cleanLinkedinTitle(title) || path;
    if (!map.has(path)) map.set(path, { title: label, url, path });
  };
  for (const s of li) {
    const last = sessions.at(-1);
    if (last && last.date === s.date && s.start - last.end <= GAP_MS) {
      last.end = Math.max(last.end, s.end);
      last.durationMs = last.end - last.start;
      last.activeMs += s.activeMs;
      last.idleMs += s.idleMs;
      if (s.task) last._tasks.add(s.task);
      if (s.path) last._paths.add(s.path);
      addLink(last._profiles, s.path, s.title || "");
    } else {
      const _profiles = new Map<string, { title: string; url: string | null; path: string }>();
      addLink(_profiles, s.path, s.title || "");
      sessions.push({
        date: s.date,
        start: s.start,
        end: s.end,
        durationMs: s.end - s.start,
        activeMs: s.activeMs,
        idleMs: s.idleMs,
        tasks: [],
        pages: 0,
        _tasks: new Set(s.task ? [s.task] : []),
        _paths: new Set(s.path ? [s.path] : []),
        _profiles,
      });
    }
  }
  for (const c of clicks) {
    if (!(c.domain === "linkedin.com" || c.domain.endsWith(".linkedin.com"))) continue;
    const target = sessions.find(s => c.at >= s.start && c.at <= s.end);
    if (!target) continue;
    if (c.link) {
      const slash = c.link.indexOf("/");
      const dom = slash > 0 ? c.link.slice(0, slash) : c.domain;
      const p = slash > 0 ? c.link.slice(slash) : c.link;
      if (dom === "linkedin.com" || dom.endsWith(".linkedin.com")) {
        addLink(target._profiles, p, c.label || p, pageUrl(dom, p));
      }
    } else if (c.path) {
      addLink(target._profiles, c.path, c.label || c.path);
    }
  }
  return sessions
    .map(({ _tasks, _paths, _profiles, ...rest }) => ({ ...rest, tasks: [..._tasks], pages: _paths.size, profiles: [..._profiles.values()] }))
    .sort((a, b) => b.start - a.start);
}
