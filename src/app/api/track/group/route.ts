import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validTrackingDate, type Group } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** Team-wide totals for a range. Convex allows admins and leads only. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "", to = params.get("to") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  try {
    const group = await convexQuery<Group>("tracking:group", { actorId: user.id, from, to });
    return Response.json(group, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load the group totals." }, { status: 503 }); }
}
