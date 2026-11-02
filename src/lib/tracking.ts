// The page rules live in the extension; the server re-checks everything it receives with the same code.
import { pageOf } from "../../career141-browser-tracker/core.js";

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
  devices: { userId: string; lastSyncAt: number; enabled: boolean }[];
}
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
  return input.map(value => {
    const row = checkRow(value, now) as TrackingPageRow;
    // Re-run the extension's own rules: anything they would change (a #fragment, an
    // unlisted query string, an unmasked id, a webmail address) is refused, not trusted.
    const normal = typeof row.path === "string" && row.path.length <= 300 && row.path.startsWith("/") && !/[\s#]/.test(row.path) ? pageOf(`https://${row.domain}${row.path}`) : null;
    if (normal?.path !== row.path || normal.domain !== row.domain) throw new Error("Send page paths only.");
    if (typeof row.title !== "string") throw new Error("Invalid page title.");
    const title = row.title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
    return { ...pick(row, ["path"]), title };
  });
}
