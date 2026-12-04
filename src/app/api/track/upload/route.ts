import { createHash } from "node:crypto";
import { convexMutation } from "@/lib/convexServer";
import { validClient, validateClicks, validatePageRows, validateTaskRows, validateTimeline, validateTrackingRows } from "@/lib/tracking";

export const dynamic = "force-dynamic";
// The extension calls this from its own origin with a bearer token, so CORS is open; the token is the credential.
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
export function OPTIONS() { return new Response(null, { status: 204, headers }); }

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) return reply({ error: "Sign in with your Career141 email in the extension." }, 401);
  let body: { rows: unknown; pages: unknown; tasks: unknown; timeline: unknown; clicks: unknown; enabled: boolean; pageDetail?: unknown; client?: unknown; hostAccess?: unknown; stoppedAt?: unknown };
  try {
    const text = await req.text();
    if (text.length > 256000) return reply({ error: "Tracking upload too large." }, 413);
    body = JSON.parse(text);
    if (typeof body.enabled !== "boolean") throw new Error("Invalid tracking status.");
    body.rows = validateTrackingRows(body.rows);
    body.pages = validatePageRows(body.pages);
    body.tasks = validateTaskRows(body.tasks);
    body.timeline = validateTimeline(body.timeline);
    body.clicks = validateClicks(body.clicks);
  } catch { return reply({ error: "Invalid tracking data. Reload or update the extension." }, 400); }
  try {
    const stoppedAt = typeof body.stoppedAt === "number" && Number.isSafeInteger(body.stoppedAt) && body.stoppedAt > 0 ? body.stoppedAt : undefined;
    const result = await convexMutation<{ ok: boolean }>("tracking:upload", { tokenHash: createHash("sha256").update(token).digest("hex"), rows: body.rows, pages: body.pages, tasks: body.tasks, timeline: body.timeline, clicks: body.clicks, enabled: body.enabled, pageDetail: body.pageDetail === true, hostAccess: body.hostAccess !== false, ...(validClient(body.client) ? { client: body.client } : {}), ...(stoppedAt ? { stoppedAt } : {}) });
    if (!result.ok) return reply({ error: "Browser sign-in expired or was disconnected. Pause, then start tracking to sign in again." }, 401);
    return reply(result);
  } catch { return reply({ error: "Upload unavailable. Your data stays in this browser and will retry." }, 503); }
}
