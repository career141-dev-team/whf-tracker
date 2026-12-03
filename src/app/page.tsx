import { convexQuery } from "@/lib/convexServer";
import { getCurrentUser } from "@/lib/session";
import { canViewAll } from "@/lib/tracking";
import { Shell } from "./Shell";
import { TaTrackOverview } from "./TaTrackOverview";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  const people = canViewAll(user.role)
    ? (await convexQuery<{ _id: string; name: string; isActive: boolean }[]>("users:list", { actorId: user.id })).map(u => ({ id: u._id, name: u.name, active: u.isActive }))
    : [];
  return (
    <Shell user={user}>
      <TaTrackOverview people={people} selfId={user.id} selfName={user.name} />
    </Shell>
  );
}
