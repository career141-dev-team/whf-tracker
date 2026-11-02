import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validDomain, validTrackingDate, type PageList } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's pages on one website for a day. Convex decides who may read whose. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "", domain = params.get("domain") ?? "";
  const page = Number(params.get("page") ?? 0), size = Number(params.get("size") ?? 10);
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  if (!validDomain(domain) || !Number.isInteger(page) || page < 0 || page > 10000 || !Number.isInteger(size) || size < 1 || size > 50) return Response.json({ error: "Invalid request." }, { status: 400 });
  try {
    const list = await convexQuery<PageList>("tracking:pages", { actorId: user.id, date, userId: params.get("userId") ?? "", domain, offset: page * size, limit: size });
    return Response.json(list, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load pages." }, { status: 503 }); }
}
