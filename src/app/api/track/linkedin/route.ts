import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validTrackingDate, type LinkedinVisits } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's LinkedIn pages for a date range. Convex decides who may read whose. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  try {
    const visits = await convexQuery<LinkedinVisits>("tracking:linkedin", { actorId: user.id, from, to, ...(params.get("userId") ? { userId: params.get("userId") } : {}) });
    return Response.json(visits, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load LinkedIn pages." }, { status: 503 }); }
}
