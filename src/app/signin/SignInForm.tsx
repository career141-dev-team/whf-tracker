"use client";
import { useState } from "react";

export function SignInForm() {
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = new FormData(e.currentTarget).get("email");
    const res = await fetch("/api/dev-signin", { method: "POST", body: JSON.stringify({ email }) });
    if (res.ok) location.href = "/"; else setError((await res.json()).error ?? "Could not sign in.");
  }
  return <form onSubmit={e => void submit(e)} className="row">
    <label className="field">Career141 email<input name="email" type="email" required placeholder="you@career141.com" /></label>
    <button className="primary">Sign in</button>
    <p className="faint" style={{ flexBasis: "100%" }}>Local development sign-in: no password. Production will use Clerk.</p>
    {error && <p role="alert" className="alert" style={{ flexBasis: "100%" }}>{error}</p>}
  </form>;
}
