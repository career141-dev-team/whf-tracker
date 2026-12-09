import crypto from "node:crypto";

export type AuthOutcome =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

/**
 * Constant-time bearer check for Capacity Planner -> WFH Tracker reads.
 * Fails closed with 503 when CAPACITY_PLANNER_WFH_TOKEN is unset.
 */
export function verifyPlannerWfhAuth(
  header: string | null,
  expected = process.env.CAPACITY_PLANNER_WFH_TOKEN,
): AuthOutcome {
  const secret = (expected ?? "").trim();
  if (!secret || secret.length < 32) {
    return { ok: false, status: 503, error: "Capacity Planner integration token is not configured." };
  }
  if (!header || header.length > 520) {
    return { ok: false, status: 401, error: "Missing or invalid authorization header." };
  }
  const match = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(header.trim());
  if (!match) {
    return { ok: false, status: 401, error: "Invalid bearer token format." };
  }
  const left = crypto.createHash("sha256").update(match[1]).digest();
  const right = crypto.createHash("sha256").update(secret).digest();
  if (!crypto.timingSafeEqual(left, right)) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }
  return { ok: true };
}

/** Extract a TA System openingId from a tracked page path, e.g. /openings/<id>/... or /jobs/<id>/... */
export function extractOpeningIdFromPath(path: string): string | null {
  const match = /\/(?:openings|jobs)\/([a-z0-9]{20,40})(?:\/|$|\?)/i.exec(path);
  return match ? match[1] : null;
}

export function classifyLiveState(
  latest: { kind: string; domain: string; end: number } | null,
  lastSeenAt: number | null,
  now = Date.now(),
): string {
  const ONLINE_WINDOW_MS = 15 * 60_000;
  if (!lastSeenAt || now - lastSeenAt > ONLINE_WINDOW_MS) return "offline";
  if (!latest) return "active_other";
  if (latest.kind === "away") return "away";
  if (latest.kind === "lunch") return "lunch";
  if (latest.kind === "break") return "break";
  if (latest.kind === "outside") return "outside";
  const d = (latest.domain || "").toLowerCase();
  if (d.includes("career141.com")) return "active_ta";
  if (d.includes("linkedin.com") || d.includes("topjobs.lk")) return "active_recruiting";
  return "active_other";
}
