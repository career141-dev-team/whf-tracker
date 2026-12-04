import { redirect } from "next/navigation";
import { getCurrentUser, listPeople } from "@/lib/session";
import { Shell } from "../Shell";
import { Users } from "./Users";

export const dynamic = "force-dynamic";
export default async function UsersPage() {
  const user = await getCurrentUser();
  if (user.role !== "admin") redirect("/");
  const users = await listPeople(user, { excludeAdmins: false });
  return <Shell user={user}><Users self={user.email} users={users.map(u => ({ email: u.email, name: u.name, role: u.role, isActive: u.active, trackAdminDetails: u.trackAdminDetails }))} /></Shell>;
}
