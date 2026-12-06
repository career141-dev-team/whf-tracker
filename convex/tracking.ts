import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireActor } from "./users";
import { canViewAll, validClient, TA_DOMAINS, validateTrackingRows, validatePageRows, validateTaskRows, validateTimeline, validateClicks, validTrackingDate, TRACKING_RETENTION_MS, summarize, summarizeIdleSessions, dayRollup, groupOf, linkedinKind, linkedinSessions, linkedinProjects, pageUrl, trackingDay, dateRange, type PageList, type Timeline, type Analytics, type JobPage, type Team, type Group, type LinkedinVisits, type IdleSummary } from "../src/lib/tracking";

// Convex returns object keys sorted, so compare with sorted keys.
const canon = (value: unknown) => JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
const serviceRoleArg = v.optional(v.union(v.literal("admin"), v.literal("user")));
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
  args: { tokenHash: v.string(), rows: v.any(), pages: v.optional(v.any()), tasks: v.optional(v.any()), timeline: v.optional(v.any()), clicks: v.optional(v.any()), enabled: v.boolean(), pageDetail: v.optional(v.boolean()), client: v.optional(v.string()), hostAccess: v.optional(v.boolean()), stoppedAt: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const device = await ctx.db.query("trackingDevices").withIndex("by_token", q => q.eq("tokenHash", args.tokenHash)).unique();
    if (!device || device.expiresAt <= Date.now()) return { ok: false as const };
    const user = await ctx.db.get(device.userId);
    if (!user?.isActive) return { ok: false as const };
    const rows = validateTrackingRows(args.rows), pages = validatePageRows(args.pages), tasks = validateTaskRows(args.tasks), segments = validateTimeline(args.timeline);
    const dirty = new Set(device.dirty ?? []);
    for (const item of [...rows, ...pages, ...tasks, ...segments]) dirty.add(item.date);
    for (const row of rows) {
      const existing = await ctx.db.query("trackingRows").withIndex("by_device_date_domain", q => q.eq("deviceId", device._id).eq("date", row.date).eq("domain", row.domain)).unique();
      // Snapshots replace cumulative totals; replaying a request never adds time twice.
      if (!existing) await ctx.db.insert("trackingRows", { ...row, deviceId: device._id, userId: device.userId });
      else if (row.lastSeen >= existing.lastSeen && row.foregroundMs >= existing.foregroundMs && row.clicks >= existing.clicks && row.scrolls >= existing.scrolls && row.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, row);
    }
    for (const page of pages) {
      const existing = await ctx.db.query("trackingPages").withIndex("by_device_date_domain_path", q => q.eq("deviceId", device._id).eq("date", page.date).eq("domain", page.domain).eq("path", page.path)).unique();
      if (!existing) await ctx.db.insert("trackingPages", { ...page, deviceId: device._id, userId: device.userId });
      else if (page.lastSeen >= existing.lastSeen && page.foregroundMs >= existing.foregroundMs && page.clicks >= existing.clicks && page.scrolls >= existing.scrolls && page.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, page);
    }
    for (const task of tasks) {
      const existing = await ctx.db.query("trackingTasks").withIndex("by_device_date_task_domain", q => q.eq("deviceId", device._id).eq("date", task.date).eq("task", task.task).eq("domain", task.domain)).unique();
      if (!existing) await ctx.db.insert("trackingTasks", { ...task, deviceId: device._id, userId: device.userId });
      else if (task.lastSeen >= existing.lastSeen && task.foregroundMs >= existing.foregroundMs && task.clicks >= existing.clicks) await ctx.db.patch(existing._id, task);
    }
    for (const segment of segments) {
      const existing = await ctx.db.query("trackingTimeline").withIndex("by_device_start", q => q.eq("deviceId", device._id).eq("start", segment.start)).first();
      if (!existing) await ctx.db.insert("trackingTimeline", { ...segment, deviceId: device._id, userId: device.userId });
      else if (segment.end >= existing.end && segment.clicks >= existing.clicks && segment.movementSeconds >= existing.movementSeconds) await ctx.db.patch(existing._id, segment);
    }
    for (const click of validateClicks(args.clicks)) {
      // A retried upload resends the same clicks; same browser, time and label is the same click.
      const same = await ctx.db.query("trackingClicks").withIndex("by_device_at", q => q.eq("deviceId", device._id).eq("at", click.at)).collect();
      if (!same.some(c => c.label === click.label && c.path === click.path)) await ctx.db.insert("trackingClicks", { ...click, deviceId: device._id, userId: device.userId });
    }
    const stoppedAt = args.enabled ? 0 : (args.stoppedAt ?? device.stoppedAt ?? 0);
    await ctx.db.patch(device._id, { ...(dirty.size ? { dirty: [...dirty].sort().slice(-31) } : {}), lastSyncAt: Date.now(), enabled: args.enabled, stoppedAt, pageDetail: args.pageDetail ?? false, hostAccess: args.hostAccess ?? true, ...(validClient(args.client) ? { client: args.client } : {}) });
    // `now` lets the extension warn about a wrong computer clock: activity more than a minute ahead is refused.
    return { ok: true as const, name: user.name, email: user.email, now: Date.now() };
  },
});

