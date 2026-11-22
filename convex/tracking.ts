import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireActor } from "./users";
import { canViewAll, validClient, TA_DOMAINS, validateTrackingRows, validatePageRows, validateTimeline, validateClicks, validTrackingDate, TRACKING_RETENTION_MS, summarize, dateRange, type PageList, type Timeline, type Analytics, type JobPage, type Team } from "../src/lib/tracking";

export const pair = internalMutation({
  args: { actorId: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    const existing = await ctx.db.query("trackingDevices").withIndex("by_token", q => q.eq("tokenHash", args.tokenHash)).unique();
    if (existing) {
      if (existing.userId !== actor._id || existing.expiresAt <= Date.now()) throw new Error("Start a new browser sign-in.");
      return;
    }
    const devices = await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", actor._id)).collect();
    // A browser that has not synced for 30 days (reinstalled, or a profile deleted) no longer holds a place.
    if (devices.filter(d => d.expiresAt > Date.now() && Math.max(d.lastSyncAt, d.createdAt) > Date.now() - TRACKING_RETENTION_MS).length >= 10) throw new Error("Disconnect an existing browser before pairing another.");
    await ctx.db.insert("trackingDevices", { userId: actor._id, tokenHash: args.tokenHash, createdAt: Date.now(), expiresAt: Date.now() + 90 * 86400000, lastSyncAt: 0, enabled: false });
  },
});

export const upload = internalMutation({
  args: { tokenHash: v.string(), rows: v.any(), pages: v.optional(v.any()), timeline: v.optional(v.any()), clicks: v.optional(v.any()), enabled: v.boolean(), pageDetail: v.optional(v.boolean()), client: v.optional(v.string()), hostAccess: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const device = await ctx.db.query("trackingDevices").withIndex("by_token", q => q.eq("tokenHash", args.tokenHash)).unique();
    if (!device || device.expiresAt <= Date.now()) return { ok: false as const };
    const user = await ctx.db.get(device.userId);
    if (!user?.isActive) return { ok: false as const };
    const rows = validateTrackingRows(args.rows);
    for (const row of rows) {
      const existing = await ctx.db.query("trackingRows").withIndex("by_device_date_domain", q => q.eq("deviceId", device._id).eq("date", row.date).eq("domain", row.domain)).unique();
      // Snapshots replace cumulative totals; replaying a request never adds time twice.
      if (!existing) await ctx.db.insert("trackingRows", { ...row, deviceId: device._id, userId: device.userId });
      else if (row.lastSeen >= existing.lastSeen && row.foregroundMs >= existing.foregroundMs && row.clicks >= existing.clicks && row.scrolls >= existing.scrolls && row.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, row);
    }
    for (const page of validatePageRows(args.pages)) {
      const existing = await ctx.db.query("trackingPages").withIndex("by_device_date_domain_path", q => q.eq("deviceId", device._id).eq("date", page.date).eq("domain", page.domain).eq("path", page.path)).unique();
      if (!existing) await ctx.db.insert("trackingPages", { ...page, deviceId: device._id, userId: device.userId });
      else if (page.lastSeen >= existing.lastSeen && page.foregroundMs >= existing.foregroundMs && page.clicks >= existing.clicks && page.scrolls >= existing.scrolls && page.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, page);
    }
    for (const segment of validateTimeline(args.timeline)) {
      const existing = await ctx.db.query("trackingTimeline").withIndex("by_device_start", q => q.eq("deviceId", device._id).eq("start", segment.start)).first();
      if (!existing) await ctx.db.insert("trackingTimeline", { ...segment, deviceId: device._id, userId: device.userId });
      else if (segment.end >= existing.end && segment.clicks >= existing.clicks && segment.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, segment);
    }
    for (const click of validateClicks(args.clicks)) {
      // A retried upload resends the same clicks; same browser, time and label is the same click.
      const same = await ctx.db.query("trackingClicks").withIndex("by_device_at", q => q.eq("deviceId", device._id).eq("at", click.at)).collect();
      if (!same.some(c => c.label === click.label && c.path === click.path)) await ctx.db.insert("trackingClicks", { ...click, deviceId: device._id, userId: device.userId });
    }
    await ctx.db.patch(device._id, { lastSyncAt: Date.now(), enabled: args.enabled, pageDetail: args.pageDetail ?? false, hostAccess: args.hostAccess ?? true, ...(validClient(args.client) ? { client: args.client } : {}) });
    // `now` lets the extension warn about a wrong computer clock: activity more than a minute ahead is refused.
    return { ok: true as const, name: user.name, email: user.email, now: Date.now() };
  },
});

