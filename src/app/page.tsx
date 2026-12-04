import { getCurrentUser, listPeople } from "@/lib/session";
import { canViewAll } from "@/lib/tracking";
import { Shell } from "./Shell";
import { TaTrackOverview } from "./TaTrackOverview";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  const canAll = canViewAll(user.role);
  const people = canAll
    ? (await listPeople(user)).map(u => ({ id: u.id, name: u.name, active: u.active }))
    : [];
  return (
    <Shell user={user}>
      <TaTrackOverview people={people} canAll={canAll} selfId={user.id} selfName={user.name} />
    </Shell>
  );
}