const isTrackVisible = (u: { role: string; trackAdminDetails?: boolean }) => u.role !== "admin" || u.trackAdminDetails === true;

/** Returns true when `userId` belongs to an admin account whose track-details toggle is off. */
async function isHiddenAdmin(ctx: QueryCtx, userId: string | undefined) {
  if (!userId) return false;
  const user = await ctx.db.get(userId as Id<"users">);
  return Boolean(user && !isTrackVisible(user));
}

export const report = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.id("users")), serviceRole: serviceRoleArg },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own rows, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (userId && await isHiddenAdmin(ctx, String(userId))) return { rows: [], devices: [] };
    const rows = await (userId
      ? ctx.db.query("trackingRows").withIndex("by_user_date", q => q.eq("userId", userId).eq("date", args.date))
      : ctx.db.query("trackingRows").withIndex("by_date", q => q.eq("date", args.date))).take(10001);
    if (rows.length > 10000) throw new Error("Too many rows. Select one person to narrow the report.");
    const devices = userId
      ? await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", userId)).collect()
      : await ctx.db.query("trackingDevices").collect();
    const allUsers = await ctx.db.query("users").collect();
    const users = new Map(allUsers.map(user => [String(user._id), user.name]));
    const hiddenAdmins = new Set(allUsers.filter(u => !isTrackVisible(u)).map(u => String(u._id)));
    const visibleRows = rows.filter(row => row.lastSeen >= Date.now() - TRACKING_RETENTION_MS && (userId || !hiddenAdmins.has(String(row.userId))));
    const visibleDevices = userId ? devices : devices.filter(d => !hiddenAdmins.has(String(d.userId)));
    return {
      rows: visibleRows.map(({ _id, _creationTime, deviceId, ...row }) => ({ ...row, name: users.get(String(row.userId)) ?? "Unknown user" })),
      devices: visibleDevices.map(d => ({ userId: d.userId, lastSyncAt: d.lastSyncAt, enabled: d.enabled && d.expiresAt > Date.now(), pageDetail: d.pageDetail === true, client: d.client ?? "", hostAccess: d.hostAccess !== false })),
    };
  },
});

/** One person's pages on one website for a day, merged across their browsers, longest first. */
export const pages = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.string(), domain: v.string(), offset: v.number(), limit: v.number(), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<PageList> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own pages, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (await isHiddenAdmin(ctx, String(userId))) return { total: 0, pages: [] };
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
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<JobPage[]> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own pages, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their TA System jobs.");
    if (await isHiddenAdmin(ctx, String(userId))) return [];
    const rows: PageRow[] = [];
    for (const domain of TA_DOMAINS) rows.push(...await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", args.date).eq("domain", domain)).take(5001));
    if (rows.length > 5000) throw new Error("Too many TA System pages to list for this day.");
    return mergePages(rows).map(({ domain, path, foregroundMs, activeMs, clicks }) => ({ domain, path, foregroundMs, activeMs, clicks }));
  },
});

