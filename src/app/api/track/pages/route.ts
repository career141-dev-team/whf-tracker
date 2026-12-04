import { convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { validDomain, validTrackingDate, type PageList } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** One person's pages on one website for a day. Convex decides who may read whose. */
export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? "", domain = params.get("domain") ?? "";
  const page = Number(params.get("page") ?? 0), size = Number(params.get("size") ?? 10);
  if (!validTrackingDate(date)) return Response.json({ error: "Choose a date within the last 30 days." }, { status: 400 });
  if (!validDomain(domain) || !Number.isInteger(page) || page < 0 || page > 10000 || !Number.isInteger(size) || size < 1 || size > 50) return Response.json({ error: "Invalid request." }, { status: 400 });
  if (actor.kind === "empty") return Response.json({ pages: [], total: 0 } satisfies PageList, { headers: { "Cache-Control": "no-store" } });
  try {
    const list = await convexQuery<PageList>("tracking:pages", {
      actorId: actor.actorId,
      date,
      userId: params.get("userId") ?? "",
      domain,
      offset: page * size,
      limit: size,
      ...(actor.serviceRole ? { serviceRole: actor.serviceRole } : {}),
    });
    return Response.json(list, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not load pages." }, { status: 503 }); }
}