export const report = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own rows, whatever userId they send.
    const userId = canViewAll(actor.role) ? args.userId : actor._id;
    const rows = await (userId
      ? ctx.db.query("trackingRows").withIndex("by_user_date", q => q.eq("userId", userId).eq("date", args.date))
      : ctx.db.query("trackingRows").withIndex("by_date", q => q.eq("date", args.date))).take(10001);
    if (rows.length > 10000) throw new Error("Too many rows. Select one person to narrow the report.");
    const devices = userId
      ? await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", userId)).collect()
      : await ctx.db.query("trackingDevices").collect();
    const users = new Map((await ctx.db.query("users").collect()).map(user => [String(user._id), user.name]));
    return {
      rows: rows.filter(row => row.lastSeen >= Date.now() - TRACKING_RETENTION_MS).map(({ _id, _creationTime, deviceId, ...row }) => ({ ...row, name: users.get(String(row.userId)) ?? "Unknown user" })),
      devices: devices.map(d => ({ userId: d.userId, lastSyncAt: d.lastSyncAt, enabled: d.enabled && d.expiresAt > Date.now(), pageDetail: d.pageDetail === true, client: d.client ?? "", hostAccess: d.hostAccess !== false })),
    };
  },
});

/** One person's pages on one website for a day, merged across their browsers, longest first. */
export const pages = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.string(), domain: v.string(), offset: v.number(), limit: v.number() },
  handler: async (ctx, args): Promise<PageList> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own pages, whatever userId they send.
    const userId = canViewAll(actor.role) ? args.userId : actor._id;
    const rows = await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", args.date).eq("domain", args.domain)).take(5001);
    if (rows.length > 5000) throw new Error("Too many pages to list for this website.");
    const all = mergePages(rows).sort((a, b) => b.foregroundMs - a.foregroundMs || a.path.localeCompare(b.path));
    const offset = Math.max(0, Math.floor(args.offset)), limit = Math.min(50, Math.max(1, Math.floor(args.limit)));
    return { total: all.length, pages: all.slice(offset, offset + limit).map(({ lastSeen, domain, ...page }) => page) };
  },
});

type PageRow = Doc<"trackingPages">;
/** Page rows from several browsers, added up per domain and path. The title is the most recently seen one. */
function mergePages(rows: PageRow[]) {
  const merged = new Map<string, PageList["pages"][number] & { domain: string; lastSeen: number }>();
  for (const row of rows) {
    if (row.lastSeen < Date.now() - TRACKING_RETENTION_MS) continue;
    const key = JSON.stringify([row.domain, row.path]);
    const page = merged.get(key);
    if (!page) { merged.set(key, { domain: row.domain, path: row.path, title: row.title, foregroundMs: row.foregroundMs, activeMs: row.activeMs, idleMs: row.idleMs, clicks: row.clicks, scrolls: row.scrolls, movementSeconds: row.movementSeconds, lastSeen: row.lastSeen }); continue; }
    for (const field of ["foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds"] as const) page[field] += row[field];
    if (row.lastSeen > page.lastSeen) { page.lastSeen = row.lastSeen; page.title = row.title || page.title; }
  }
  return [...merged.values()];
}

/** One person's TA System pages for a day, across their browsers. The page groups them by opening. */
export const jobs = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<JobPage[]> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own pages, whatever userId they send.
    const userId = canViewAll(actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their TA System jobs.");
    const rows: PageRow[] = [];
    for (const domain of TA_DOMAINS) rows.push(...await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", args.date).eq("domain", domain)).take(5001));
    if (rows.length > 5000) throw new Error("Too many TA System pages to list for this day.");
    return mergePages(rows).map(({ domain, path, foregroundMs, activeMs, clicks }) => ({ domain, path, foregroundMs, activeMs, clicks }));
  },
});

