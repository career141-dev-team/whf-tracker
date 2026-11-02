import Link from "next/link";
import type { SessionUser } from "@/lib/session";
import { SignOut } from "./SignOut";

export function Shell({ user, children, narrow }: { user: SessionUser; children: React.ReactNode; narrow?: boolean }) {
  return <>
    <header className="top">
      <strong>Work From Home Tracker</strong>
      <Link href="/">Report</Link>
      <Link href="/connect">Connect browser</Link>
      {user.role === "admin" && <Link href="/users">Users</Link>}
      <span className="spacer" />
      <span className="soft">{user.name} · {user.role}</span>
      <SignOut />
    </header>
    <main className={narrow ? "narrow" : undefined}>{children}</main>
  </>;
}
