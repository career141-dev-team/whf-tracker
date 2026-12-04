import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

/** The acting user, who must exist and be active. Every function re-checks it. */
export async function requireActor(ctx: QueryCtx, actorId: string) {
  const user = await ctx.db.get(actorId as Id<"users">);
  if (!user?.isActive) throw new Error("Account unavailable.");
  return user;
}

const role = v.union(v.literal("admin"), v.literal("lead"), v.literal("user"));

export const lookupByEmail = internalQuery({
  args: { email: v.string() },
  handler: (ctx, { email }) => ctx.db.query("users").withIndex("by_email", q => q.eq("email", email.trim().toLowerCase())).unique(),
});

/** First active admin, used as a fallback actor for authenticated server-to-server reads. */
export const firstAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("users").collect();
    return all.find(u => u.isActive && u.role === "admin") ?? null;
  },
});

/** Server-only user list for authorized service-to-service callers. */
export const listForService = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("users").collect()).sort((a, b) => a.name.localeCompare(b.name)),
});

/** Reads WFH_API_TOKEN from Convex env vars when not set in Next.js env. */
export const serviceToken = internalQuery({
  args: {},
  handler: () => (process.env.WFH_API_TOKEN ?? "").trim(),
});

/** Creates the first admin, and only while there are no users at all. */
export const bootstrap = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    if (await ctx.db.query("users").first()) return;
    const clean = email.trim().toLowerCase();
    await ctx.db.insert("users", { email: clean, name: clean.split("@")[0], role: "admin", isActive: true });
  },
});

export const list = internalQuery({
  args: { actorId: v.string() },
  handler: async (ctx, { actorId }) => {
    const actor = await requireActor(ctx, actorId);
    const all = await ctx.db.query("users").collect();
    // A plain user is shown only themselves, so the list leaks no one else.
    return (actor.role === "user" ? all.filter(u => u._id === actor._id) : all).sort((a, b) => a.name.localeCompare(b.name));
  },
});

/**
 * Admin only: permanently delete a user with their browsers and activity.
 * Rows go in batches to stay within a mutation's limits; done=false means call again.
 */
export const remove = internalMutation({
  args: { actorId: v.string(), email: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (actor.role !== "admin") throw new Error("Only admins can manage users.");
    const user = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", args.email.trim().toLowerCase())).unique();
    if (!user) return { done: true };
    if (user._id === actor._id) throw new Error("You cannot remove your own account.");
    const rows = await ctx.db.query("trackingRows").withIndex("by_user_date", q => q.eq("userId", user._id)).take(4000);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === 4000) return { done: false };
    const pages = await ctx.db.query("trackingPages").withIndex("by_user_date_domain", q => q.eq("userId", user._id)).take(4000);
    for (const page of pages) await ctx.db.delete(page._id);
    if (pages.length === 4000) return { done: false };
    for (const name of ["trackingTimeline", "trackingClicks", "trackingDaily"] as const) {
      const items = await ctx.db.query(name).withIndex("by_user_date", q => q.eq("userId", user._id)).take(4000);
      for (const item of items) await ctx.db.delete(item._id);
      if (items.length === 4000) return { done: false };
    }
    for (const device of await ctx.db.query("trackingDevices").withIndex("by_user", q => q.eq("userId", user._id)).collect()) await ctx.db.delete(device._id);
    await ctx.db.delete(user._id);
    return { done: true };
  },
});

/** Admin only: add a user, or change a user's name, role, active flag, or admin track visibility. */
export const save = internalMutation({
  args: { actorId: v.string(), email: v.string(), name: v.string(), role, isActive: v.boolean(), trackAdminDetails: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, args.actorId);
    if (actor.role !== "admin") throw new Error("Only admins can manage users.");
    const email = args.email.trim().toLowerCase();
    if (!/^[^\s@]+@career141\.com$/.test(email)) throw new Error("Use a Career141 email address.");
    const name = args.name.trim();
    if (!name || name.length > 100) throw new Error("Enter a name.");
    const existing = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", email)).unique();
    if (existing?._id === actor._id && (args.role !== "admin" || !args.isActive)) throw new Error("You cannot remove your own admin access.");
    const trackAdminDetails = args.role === "admin" ? (args.trackAdminDetails ?? existing?.trackAdminDetails ?? false) : undefined;
    if (existing) await ctx.db.patch(existing._id, { name, role: args.role, isActive: args.isActive, trackAdminDetails });
    else await ctx.db.insert("users", { email, name, role: args.role, isActive: args.isActive, ...(trackAdminDetails !== undefined ? { trackAdminDetails } : {}) });
  },
});
