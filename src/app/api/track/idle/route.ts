import { convexMutation, convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { canViewAll, summarizeIdleSessions, validTrackingDate, type IdleSummary } from "@/lib/tracking";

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
  if (actor.kind === "empty") {
    return Response.json({ ...summarizeIdleSessions([]), canClassify: false }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const data = await convexQuery<IdleSummary>("tracking:idleSessions", {
      actorId: actor.actorId,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json({ ...data, canClassify: canViewAll(actor.role) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load idle analysis." }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  if (actor.kind === "empty" || !canViewAll(actor.role)) return Response.json({ error: "Only admins and leads can classify breaks." }, { status: 403 });
  try {
    const body = await req.json();
    if (typeof body?.segmentId !== "string" || !body.segmentId) throw new Error("Missing segment ID.");
    const classifiedAs = body.classifiedAs === "lunch" || body.classifiedAs === "approved_break" ? body.classifiedAs : undefined;
    const result = await convexMutation("tracking:classifyBreak", {
      actorId: actor.actorId,
      segmentId: body.segmentId,
      ...(classifiedAs ? { classifiedAs } : {}),
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not classify break." }, { status: 400 });
  }
}
