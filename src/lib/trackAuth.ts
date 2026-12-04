import "server-only";
import { convexQuery } from "./convexServer";
import { currentUser } from "./session";
import { parseServiceHeaders, verifyServiceToken, type ServiceRole } from "./serviceToken";
import type { Role } from "./tracking";

export type TrackActorResult =
  | { kind: "ok"; actorId: string; role: Role; serviceRole?: ServiceRole }
  | { kind: "empty" }
  | { kind: "error"; status: number; message: string };

/**
 * Resolves the acting user from either a trusted ta-system service request
 * (WFH_API_TOKEN + x-actor-email + x-actor-role) or a browser Clerk session.
 */
export async function resolveTrackActor(req: Request): Promise<TrackActorResult> {
  const parsed = parseServiceHeaders(req.headers);
  if (parsed === "invalid") {
    return { kind: "error", status: 401, message: "Invalid service authentication headers." };
  }
  if (parsed) {
    if (!(process.env.WFH_API_TOKEN ?? "").trim()) {
      return { kind: "error", status: 503, message: "WFH_API_TOKEN is not configured." };
    }
    if (!verifyServiceToken(parsed.token, process.env.WFH_API_TOKEN)) {
      return { kind: "error", status: 401, message: "Unauthorized service request." };
    }
    const found = await convexQuery<{ _id: string; isActive: boolean } | null>("users:lookupByEmail", { email: parsed.email });
    if (parsed.role === "admin") {
      if (found?.isActive) {
        return { kind: "ok", actorId: found._id, role: "admin", serviceRole: "admin" };
      }
      const admin = await convexQuery<{ _id: string } | null>("users:firstAdmin");
      if (!admin) return { kind: "error", status: 503, message: "No active admin user configured in WFH Tracker." };
      return { kind: "ok", actorId: admin._id, role: "admin", serviceRole: "admin" };
    }
    if (!found?.isActive) return { kind: "empty" };
    return { kind: "ok", actorId: found._id, role: "user", serviceRole: "user" };
  }

  const user = await currentUser();
  if (!user) return { kind: "error", status: 401, message: "Sign in to continue." };
  return { kind: "ok", actorId: user.id, role: user.role };
}