/** One page of a person's timeline and clicks for a day, newest first, across their browsers: segments starting before `before`, and the clicks in the same window. */
export const timeline = internalQuery({
  args: { actorId: v.string(), date: v.string(), userId: v.optional(v.string()), before: v.optional(v.number()), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<Timeline> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.date)) throw new Error("Choose a date within the last 30 days.");
    // A plain user can only ever read their own timeline, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their real-time log.");
    if (await isHiddenAdmin(ctx, String(userId))) return { segments: [], clicks: [], next: null };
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

/** One person's chart data for a range of up to 31 days, across their browsers. Live, not from the daily rollups. */
export const analytics = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<Analytics> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    // A plain user can only ever read their own analytics, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their analytics.");
    if (await isHiddenAdmin(ctx, String(userId))) return { days: [], domains: [] };
    const range = (q: any) => q.eq("userId", userId).gte("date", args.from).lte("date", args.to);
    const rows = await ctx.db.query("trackingRows").withIndex("by_user_date", range).take(10001);
    const segments = await ctx.db.query("trackingTimeline").withIndex("by_user_date", range).take(20001);
    if (rows.length > 10000 || segments.length > 20000) throw new Error("Too much activity for this range. Choose a shorter range.");
    return summarize(rows.filter(row => row.lastSeen >= Date.now() - TRACKING_RETENTION_MS), segments, dateRange(args.from, args.to));
  },
});

/** Everyone's stored days for a range, from the daily rollups. */
async function rollupsIn(ctx: QueryCtx, from: string, to: string) {
  const rollups = await ctx.db.query("trackingDaily").withIndex("by_date", q => q.gte("date", from).lte("date", to)).take(5001);
  if (rollups.length > 5000) throw new Error("Too much activity for this range. Choose a shorter range.");
  return rollups.map(({ _id, _creationTime, updatedAt, userId, ...day }) => ({ ...day, userId: String(userId) }));
}
const activePeople = async (ctx: QueryCtx) => (await ctx.db.query("users").collect()).filter(u => u.isActive && isTrackVisible(u)).sort((a, b) => a.name.localeCompare(b.name));

/** Admins and leads: every active person's days for a range, for the team dashboard. Read from the rollups, which lag a browser's last upload by up to 5 minutes. */
export const team = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<Team> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!canViewAll(args.serviceRole ?? actor.role)) throw new Error("Only admins and leads can see the team dashboard.");
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const stored = new Map((await rollupsIn(ctx, args.from, args.to)).map(({ categories, topDomains, userId, ...day }) => [`${userId}|${day.date}`, day]));
    const dates = dateRange(args.from, args.to);
    const empty = (date: string) => { const { categories, topDomains, ...day } = dayRollup([], [], date); return day; };
    return { people: (await activePeople(ctx)).map(u => ({ userId: String(u._id), name: u.name, days: dates.map(date => stored.get(`${u._id}|${date}`) ?? empty(date)) })) };
  },
});

