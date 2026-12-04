import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validTrackingDate, type JobPage } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's TA System pages for a day. Convex decides who may read whose. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "";
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  if (actor.kind === "empty") return Response.json([] satisfies JobPage[], { headers: { "Cache-Control": "no-store" } });
  try {
    const pages = await convexQuery<JobPage[]>("tracking:jobs", {
      actorId: actor.actorId,
      date,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(pages, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load TA System jobs." }, { status: 503 }); }
}
