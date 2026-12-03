import { currentUser } from "@/lib/session";
import { convexMutation, convexQuery } from "@/lib/convexServer";
import { canViewAll, validTrackingDate, type IdleSummary } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) {
    return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  }
  try {
    const data = await convexQuery<IdleSummary>("tracking:idleSessions", {
      actorId: user.id,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
    });
    return Response.json({ ...data, canClassify: canViewAll(user.role) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load idle analysis." }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (!canViewAll(user.role)) return Response.json({ error: "Only admins and leads can classify breaks." }, { status: 403 });
  try {
    const body = await req.json();
    if (typeof body?.segmentId !== "string" || !body.segmentId) throw new Error("Missing segment ID.");
    const classifiedAs = body.classifiedAs === "lunch" || body.classifiedAs === "approved_break" ? body.classifiedAs : undefined;
    const result = await convexMutation("tracking:classifyBreak", { actorId: user.id, segmentId: body.segmentId, ...(classifiedAs ? { classifiedAs } : {}) });
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not classify break." }, { status: 400 });
  }
}
