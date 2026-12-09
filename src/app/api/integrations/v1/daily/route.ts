import { convexQuery } from "@/lib/convexServer";
import { verifyPlannerWfhAuth } from "@/lib/plannerAuth";
import { validTrackingDate } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** WFH-R1: Daily rollups per TA (joined by email) for Capacity Planner. */
export async function GET(req: Request) {
  const auth = verifyPlannerWfhAuth(req.headers.get("authorization"));
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const params = new URL(req.url).searchParams;
  const date = params.get("date");
  const from = params.get("from") ?? date ?? "";
  const to = params.get("to") ?? date ?? from;
  if (!validTrackingDate(from) || !validTrackingDate(to) || from > to) {
    return Response.json({ error: "Provide valid date or from/to within the last 30 days." }, { status: 400 });
  }
  try {
    const rows = await convexQuery("plannerRead:daily", { from, to });
    return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not load WFH daily summary." },
      { status: 503 },
    );
  }
}
