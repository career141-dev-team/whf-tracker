import "server-only";
import { currentUser as clerkCurrentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { convexMutation, convexQuery } from "./convexServer";
import type { Role } from "./tracking";

export interface SessionUser { id: string; email: string; name: string; role: Role }

/** Seeds the very first admin from BOOTSTRAP_ADMIN_EMAIL while no users exist. */
export async function bootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  if (email) await convexMutation("users:bootstrap", { email });
}

export async function currentUser(): Promise<SessionUser | null> {
  const clerkUser = await clerkCurrentUser();
  const email = clerkUser?.primaryEmailAddress?.emailAddress ?? clerkUser?.emailAddresses[0]?.emailAddress;
  if (!email) return null;

  const clean = email.trim().toLowerCase();
  try {
    let user = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean } | null>("users:lookupByEmail", { email: clean });
    if (!user && process.env.BOOTSTRAP_ADMIN_EMAIL) {
      await bootstrapAdmin();
      user = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean } | null>("users:lookupByEmail", { email: clean });
    }
    return user?.isActive ? { id: user._id, email: user.email, name: user.name, role: user.role } : null;
  } catch (err) {
    // Allow frontend-only local development when the local Convex backend is not running.
    if (process.env.NODE_ENV === "development") {
      const bootstrap = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
      return {
        id: "dev-local",
        email: clean,
        name: clerkUser?.fullName?.trim() || clean.split("@")[0],
        role: clean === bootstrap ? "admin" : "user",
      };
    }
    throw err;
  }
}

export async function listPeople(
  user: SessionUser,
  options: { excludeAdmins?: boolean } = {},
): Promise<{ id: string; email: string; name: string; role: Role; active: boolean; trackAdminDetails: boolean }[]> {
  const excludeAdmins = options.excludeAdmins ?? true;
  try {
    const users = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean; trackAdminDetails?: boolean }[]>("users:list", { actorId: user.id });
    return users
      .filter(u => !excludeAdmins || u.role !== "admin" || u.trackAdminDetails === true)
      .map(u => ({ id: u._id, email: u.email, name: u.name, role: u.role, active: u.isActive, trackAdminDetails: Boolean(u.trackAdminDetails) }));
  } catch (err) {
    if (process.env.NODE_ENV === "development") {
      if (excludeAdmins && user.role === "admin") return [];
      return [{ id: user.id, email: user.email, name: user.name, role: user.role, active: true, trackAdminDetails: false }];
    }
    throw err;
  }
}

export async function getCurrentUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}