/** Admins and leads: team-wide totals for a range, from the rollups. */
export const group = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<Group> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!canViewAll(args.serviceRole ?? actor.role)) throw new Error("Only admins and leads can see the team dashboard.");
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const activeUsers = await activePeople(ctx);
    const names = new Map(activeUsers.map(u => [String(u._id), u.name]));
    let rollups = await rollupsIn(ctx, args.from, args.to);
    const today = trackingDay();
    if (args.from <= today && args.to >= today) {
      // Replace today's cron rollup with live rows + timeline so Overview is always accurate.
      const todayRows = await ctx.db.query("trackingRows").withIndex("by_date", q => q.eq("date", today)).take(10000);
      const todaySegs = await ctx.db.query("trackingTimeline").withIndex("by_user_date", q => q.gte("userId", activeUsers[0]?._id ?? ("" as Id<"users">))).take(0);
      void todaySegs;
      const rowsByUser = new Map<string, typeof todayRows>();
      for (const r of todayRows) {
        if (r.lastSeen < Date.now() - TRACKING_RETENTION_MS) continue;
        const uid = String(r.userId);
        const list = rowsByUser.get(uid) ?? [];
        list.push(r);
        rowsByUser.set(uid, list);
      }
      const liveToday: typeof rollups = [];
      for (const u of activeUsers) {
        const uid = String(u._id);
        const uRows = rowsByUser.get(uid) ?? [];
        const uSegs = await ctx.db.query("trackingTimeline").withIndex("by_user_date", q => q.eq("userId", u._id).eq("date", today)).take(5000);
        if (uRows.length || uSegs.length) liveToday.push({ ...dayRollup(uRows, uSegs, today), userId: uid });
      }
      rollups = [...rollups.filter(r => r.date !== today), ...liveToday];
    }
    const result = groupOf(rollups, names, dateRange(args.from, args.to));
    const devices = await ctx.db.query("trackingDevices").collect();
    const deviceByUser = new Map<string, { enabled: boolean; stoppedAt: number; lastSyncAt: number }>();
    for (const d of devices) {
      if (d.expiresAt <= Date.now()) continue;
      const uid = String(d.userId);
      const prev = deviceByUser.get(uid);
      const enabled = d.enabled;
      const stoppedAt = d.stoppedAt ?? 0;
      const lastSyncAt = d.lastSyncAt;
      if (!prev || lastSyncAt > prev.lastSyncAt || (enabled && !prev.enabled)) {
        deviceByUser.set(uid, {
          enabled: Boolean(prev?.enabled || enabled),
          stoppedAt: enabled ? 0 : Math.max(prev?.stoppedAt ?? 0, stoppedAt),
          lastSyncAt: Math.max(prev?.lastSyncAt ?? 0, lastSyncAt),
        });
      }
    }
    for (const p of result.people) {
      const dev = deviceByUser.get(p.userId);
      if (dev) {
        p.enabled = dev.enabled;
        p.stoppedAt = dev.stoppedAt;
        p.lastSyncAt = dev.lastSyncAt;
      }
    }
    return result;
  },
});

/** One person's LinkedIn pages for a range, merged across browsers, newest day first then longest first. Only `linkedin.com` itself: the extension drops `www.`, and other subdomains are not read. */
export const linkedin = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<LinkedinVisits> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    // A plain user can only ever read their own pages, whatever userId they send.
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : actor._id;
    if (!userId) throw new Error("Choose a person to see their LinkedIn pages.");
    if (await isHiddenAdmin(ctx, String(userId))) return { pages: [], sessions: [], projects: { totalRecruiterMs: 0, totalActiveMs: 0, unassignedMs: 0, projects: [] }, truncated: false };
    const pages: LinkedinVisits["pages"] = [];
    let read = 0;
    for (const date of dateRange(args.from, args.to).reverse()) {
      const rows = await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", date).eq("domain", "linkedin.com")).take(5001);
      if (rows.length > 5000 || (read += rows.length) > 20000) throw new Error("Too many LinkedIn pages to list. Choose a shorter range.");
      for (const { path, title, foregroundMs, clicks } of mergePages(rows).sort((a, b) => b.foregroundMs - a.foregroundMs || a.path.localeCompare(b.path)))
        pages.push({ date, kind: linkedinKind(path), path, title, url: pageUrl("www.linkedin.com", path), foregroundMs, clicks });
    }
    const segments = await ctx.db.query("trackingTimeline")
      .withIndex("by_user_date", q => q.eq("userId", userId as typeof actor._id).gte("date", args.from).lte("date", args.to))
      .take(10001);
    const clicks = await ctx.db.query("trackingClicks")
      .withIndex("by_user_date", q => q.eq("userId", userId as typeof actor._id).gte("date", args.from).lte("date", args.to))
      .take(10001);
    // Longest first within each day; the cap keeps the response small.
    return { pages: pages.slice(0, 1000), sessions: linkedinSessions(segments, clicks), projects: linkedinProjects(segments), truncated: pages.length > 1000 };
  },
});

