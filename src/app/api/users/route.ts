import { currentUser } from "@/lib/session";
import { convexMutation, convexQuery } from "@/lib/convexServer";
import { resolveTrackActor } from "@/lib/trackAuth";
import { canViewAll } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const actor = await resolveTrackActor(req);
  if (actor.kind === "error") return Response.json({ error: actor.message }, { status: actor.status });
  if (actor.kind === "empty" || !canViewAll(actor.role)) {
    return Response.json({ error: "Only admins and leads can list users." }, { status: 403 });
  }
  try {
    const users = actor.serviceRole
      ? await convexQuery<{ _id: string; name: string; email: string; role: string; isActive: boolean; trackAdminDetails?: boolean }[]>("users:listForService")
      : await convexQuery<{ _id: string; name: string; email: string; role: string; isActive: boolean; trackAdminDetails?: boolean }[]>("users:list", { actorId: actor.actorId });
    return Response.json(
      users
        .filter(u => u.role !== "admin" || u.trackAdminDetails === true)
        .map(u => ({ id: u._id, name: u.name, email: u.email, active: u.isActive })),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not load users." }, { status: 503 });
  }
}
export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const { email } = await req.json().catch(() => ({})) as { email?: string };
  try {
    // Convex checks that the actor is an admin; a large history is deleted in batches.
    for (let batch = 0; batch < 50; batch++) {
      const { done } = await convexMutation<{ done: boolean }>("users:remove", { actorId: user.id, email: String(email ?? "") });
      if (done) return Response.json({ ok: true });
    }
    return Response.json({ error: "Removal is still running. Try again." }, { status: 202 });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not remove." }, { status: 400 }); }
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const input = await req.json().catch(() => ({})) as Record<string, unknown>;
  try {
    // Convex checks that the actor is an admin.
    await convexMutation("users:save", {
      actorId: user.id,
      email: String(input.email ?? ""),
      name: String(input.name ?? ""),
      role: input.role,
      isActive: input.isActive === true,
      ...(typeof input.trackAdminDetails === "boolean" ? { trackAdminDetails: input.trackAdminDetails } : {}),
    });
    return Response.json({ ok: true });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not save." }, { status: 400 }); }
}
