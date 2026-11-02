import { convexQuery } from "@/lib/convexServer";
import { getCurrentUser } from "@/lib/session";
import { canViewAll } from "@/lib/tracking";
import { Report } from "./Report";
import { Shell } from "./Shell";

export const dynamic = "force-dynamic";
export default async function Home() {
  const user = await getCurrentUser();
  // Only admins and leads get a person selector; a user's report is always their own.
  const people = canViewAll(user.role)
    ? (await convexQuery<{ _id: string; name: string; isActive: boolean }[]>("users:list", { actorId: user.id })).map(u => ({ id: u._id, name: u.name, active: u.isActive }))
    : [];
  return <Shell user={user}><Report people={people} /></Shell>;
}