/** Rebuilds one person's stored day from their rows and timeline. A day with no activity has no rollup. */
async function rollupDay(ctx: MutationCtx, userId: Id<"users">, date: string) {
  const range = (q: any) => q.eq("userId", userId).eq("date", date);
  // shortcut: one person-day is read up to a cap and the rest ignored, so the cron never fails; raise the caps if a real day exceeds them.
  const rows = await ctx.db.query("trackingRows").withIndex("by_user_date", range).take(5000);
  const segments = await ctx.db.query("trackingTimeline").withIndex("by_user_date", range).take(10000);
  const existing = await ctx.db.query("trackingDaily").withIndex("by_user_date", q => q.eq("userId", userId).eq("date", date)).unique();
  if (!rows.length && !segments.length) { if (existing) await ctx.db.delete(existing._id); return; }
  const day = { ...dayRollup(rows.filter(row => row.lastSeen >= Date.now() - TRACKING_RETENTION_MS), segments, date), userId, updatedAt: Date.now() };
  if (existing) { if (Object.entries(day).some(([k, value]) => k !== "updatedAt" && canon(value) !== canon((existing as any)[k]))) await ctx.db.patch(existing._id, day); } else await ctx.db.insert("trackingDaily", day);
}

export const rollupOne = internalMutation({
  args: { userId: v.id("users"), date: v.string() },
  handler: async (ctx, args) => { if (await ctx.db.get(args.userId)) await rollupDay(ctx, args.userId, args.date); },
});

/** Cron: rebuilds the days each browser has uploaded to since the last run (its `dirty` dates), one job per person and day. */
export const rollupRecent = internalMutation({
  args: {}, handler: async (ctx): Promise<void> => {
    const dirty = new Set<string>();
    for (const device of (await ctx.db.query("trackingDevices").collect()).filter(d => d.dirty?.length)) {
      for (const date of device.dirty!) dirty.add(JSON.stringify([device.userId, date]));
      await ctx.db.patch(device._id, { dirty: [] });
    }
    let i = 0;
    for (const key of dirty) { const [userId, date] = JSON.parse(key); await ctx.scheduler.runAfter(i++ * 200, internal.tracking.rollupOne, { userId, date }); }
  },
});

/** One-off: `npx convex run tracking:backfillDaily` rebuilds the last 30 days, one person per run (it schedules itself for the next). Days that already have a rollup are skipped unless `{"force": true}`. */
export const backfillDaily = internalMutation({
  args: { force: v.optional(v.boolean()), skip: v.optional(v.number()) },
  handler: async (ctx, args): Promise<number> => {
    const users = await ctx.db.query("users").collect(), skip = args.skip ?? 0;
    const user = users[skip];
    if (!user) return 0;
    const dates = dateRange(trackingDay(Date.now() - 30 * 86400000), trackingDay());
    const have = new Set((await ctx.db.query("trackingDaily").withIndex("by_user_date", q => q.eq("userId", user._id)).collect()).map(r => r.date));
    const todo = dates.filter(date => args.force || !have.has(date));
    for (const [i, date] of todo.entries()) await ctx.scheduler.runAfter(i * 200, internal.tracking.rollupOne, { userId: user._id, date });
    if (skip + 1 < users.length) await ctx.scheduler.runAfter(todo.length * 200, internal.tracking.backfillDaily, { force: args.force, skip: skip + 1 });
    return todo.length;
  },
});

