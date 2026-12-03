"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SessionUser } from "@/lib/session";
import { SignOut } from "./SignOut";
import { ThemeToggle } from "./ThemeToggle";

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() ?? "").join("") || "TA";

export function Shell({ user, children, narrow }: { user: SessionUser; children: React.ReactNode; narrow?: boolean }) {
  const pathname = usePathname();
  const nav = [
    { href: "/", label: "Overview" },
    { href: "/links", label: "Links" },
    { href: "/analytics", label: "Analytics" },
    { href: "/reports", label: "Reports" },
    ...(user.role === "admin" ? [{ href: "/users", label: "People & Roles" }] : []),
    { href: "/connect", label: "Connect" },
  ];

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand">
            <img src="/career141-logo.png" alt="Career141" className="brand-logo" />
            <span className="brand-text"><em>TA Track</em></span>
          </Link>
          <nav className="nav-links" aria-label="Main navigation">
            {nav.map(item => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link key={item.href} href={item.href} className="nav-link" data-active={active ? "true" : "false"}>
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="topbar-right">
            <ThemeToggle />
            <div className="user-chip">
              <span className="avatar-circle" aria-hidden="true">{initials(user.name)}</span>
              <span className="user-meta">
                <strong>{user.name}</strong>
                <span className="role-text">{user.role}</span>
              </span>
            </div>
            <SignOut />
          </div>
        </div>
      </header>
      <main className={narrow ? "narrow" : undefined}>{children}</main>
    </>
  );
}
