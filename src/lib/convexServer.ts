import "server-only";

/**
 * Calls the Convex backend from this app's server. The admin key lets the
 * server act for a named user (`actorId`); who may do what is decided inside
 * each Convex function, never here. Never import this from a client component.
 */
async function call<T>(kind: "query" | "mutation", path: string, args: Record<string, unknown>): Promise<T> {
  const url = (process.env.CONVEX_SELF_HOSTED_URL ?? "").trim().replace(/\/+$/, "");
  const key = (process.env.CONVEX_SELF_HOSTED_ADMIN_KEY ?? "").trim();
  if (!url || !key) throw new Error("Convex is not configured (CONVEX_SELF_HOSTED_URL, CONVEX_SELF_HOSTED_ADMIN_KEY).");
  const res = await fetch(`${url}/api/${kind}`, {
    method: "POST", cache: "no-store",
    headers: { "content-type": "application/json", authorization: `Convex ${key}` },
    body: JSON.stringify({ path, args, format: "json" }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => null) as { status?: string; value?: T; errorMessage?: string } | null;
  // The message only: the request carries the admin key and must not be echoed.
  if (!res.ok || body?.status !== "success") throw new Error(body?.errorMessage?.slice(0, 300) ?? `Backend returned HTTP ${res.status}.`);
  return body.value as T;
}

export const convexQuery = <T>(path: string, args: Record<string, unknown> = {}) => call<T>("query", path, args);
export const convexMutation = <T>(path: string, args: Record<string, unknown> = {}) => call<T>("mutation", path, args);
