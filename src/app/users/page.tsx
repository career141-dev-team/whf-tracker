import { redirect } from "next/navigation";
import { convexQuery } from "@/lib/convexServer";
import { getCurrentUser } from "@/lib/session";
import { Shell } from "../Shell";
import { Users } from "./Users";

export const dynamic = "force-dynamic";
export default async function UsersPage() {
  const user = await getCurrentUser();
  if (user.role !== "admin") redirect("/");
  const users = await convexQuery<{ _id: string; email: string; name: string; role: string; isActive: boolean }[]>("users:list", { actorId: user.id });
  return <Shell user={user}><Users self={user.email} users={users.map(u => ({ email: u.email, name: u.name, role: u.role, isActive: u.isActive }))} /></Shell>;
}
