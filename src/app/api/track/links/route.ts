import { currentUser } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";
import { validDomain, validTrackingDate } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const domain = params.get("domain") ?? "";
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) {
    return Response.json({ error: "Choose dates within the last 30 days." }, { status: 400 });
  }
  if (domain && !validDomain(domain)) {
    return Response.json({ error: "Invalid domain filter." }, { status: 400 });
  }
  try {
    const data = await convexQuery("tracking:links", {
      actorId: user.id,
      from,
      to,
      ...(params.get("userId") ? { userId: params.get("userId") } : {}),
      ...(domain ? { domain } : {}),
      ...(params.get("search") ? { search: params.get("search") } : {}),
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load links." }, { status: 503 });
  }
}
