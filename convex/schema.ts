import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    email: v.string(), name: v.string(), isActive: v.boolean(),
    role: v.union(v.literal("admin"), v.literal("lead"), v.literal("user")),
    trackAdminDetails: v.optional(v.boolean()),
  }).index("by_email", ["email"]),
  trackingDevices: defineTable({
    userId: v.id("users"), tokenHash: v.string(), expiresAt: v.number(),
    createdAt: v.number(), lastSyncAt: v.number(), enabled: v.boolean(),
    // Whether the browser shares pages (page notice accepted). Missing on extensions before 1.2.0.
    pageDetail: v.optional(v.boolean()),
    // Days (YYYY-MM-DD) with new uploads since the last rollup; the cron rebuilds them and clears this.
    dirty: v.optional(v.array(v.string())),
    // Browser and system ("Safari · macOS"), and whether the browser lets the extension see websites. Missing before 1.4.0.
    client: v.optional(v.string()), hostAccess: v.optional(v.boolean()),
    // Timestamp when the TA clicked Stop (End Day) in the extension; 0/absent when active or paused.
    stoppedAt: v.optional(v.number()),
  }).index("by_token", ["tokenHash"]).index("by_user", ["userId"]),
  trackingRows: defineTable({
    deviceId: v.id("trackingDevices"), userId: v.id("users"), date: v.string(), domain: v.string(),
    foregroundMs: v.number(), activeMs: v.number(), idleMs: v.number(),
    clicks: v.number(), scrolls: v.number(), movementSeconds: v.number(), lastSeen: v.number(),
  }).index("by_device_date_domain", ["deviceId", "date", "domain"])
    .index("by_date", ["date"]).index("by_user_date", ["userId", "date"])
    .index("by_lastSeen", ["lastSeen"]),
  // One row per page (path) visited on a website, per browser and day.
  trackingPages: defineTable({
    deviceId: v.id("trackingDevices"), userId: v.id("users"), date: v.string(), domain: v.string(),
    path: v.string(), title: v.string(),
    foregroundMs: v.number(), activeMs: v.number(), idleMs: v.number(),
    clicks: v.number(), scrolls: v.number(), movementSeconds: v.number(), lastSeen: v.number(),
  }).index("by_device_date_domain_path", ["deviceId", "date", "domain", "path"])
    .index("by_user_date_domain", ["userId", "date", "domain"])
    .index("by_lastSeen", ["lastSeen"]),
  // The real-time view: one row per stretch on a page, outside the browser, away, or on break.
  trackingTimeline: defineTable({
    deviceId: v.id("trackingDevices"), userId: v.id("users"), date: v.string(), start: v.number(), end: v.number(),
    kind: v.union(v.literal("page"), v.literal("outside"), v.literal("away"), v.literal("lunch"), v.literal("break")), domain: v.string(), path: v.string(), title: v.string(),
    task: v.optional(v.string()),
    classifiedAs: v.optional(v.union(v.literal("lunch"), v.literal("approved_break"))),
    activeMs: v.number(), idleMs: v.number(), movementSeconds: v.number(), clicks: v.number(),
  }).index("by_device_start", ["deviceId", "start"]).index("by_user_date", ["userId", "date", "start"]).index("by_end", ["end"]),
  // One row per standardized TA task, per browser, domain and day.
  trackingTasks: defineTable({
    deviceId: v.id("trackingDevices"), userId: v.id("users"), date: v.string(),
    task: v.string(), domain: v.string(),
    foregroundMs: v.number(), activeMs: v.number(), idleMs: v.number(),
    clicks: v.number(), sessions: v.number(), lastSeen: v.number(),
  }).index("by_device_date_task_domain", ["deviceId", "date", "task", "domain"])
    .index("by_user_date", ["userId", "date"])
    .index("by_date", ["date"])
    .index("by_lastSeen", ["lastSeen"]),
  // One row per click, with the clicked link or button label.
  trackingClicks: defineTable({
    deviceId: v.id("trackingDevices"), userId: v.id("users"), date: v.string(), at: v.number(),
    domain: v.string(), path: v.string(), label: v.string(), link: v.string(),
  }).index("by_device_at", ["deviceId", "at"]).index("by_user_date", ["userId", "date", "at"]).index("by_at", ["at"]),
  // One row per person and day, rebuilt by a cron: the team views read these instead of every row and segment.
  trackingDaily: defineTable({
    userId: v.id("users"), date: v.string(),
    workedMs: v.number(), insideMs: v.number(), outsideMs: v.number(), awayMs: v.number(),
    clicks: v.number(), scrolls: v.number(), movementSeconds: v.number(), hasTimeline: v.boolean(),
    taMs: v.number(), recruitingMs: v.number(),
    categories: v.array(v.object({ category: v.string(), foregroundMs: v.number() })),
    topDomains: v.array(v.object({ domain: v.string(), category: v.string(), foregroundMs: v.number() })),
    updatedAt: v.number(),
  }).index("by_user_date", ["userId", "date"]).index("by_date", ["date"]),
});
