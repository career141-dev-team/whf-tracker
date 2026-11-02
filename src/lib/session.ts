import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { convexMutation, convexQuery } from "./convexServer";
import type { Role } from "./tracking";

export interface SessionUser { id: string; email: string; name: string; role: Role }
export const SESSION_COOKIE = "wfh_session";

/**
 * Local sign-in: a signed cookie holding an email, accepted only outside
 * production. Production will swap this one file for Clerk; every caller
 * only uses currentUser() / getCurrentUser().
 */
const sign = (email: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "").update(email).digest("hex");
export const makeSession = (email: string) => `${encodeURIComponent(email)}.${sign(email)}`;

function readSession(value?: string) {
  // The email holds dots; the hex signature never does, so split at the last one.
  const cut = (value ?? "").lastIndexOf(".");
  const mac = (value ?? "").slice(cut + 1);
  const email = cut > 0 ? decodeURIComponent((value as string).slice(0, cut)) : "";
  if (!process.env.SESSION_SECRET || !email || !/^[a-f0-9]{64}$/.test(mac)) return null;
  return timingSafeEqual(Buffer.from(mac), Buffer.from(sign(email))) ? email : null;
}

export const devSignInAllowed = () => process.env.NODE_ENV !== "production";

/** Seeds the very first admin from BOOTSTRAP_ADMIN_EMAIL while no users exist. */
export async function bootstrapAdmin() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  if (email) await convexMutation("users:bootstrap", { email });
}

export async function currentUser(): Promise<SessionUser | null> {
  if (!devSignInAllowed()) return null;
  const email = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!email) return null;
  const user = await convexQuery<{ _id: string; email: string; name: string; role: Role; isActive: boolean } | null>("users:lookupByEmail", { email });
  return user?.isActive ? { id: user._id, email: user.email, name: user.name, role: user.role } : null;
}

export async function getCurrentUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return user;
}
