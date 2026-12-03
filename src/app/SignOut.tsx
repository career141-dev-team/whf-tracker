"use client";
import { useClerk } from "@clerk/nextjs";

export function SignOut() {
  const { signOut } = useClerk();
  return <button onClick={() => void signOut({ redirectUrl: "/signin" })}>Sign out</button>;
}
