import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validTrackingDate } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) {
    return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  }
  if (actor.kind === "empty") return Response.json({ tasks: [], people: [] }, { headers: { "Cache-Control": "no-store" } });
  try {
    const data = await convexQuery("tracking:tasks", {
      actorId: actor.actorId,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load task breakdown." }, { status: 503 });
  }
}
