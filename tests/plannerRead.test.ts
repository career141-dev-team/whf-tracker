import assert from "node:assert/strict";
import { classifyLiveState, extractOpeningIdFromPath, verifyPlannerWfhAuth } from "../src/lib/plannerAuth.ts";

const SECRET = "a".repeat(44);

// 1. Fail-closed auth checks
assert.deepEqual(verifyPlannerWfhAuth(`Bearer ${SECRET}`, ""), {
  ok: false,
  status: 503,
  error: "Capacity Planner integration token is not configured.",
});
assert.equal(verifyPlannerWfhAuth(null, SECRET).ok, false);
assert.equal(verifyPlannerWfhAuth("Bearer wrong_token_aaaaaaaaaaaaaaaaaaaaaaaaaaaa", SECRET).ok, false);
assert.deepEqual(verifyPlannerWfhAuth(`Bearer ${SECRET}`, SECRET), { ok: true });

// 2. Opening ID extraction from TA System paths
assert.equal(
  extractOpeningIdFromPath("/openings/jh73x9a1b2c3d4e5f6g7h8i9j0k1/pipeline"),
  "jh73x9a1b2c3d4e5f6g7h8i9j0k1",
);
assert.equal(extractOpeningIdFromPath("/jobs/k17abc123def456ghi789jkl012"), "k17abc123def456ghi789jkl012");
assert.equal(extractOpeningIdFromPath("/dashboard"), null);

// 3. Live state classification
const now = 1_700_000_000_000;
assert.equal(classifyLiveState(null, null, now), "offline");
assert.equal(classifyLiveState(null, now - 20 * 60_000, now), "offline");
assert.equal(classifyLiveState({ kind: "away", domain: "", end: now }, now - 60_000, now), "away");
assert.equal(
  classifyLiveState({ kind: "page", domain: "ta-system.career141.com", end: now }, now - 60_000, now),
  "active_ta",
);
assert.equal(
  classifyLiveState({ kind: "page", domain: "linkedin.com", end: now }, now - 60_000, now),
  "active_recruiting",
);

console.log("All whf-tracker Capacity Planner read tests passed.");
