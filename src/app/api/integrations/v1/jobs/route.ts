import { convexQuery } from "@/lib/convexServer";
import { verifyPlannerWfhAuth } from "@/lib/plannerAuth";
import { trackingDay, validTrackingDate } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/** WFH-R3: Per-opening TA System browser time for Capacity Planner. */
export async function GET(req: Request) {
  const auth = verifyPlannerWfhAuth(req.headers.get("authorization"));
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });

  const params = new URL(req.url).searchParams;
  const date = params.get("date") ?? trackingDay();
  const email = params.get("email")?.trim().toLowerCase() || undefined;
  if (!validTrackingDate(date)) {
    return Response.json({ error: "Provide a valid date within the last 30 days." }, { status: 400 });
  }
  try {
    const rows = await convexQuery("plannerRead:jobs", { date, ...(email ? { email } : {}) });
    return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not load WFH job time." },
      { status: 503 },
    );
  }
}
