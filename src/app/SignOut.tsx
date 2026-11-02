"use client";

export function SignOut() {
  return <button onClick={async () => { await fetch("/api/signout", { method: "POST" }); location.href = "/signin"; }}>Sign out</button>;
}