export const disconnect = internalMutation({
  args: { actorId: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    const devices = await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", actor._id)).collect();
    for (const device of devices) await ctx.db.patch(device._id, { expiresAt: 0, enabled: false });
  },
});

/** Task-level breakdown for one TA or the whole team over a date range. */
export const tasks = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const targetUserId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : String(actor._id);
    if (targetUserId && await isHiddenAdmin(ctx, targetUserId)) return { tasks: [], people: [] };
    const rows = targetUserId
      ? await ctx.db.query("trackingTasks").withIndex("by_user_date", q => q.eq("userId", targetUserId as typeof actor._id).gte("date", args.from).lte("date", args.to)).take(10001)
      : await ctx.db.query("trackingTasks").withIndex("by_date", q => q.gte("date", args.from).lte("date", args.to)).take(20001);
    if (rows.length > 20000) throw new Error("Too many task records for this range. Choose a shorter range.");
    const allUsers = await ctx.db.query("users").collect();
    const users = new Map(allUsers.map(u => [String(u._id), u.name]));
    const hiddenAdmins = new Set(allUsers.filter(u => !isTrackVisible(u)).map(u => String(u._id)));
    const byTask = new Map<string, { task: string; foregroundMs: number; activeMs: number; idleMs: number; clicks: number; sessions: number; domains: Record<string, number> }>();
    const byPerson = new Map<string, { userId: string; name: string; totalMs: number; activeMs: number; tasks: Record<string, number> }>();
    for (const r of rows) {
      if (r.lastSeen < Date.now() - TRACKING_RETENTION_MS) continue;
      const uid = String(r.userId);
      if (!targetUserId && hiddenAdmins.has(uid)) continue;
      const t = byTask.get(r.task) ?? { task: r.task, foregroundMs: 0, activeMs: 0, idleMs: 0, clicks: 0, sessions: 0, domains: {} };
      t.foregroundMs += r.foregroundMs; t.activeMs += r.activeMs; t.idleMs += r.idleMs; t.clicks += r.clicks; t.sessions += r.sessions;
      t.domains[r.domain] = (t.domains[r.domain] ?? 0) + r.foregroundMs;
      byTask.set(r.task, t);
      const p = byPerson.get(uid) ?? { userId: uid, name: users.get(uid) ?? "Unknown user", totalMs: 0, activeMs: 0, tasks: {} };
      p.totalMs += r.foregroundMs; p.activeMs += r.activeMs;
      p.tasks[r.task] = (p.tasks[r.task] ?? 0) + r.foregroundMs;
      byPerson.set(uid, p);
    }
    return {
      tasks: [...byTask.values()].filter(t => t.foregroundMs >= 5000).sort((a, b) => b.foregroundMs - a.foregroundMs),
      people: [...byPerson.values()].sort((a, b) => b.totalMs - a.totalMs),
    };
  },
});

/** Idle & break analysis for one TA over a date range. */
export const idleSessions = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args): Promise<IdleSummary> => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : String(actor._id);
    if (!userId) throw new Error("Choose a person to see their idle & break analysis.");
    if (await isHiddenAdmin(ctx, userId)) return summarizeIdleSessions([]);
    const segments = await ctx.db.query("trackingTimeline").withIndex("by_user_date", q => q.eq("userId", userId as typeof actor._id).gte("date", args.from).lte("date", args.to)).take(20001);
    if (segments.length > 20000) throw new Error("Too much activity for this range. Choose a shorter range.");
    return summarizeIdleSessions(segments);
  },
});

