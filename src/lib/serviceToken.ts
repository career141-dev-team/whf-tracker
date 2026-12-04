import { createHash, timingSafeEqual } from "node:crypto";

export type ServiceRole = "admin" | "user";

export interface ServiceHeaders {
  token: string;
  email: string;
  role: ServiceRole;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Constant-time comparison of an incoming Bearer token against WFH_API_TOKEN. */
export function verifyServiceToken(token: string, expected: string | undefined): boolean {
  const cleanExpected = (expected ?? "").trim();
  if (!cleanExpected || !token) return false;
  return timingSafeEqual(sha256(token), sha256(cleanExpected));
}

/**
 * Extracts service-to-service headers when a request attempts server auth.
 * Returns null when no service headers are present (so normal browser session auth runs).
 */
export function parseServiceHeaders(headers: Headers): ServiceHeaders | "invalid" | null {
  const auth = headers.get("authorization");
  const emailHeader = headers.get("x-actor-email");
  const roleHeader = headers.get("x-actor-role");
  const hasBearer = Boolean(auth?.startsWith("Bearer "));
  if (!hasBearer && !emailHeader && !roleHeader) return null;

  const token = auth?.match(/^Bearer\s+([^\s]+)$/)?.[1] ?? "";
  const email = (emailHeader ?? "").trim().toLowerCase();
  const role = roleHeader === "admin" || roleHeader === "user" ? roleHeader : null;
  if (!token || !email || !email.includes("@") || !role) return "invalid";
  return { token, email, role };
}
