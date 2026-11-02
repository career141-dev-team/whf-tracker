import { bootstrapAdmin, devSignInAllowed, makeSession, SESSION_COOKIE } from "@/lib/session";
import { convexQuery } from "@/lib/convexServer";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!devSignInAllowed()) return Response.json({ error: "Not available." }, { status: 404 });
  const { email } = await req.json().catch(() => ({})) as { email?: string };
  const clean = String(email ?? "").trim().toLowerCase();
  try {
    await bootstrapAdmin();
    const user = await convexQuery<{ isActive: boolean } | null>("users:lookupByEmail", { email: clean });
    if (!user?.isActive) return Response.json({ error: "No active account for that email." }, { status: 401 });
    const res = Response.json({ ok: true });
    res.headers.append("Set-Cookie", `${SESSION_COOKIE}=${makeSession(clean)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
    return res;
  } catch { return Response.json({ error: "The backend is not responding." }, { status: 503 }); }
}
