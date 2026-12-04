import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { canViewAll, validTrackingDate, type Team } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** Every active person's days for a range. Convex allows admins and leads only. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  if (actor.kind === "empty" || !canViewAll(actor.role)) return Response.json({ error: "Only admins and leads can see the team dashboard." }, { status: 403 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  try {
    const team = await convexQuery<Team>("tracking:team", {
      actorId: actor.actorId,
      from,
      to,
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(team, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load the team dashboard." }, { status: 503 }); }
}
