import { currentUser } from "@/lib/session";
import { convexMutation, convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validTrackingDate, type TrackingReport } from "@/lib/tracking";

export const dynamic = "force-dynamic";
const TOKEN_HASH = /^[a-f0-9]{64}$/;

/** The page and the extension's in-page request are same-origin; anything else is refused. */
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try { return !!origin && !!host && new URL(origin).host === host; } catch { return false; }
}
const failure = (error: unknown) => Response.json({ error: error instanceof Error ? error.message : "Tracking is unavailable." }, { status: 503 });

export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "";
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  if (actor.kind === "empty") return Response.json({ rows: [], devices: [] } satisfies TrackingReport, { headers: { "Cache-Control": "no-store" } });
  try {
    // Convex enforces the rule: a plain user's userId is ignored there.
    const report = await convexQuery<TrackingReport>("tracking:report", {
      actorId: actor.actorId,
      date,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(report, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  try {
    if (new URL(req.url).searchParams.get("action") === "disconnect") {
      await convexMutation("tracking:disconnect", { actorId: user.id });
      return Response.json({ ok: true });
    }
    // The extension names the email it wants to track as; it must be the signed-in account.
    const { email, tokenHash } = await req.json().catch(() => ({})) as { email?: string; tokenHash?: string };
    if (!TOKEN_HASH.test(String(tokenHash))) return Response.json({ error: "Start sign-in from the browser tracker extension." }, { status: 400 });
    if (String(email ?? "").trim().toLowerCase() !== user.email) return Response.json({ error: `Sign in with ${String(email)} to connect this browser. The current account is different.` }, { status: 403 });
    await convexMutation("tracking:pair", { actorId: user.id, tokenHash });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}
