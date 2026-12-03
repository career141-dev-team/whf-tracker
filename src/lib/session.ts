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
  let user = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean } | null>("users:lookupByEmail", { email: clean });
  if (!user && process.env.BOOTSTRAP_ADMIN_EMAIL) {
    await bootstrapAdmin();
    user = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean } | null>("users:lookupByEmail", { email: clean });
  }
  return user?.isActive ? { id: user._id, email: user.email, name: user.name, role: user.role } : null;
}

export async function getCurrentUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}
