import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validTrackingDate, type Timeline } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One page of a person's real-time log for a day (`before` = cursor from the previous page). Convex decides who may read whose. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "";
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  const before = params.get("before") ? Number(params.get("before")) : undefined;
  if (before !== undefined && !Number.isSafeInteger(before)) return Response.json({ error: "Invalid page." }, { status: 400 });
  try {
    const timeline = await convexQuery<Timeline>("tracking:timeline", { actorId: user.id, date, ...(params.get("userId") ? { userId: params.get("userId") } : {}), ...(before !== undefined ? { before } : {}) });
    return Response.json(timeline, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load the log." }, { status: 503 }); }
}
