import { currentUser } from "@/lib/session";
import { convexMutation } from "@/lib/convexServer";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const input = await req.json().catch(() => ({})) as Record<string, unknown>;
  try {
    // Convex checks that the actor is an admin.
    await convexMutation("users:save", { actorId: user.id, email: String(input.email ?? ""), name: String(input.name ?? ""), role: input.role, isActive: input.isActive === true });
    return Response.json({ ok: true });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not save." }, { status: 400 }); }
}
