"use client";
import { useState } from "react";

export function Disconnect() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function disconnect() {
    if (!confirm("Disconnect every browser tracking with your account?")) return;
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/track?action=disconnect", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMessage("Browser connections disconnected. Uploaded reports remain until their 30-day retention expires.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not disconnect."); }
    finally { setBusy(false); }
  }
  return <><p role="status">{message}</p><button className="link" disabled={busy} onClick={() => void disconnect()}>Disconnect all my browsers</button></>;
}
