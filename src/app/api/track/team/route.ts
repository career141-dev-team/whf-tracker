import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validTrackingDate, type Team } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** Every active person's days for a range. Convex allows admins and leads only. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  try {
    const team = await convexQuery<Team>("tracking:team", { actorId: user.id, from, to });
    return Response.json(team, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load the team dashboard." }, { status: 503 }); }
}
