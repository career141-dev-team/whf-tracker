import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    email: v.string(), name: v.string(), isActive: v.boolean(),
    role: v.union(v.literal("admin"), v.literal("lead"), v.literal("user")),
  }).index("by_email", ["email"]),
  trackingDevices: defineTable({
    userId: v.id("users"), tokenHash: v.string(), expiresAt: v.number(),
    createdAt: v.number(), lastSyncAt: v.number(), enabled: v.boolean(),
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
});
