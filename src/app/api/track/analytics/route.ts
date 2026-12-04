import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { dateRange, summarize, validTrackingDate, type Analytics } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's chart data for a date range. Convex decides who may read whose. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  if (actor.kind === "empty") return Response.json(summarize([], [], dateRange(from, to)), { headers: { "Cache-Control": "no-store" } });
  try {
    const analytics = await convexQuery<Analytics>("tracking:analytics", {
      actorId: actor.actorId,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(analytics, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load analytics." }, { status: 503 }); }
}
