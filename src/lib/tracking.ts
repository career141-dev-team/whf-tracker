// The page rules live in the extension; the server re-checks everything it receives with the same code.
import { pageOf, titleAllowed, cleanLabel } from "../../career141-browser-tracker/core.js";

export const TRACKING_RETENTION_MS = 30 * 86400000;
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
  devices: { userId: string; lastSyncAt: number; enabled: boolean; pageDetail: boolean }[];
}
export type TimelineKind = "page" | "outside" | "away";
/** One stretch of time: on one page, outside the browser, or away. */
export interface TimelineSegment {
  date: string; start: number; end: number; kind: TimelineKind;
  domain: string; path: string; title: string;
  activeMs: number; idleMs: number; movementSeconds: number; clicks: number;
}
/** One click: where, and the clicked link or button label. `link` is the destination as domain + path. */
export interface ClickEvent { date: string; at: number; domain: string; path: string; label: string; link: string }
export interface Timeline { segments: TimelineSegment[]; clicks: ClickEvent[] }
export interface PageList {
  pages: (Omit<TrackingPageRow, "date" | "domain" | "lastSeen">)[];
  total: number;
}

export const duration = (ms: number) => `${Math.floor(ms / 3600000)}h ${Math.floor(ms / 60000) % 60}m ${Math.floor(ms / 1000) % 60}s`;
export function trackingDay(time = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
}
export function validTrackingDate(value: string, now = Date.now()) {
  const start = Date.parse(`${value}T00:00:00+05:30`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(start) && trackingDay(start) === value && value <= trackingDay(now) && start + 86400000 > now - TRACKING_RETENTION_MS;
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

/** Timeline segments are dropped one by one when refused, like pages. */
export function validateTimeline(input: unknown = [], now = Date.now()): TimelineSegment[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Send at most 100 timeline segments at a time.");
  return input.flatMap(value => { try { return [checkSegment(value, now)]; } catch { return []; } });
}

export function checkSegment(value: unknown, now = Date.now()): TimelineSegment {
  const s = (value ?? {}) as TimelineSegment;
  if (!["page", "outside", "away"].includes(s.kind)) throw new Error("Invalid timeline kind.");
  if (!recent(s.start, now) || !recent(s.end, now) || s.end < s.start || trackingDay(s.start) !== s.date) throw new Error("Invalid timeline time.");
  for (const field of ["activeMs", "idleMs", "movementSeconds", "clicks"] as const) if (!Number.isSafeInteger(s[field]) || s[field] < 0) throw new Error("Invalid timeline count.");
  if (s.activeMs + s.idleMs !== s.end - s.start || s.movementSeconds > (s.end - s.start) / 1000 + 60 || s.clicks > 1000000) throw new Error("Invalid timeline totals.");
  const page = s.kind === "page";
  if (page ? !validDomain(s.domain) || !normalPath(s.domain, s.path) : s.domain !== "" || s.path !== "") throw new Error("Send page paths only.");
  if (typeof s.title !== "string") throw new Error("Invalid page title.");
  const title = page && s.path && titleAllowed(s.domain) ? s.title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";
  return { date: s.date, start: s.start, end: s.end, kind: s.kind, domain: s.domain, path: s.path, title, activeMs: s.activeMs, idleMs: s.idleMs, movementSeconds: s.movementSeconds, clicks: s.clicks };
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
  "Docs & work": ["career141.com", "docs.google.com", "drive.google.com", "sheets.google.com", "notion.so", "office.com", "sharepoint.com", "trello.com", "asana.com", "clickup.com", "monday.com", "atlassian.net", "chatgpt.com", "claude.ai", "localhost"],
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
}
export interface Analytics { days: DaySummary[]; domains: { domain: string; category: string; foregroundMs: number; activeMs: number; clicks: number }[] }

/** Every date from `from` to `to`, inclusive. Colombo has no DST, so a day is always 24h. */
export function dateRange(from: string, to: string) {
  const dates: string[] = [];
  for (let t = Date.parse(`${from}T12:00:00+05:30`); trackingDay(t) <= to && dates.length < 31; t += 86400000) dates.push(trackingDay(t));
  return dates;
}

/** Worked = active time on pages and in other apps; away = idle time anywhere. Days without a timeline fall back to browser rows. */
export function summarize(rows: TrackingRow[], segments: Pick<TimelineSegment, "date" | "kind" | "start" | "end" | "activeMs" | "idleMs">[], dates: string[]): Analytics {
  const days = new Map(dates.map(date => [date, { date, workedMs: 0, insideMs: 0, outsideMs: 0, awayMs: 0, clicks: 0, scrolls: 0, movementSeconds: 0, hasTimeline: false }]));
  const domains = new Map<string, Analytics["domains"][number]>();
  for (const s of segments) {
    const day = days.get(s.date);
    if (!day) continue;
    day.hasTimeline = true;
    if (s.kind !== "away") day.workedMs += s.activeMs;
    if (s.kind === "page") day.insideMs += s.end - s.start;
    if (s.kind === "outside") day.outsideMs += s.end - s.start;
    day.awayMs += s.idleMs;
  }
  for (const row of rows) {
    const day = days.get(row.date);
    if (!day) continue;
    day.clicks += row.clicks; day.scrolls += row.scrolls; day.movementSeconds += row.movementSeconds;
    const site = domains.get(row.domain) ?? { domain: row.domain, category: categoryOf(row.domain), foregroundMs: 0, activeMs: 0, clicks: 0 };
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
