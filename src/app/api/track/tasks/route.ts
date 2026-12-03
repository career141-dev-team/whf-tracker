import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validTrackingDate } from "@/lib/tracking";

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
    const data = await convexQuery("tracking:tasks", {
      actorId: user.id,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load task breakdown." }, { status: 503 });
  }
}
