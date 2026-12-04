import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validTrackingDate, type Timeline } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One page of a person's real-time log for a day (`before` = cursor from the previous page). Convex decides who may read whose. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "";
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  const before = params.get("before") ? Number(params.get("before")) : undefined;
  if (before !== undefined && !Number.isSafeInteger(before)) return Response.json({ error: "Invalid page." }, { status: 400 });
  if (actor.kind === "empty") return Response.json({ segments: [], clicks: [], next: null } satisfies Timeline, { headers: { "Cache-Control": "no-store" } });
  try {
    const timeline = await convexQuery<Timeline>("tracking:timeline", {
      actorId: actor.actorId,
      date,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(before !== undefined ? { before } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(timeline, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load the log." }, { status: 503 }); }
}
