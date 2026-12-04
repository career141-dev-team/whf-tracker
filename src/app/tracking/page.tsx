import { getCurrentUser, listPeople } from "@/lib/session";
import { canViewAll } from "@/lib/tracking";
import { Shell } from "../Shell";
import { TrackingView } from "./TrackingView";

export const dynamic = "force-dynamic";

export default async function TrackingPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; view?: string }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  const canAll = canViewAll(user.role);
  const people = canAll
    ? (await listPeople(user)).map(u => ({ id: u.id, name: u.name, active: u.active }))
    : [];
  const initialSection = params.section === "reports" ? "reports" : "analytics";
  const initialReportView = params.view === "links" ? "links" : "live";

  return (
    <Shell user={user}>
      <TrackingView
        people={people}
        canAll={canAll}
        selfId={user.id}
        initialSection={initialSection}
        initialReportView={initialReportView}
      />
    </Shell>
  );
}