/** One page of a person's timeline and clicks for a day, newest first, across their browsers: segments starting before `before`, and the clicks in the same window. */
export const timeline = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.string()), before: v.optional(v.number()) },
  handler: async (ctx, args): Promise<Timeline> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own timeline, whatever userId they send.
    const userId = canViewAll(actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their real-time log.");
    const before = args.before ?? Number.MAX_SAFE_INTEGER, limit = 50;
    const page = await ctx.db.query("trackingTimeline").withIndex("by_user_date", q => q.eq("userId", userId as typeof actor._id).eq("date", args.date).lt("start", before)).order("desc").take(limit + 1);
    let segments = page;
    if (page.length > limit) {
      // Drop segments sharing the extra one's start so the next page (start < cursor) does not skip ties from another browser.
      const kept = page.filter(s => s.start > page[limit].start);
      segments = kept.length ? kept : page.slice(0, limit);
    }
    const next = page.length > limit ? segments[segments.length - 1].start : null;
    const clicks = await ctx.db.query("trackingClicks").withIndex("by_user_date", q => q.eq("userId", userId as typeof actor._id).eq("date", args.date).gte("at", next ?? 0).lt("at", before)).order("desc").take(20001);
    if (clicks.length > 20000) throw new Error("Too much activity to show for this day.");
    // Names each browser so a log from two can be told apart: two Chrome profiles become "Chrome · Windows" and "Chrome · Windows (2)".
    // Browsers from before 1.4.0 send no name and show as "Browser".
    const devices = (await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", userId as typeof actor._id)).collect()).sort((a, b) => a.createdAt - b.createdAt);
    const seen = new Map<string, number>();
    const client = new Map(devices.map(d => {
      const name = d.client || "Browser", count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      return [String(d._id), count > 1 ? `${name} (${count})` : name];
    }));
    return {
      segments: segments.map(({ _id, _creationTime, deviceId, userId, ...s }) => ({ ...s, client: client.get(String(deviceId)) ?? "" })),
      clicks: clicks.map(({ _id, _creationTime, deviceId, userId, ...c }) => ({ ...c, client: client.get(String(deviceId)) ?? "" })),
      next,
    };
  },
});

/** One person's chart data for a range of up to 31 days, across their browsers. */
export const analytics = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Analytics> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    // A plain user can only ever read their own analytics, whatever userId they send.
    const userId = canViewAll(actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their analytics.");
    return summarizeUser(ctx, userId, args.from, args.to);
  },
});

/** Admins and leads: every active person's days for a range, for the team dashboard. */
export const team = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string() },
  handler: async (ctx, args): Promise<Team> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!canViewAll(actor.role)) throw new Error("Only admins and leads can see the team dashboard.");
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const people = (await ctx.db.query("users").collect()).filter(u => u.isActive).sort((a, b) => a.name.localeCompare(b.name));
    // shortcut: one query read limit covers the whole team; split per person or paginate if large teams hit "Too much activity".
    return { people: await Promise.all(people.map(async u => ({ userId: String(u._id), name: u.name, days: (await summarizeUser(ctx, u._id, args.from, args.to)).days }))) };
  },
});

/** One person's rows and timeline for a range, summarized per day. */
async function summarizeUser(ctx: QueryCtx, userId: string, from: string, to: string) {
  const range = (q: any) => q.eq("userId", userId).gte("date", from).lte("date", to);
  const rows = await ctx.db.query("trackingRows").withIndex("by_user_date", range).take(20001);
  const segments = await ctx.db.query("trackingTimeline").withIndex("by_user_date", range).take(50001);
  if (rows.length > 20000 || segments.length > 50000) throw new Error("Too much activity for this range. Choose a shorter range.");
  return summarize(rows.filter(row => row.lastSeen >= Date.now() - TRACKING_RETENTION_MS), segments, dateRange(from, to));
}

export const disconnect = internalMutation({
  args: { actorId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    const devices = await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", actor._id)).collect();
    for (const device of devices) await ctx.db.patch(device._id, { expiresAt: 0, enabled: false });
  },
});

const PURGE_BATCH = 1000;
export const purgeExpired = internalMutation({
  args: {}, handler: async (ctx): Promise<void> => {
    const rows = await ctx.db.query("trackingRows").withIndex("by_lastSeen", q => q.lt("lastSeen", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    const stale = await ctx.db.query("trackingPages").withIndex("by_lastSeen", q => q.lt("lastSeen", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const page of stale) await ctx.db.delete(page._id);
    const oldSegments = await ctx.db.query("trackingTimeline").withIndex("by_end", q => q.lt("end", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const segment of oldSegments) await ctx.db.delete(segment._id);
    const oldClicks = await ctx.db.query("trackingClicks").withIndex("by_at", q => q.lt("at", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const click of oldClicks) await ctx.db.delete(click._id);
    // A full batch means more is waiting: run again now instead of letting old data pile up until the next cron.
    if ([rows, stale, oldSegments, oldClicks].some(batch => batch.length === PURGE_BATCH)) await ctx.scheduler.runAfter(0, internal.tracking.purgeExpired, {});
  },
});
