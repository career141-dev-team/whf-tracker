import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validTrackingDate, type LinkedinVisits } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's LinkedIn pages for a date range. Convex decides who may read whose. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  if (actor.kind === "empty") return Response.json({ pages: [], truncated: false } satisfies LinkedinVisits, { headers: { "Cache-Control": "no-store" } });
  try {
    const visits = await convexQuery<LinkedinVisits>("tracking:linkedin", {
      actorId: actor.actorId,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(visits, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load LinkedIn pages." }, { status: 503 }); }
}