/** All visited links/pages across domains for a date range, optionally filtered by user, domain, or search text. */
export const links = internalQuery({
  args: { actorId: v.string(), from: v.string(), to: v.string(), userId: v.optional(v.string()), domain: v.optional(v.string()), search: v.optional(v.string()), serviceRole: serviceRoleArg },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) throw new Error("Choose dates within the last 30 days.");
    const userId = canViewAll(args.serviceRole ?? actor.role) ? args.userId : String(actor._id);
    if (!userId) throw new Error("Choose a person to see their visited links.");
    if (await isHiddenAdmin(ctx, userId)) return { links: [], truncated: false };
    const dates = dateRange(args.from, args.to).reverse();
    const qDomain = args.domain?.trim().toLowerCase() || "";
    const qSearch = args.search?.trim().toLowerCase() || "";
    const items: { date: string; domain: string; path: string; title: string; url: string | null; foregroundMs: number; activeMs: number; clicks: number; lastSeen: number }[] = [];
    for (const date of dates) {
      const rows = qDomain
        ? await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", date).eq("domain", qDomain)).take(2000)
        : (await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", userId as typeof actor._id).eq("date", date)).take(3000));
      for (const p of mergePages(rows)) {
        if (qSearch && !p.domain.includes(qSearch) && !p.path.toLowerCase().includes(qSearch) && !p.title.toLowerCase().includes(qSearch)) continue;
        items.push({ date, domain: p.domain, path: p.path, title: p.title, url: pageUrl(p.domain, p.path), foregroundMs: p.foregroundMs, activeMs: p.activeMs, clicks: p.clicks, lastSeen: p.lastSeen });
      }
      if (items.length >= 1000) break;
    }
    items.sort((a, b) => b.lastSeen - a.lastSeen || b.foregroundMs - a.foregroundMs);
    return { links: items.slice(0, 500), truncated: items.length > 500 };
  },
});

/** Admins and leads: classify an idle timeline segment as Lunch or Approved Break. */
export const classifyBreak = internalMutation({
  args: { actorId: v.string(), segmentId: v.id("trackingTimeline"), classifiedAs: v.optional(v.union(v.literal("lunch"), v.literal("approved_break"))), serviceRole: serviceRoleArg },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (!canViewAll(args.serviceRole ?? actor.role)) throw new Error("Only admins and leads can classify breaks.");
    const seg = await ctx.db.get(args.segmentId);
    if (!seg || seg.kind === "page" || seg.kind === "outside") throw new Error("Idle segment not found.");
    await ctx.db.patch(args.segmentId, { classifiedAs: args.classifiedAs });
    return { ok: true as const };
  },
});

const PURGE_BATCH = 1000;
export const purgeExpired = internalMutation({
  args: {}, handler: async (ctx): Promise<void> => {
    const rows = await ctx.db.query("trackingRows").withIndex("by_lastSeen", q => q.lt("lastSeen", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    const stale = await ctx.db.query("trackingPages").withIndex("by_lastSeen", q => q.lt("lastSeen", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const page of stale) await ctx.db.delete(page._id);
    const oldTasks = await ctx.db.query("trackingTasks").withIndex("by_lastSeen", q => q.lt("lastSeen", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const t of oldTasks) await ctx.db.delete(t._id);
    const oldSegments = await ctx.db.query("trackingTimeline").withIndex("by_end", q => q.lt("end", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const segment of oldSegments) await ctx.db.delete(segment._id);
    const oldClicks = await ctx.db.query("trackingClicks").withIndex("by_at", q => q.lt("at", Date.now() - TRACKING_RETENTION_MS)).take(PURGE_BATCH);
    for (const click of oldClicks) await ctx.db.delete(click._id);
    const oldDays = await ctx.db.query("trackingDaily").withIndex("by_date", q => q.lt("date", trackingDay(Date.now() - TRACKING_RETENTION_MS))).take(PURGE_BATCH);
    for (const day of oldDays) await ctx.db.delete(day._id);
    // A full batch means more is waiting: run again now instead of letting old data pile up until the next cron.
    if ([rows, stale, oldTasks, oldSegments, oldClicks, oldDays].some(batch => batch.length === PURGE_BATCH)) await ctx.scheduler.runAfter(0, internal.tracking.purgeExpired, {});
  },
});
