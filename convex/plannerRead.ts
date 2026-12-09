import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { TA_DOMAINS, validTrackingDate } from "../src/lib/tracking";
import { classifyLiveState, extractOpeningIdFromPath } from "../src/lib/plannerAuth";

/** WFH-R1: Daily rollups per active user (keyed by lowercase email) for Capacity Planner. */
export const daily = internalQuery({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    if (!validTrackingDate(args.from) || !validTrackingDate(args.to) || args.from > args.to) {
      throw new Error("Choose valid dates within the last 30 days.");
    }
    const users = (await ctx.db.query("users").collect()).filter((u) => u.isActive);
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const rows = await ctx.db
      .query("trackingDaily")
      .withIndex("by_date", (q) => q.gte("date", args.from).lte("date", args.to))
      .take(5000);

    return rows
      .map((r) => {
        const user = byId.get(String(r.userId));
        if (!user) return null;
        return {
          email: user.email.trim().toLowerCase(),
          name: user.name,
          date: r.date,
          workedMs: r.workedMs,
          insideMs: r.insideMs,
          outsideMs: r.outsideMs,
          awayMs: r.awayMs,
          taMs: r.taMs,
          recruitingMs: r.recruitingMs,
          clicks: r.clicks,
          scrolls: r.scrolls,
          movementSeconds: r.movementSeconds,
          hasTimeline: r.hasTimeline,
          updatedAt: r.updatedAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  },
});

/** WFH-R2: Live active/idle/away presence per active user for Capacity Planner Today board. */
export const live = internalQuery({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    if (!validTrackingDate(args.date)) {
      throw new Error("Choose a valid date within the last 30 days.");
    }
    const now = Date.now();
    const users = (await ctx.db.query("users").collect()).filter((u) => u.isActive);
    const dailyRows = await ctx.db
      .query("trackingDaily")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .take(500);
    const dailyByUser = new Map(dailyRows.map((r) => [String(r.userId), r]));

    const out = [];
    for (const user of users) {
      const devices = await ctx.db
        .query("trackingDevices")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .collect();
      const lastSeenAt = devices.reduce<number | null>(
        (max, d) => (d.enabled && (max === null || d.lastSyncAt > max) ? d.lastSyncAt : max),
        null,
      );
      const latest = await ctx.db
        .query("trackingTimeline")
        .withIndex("by_user_date", (q) => q.eq("userId", user._id).eq("date", args.date))
        .order("desc")
        .first();
      const day = dailyByUser.get(String(user._id));
      out.push({
        email: user.email.trim().toLowerCase(),
        name: user.name,
        currentState: classifyLiveState(latest ?? null, lastSeenAt, now),
        stateSinceMs: latest?.start ?? null,
        lastSeenAt,
        currentDomain: latest?.domain ?? null,
        currentOpeningId: latest?.path ? extractOpeningIdFromPath(latest.path) : null,
        workedTodayMs: day?.workedMs ?? 0,
        awayTodayMs: day?.awayMs ?? 0,
      });
    }
    return out;
  },
});

/** WFH-R3: Per-opening TA System browser time for a date (optionally filtered by email). */
export const jobs = internalQuery({
  args: { date: v.string(), email: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!validTrackingDate(args.date)) {
      throw new Error("Choose a valid date within the last 30 days.");
    }
    const wantedEmail = args.email?.trim().toLowerCase() || null;
    const users = (await ctx.db.query("users").collect()).filter(
      (u) => u.isActive && (!wantedEmail || u.email.trim().toLowerCase() === wantedEmail),
    );

    const results: {
      email: string;
      openingId: string;
      date: string;
      activeMs: number;
      idleMs: number;
      foregroundMs: number;
      clicks: number;
      lastSeen: number;
    }[] = [];

    for (const user of users) {
      const email = user.email.trim().toLowerCase();
      const byOpening = new Map<string, { activeMs: number; idleMs: number; foregroundMs: number; clicks: number; lastSeen: number }>();
      for (const domain of TA_DOMAINS) {
        const rows = await ctx.db
          .query("trackingPages")
          .withIndex("by_user_date_domain", (q) => q.eq("userId", user._id).eq("date", args.date).eq("domain", domain))
          .take(2000);
        for (const r of rows) {
          const openingId = extractOpeningIdFromPath(r.path);
          if (!openingId) continue;
          const prev = byOpening.get(openingId) ?? { activeMs: 0, idleMs: 0, foregroundMs: 0, clicks: 0, lastSeen: 0 };
          prev.activeMs += r.activeMs;
          prev.idleMs += r.idleMs;
          prev.foregroundMs += r.foregroundMs;
          prev.clicks += r.clicks;
          if (r.lastSeen > prev.lastSeen) prev.lastSeen = r.lastSeen;
          byOpening.set(openingId, prev);
        }
      }
      for (const [openingId, agg] of byOpening.entries()) {
        results.push({ email, openingId, date: args.date, ...agg });
      }
    }
    return results;
  },
});
