"use client";

import { useEffect, useState } from "react";
import { duration, trackingDay, type Team as Data } from "@/lib/tracking";
import { Columns, compactMs } from "./Analytics";

const METRICS = [
  { key: "workedMs", label: "Worked", color: "var(--c1)" },
  { key: "taMs", label: "TA System", color: "var(--c2)" },
  { key: "recruitingMs", label: "Recruiting sites", color: "var(--c4)" },
  { key: "awayMs", label: "Away from keyboard", color: "var(--c9)" },
] as const;

/** Every active person side by side over a chosen range: totals, then each person's days. Admins and leads only. */
export function Team({ refreshed, onPick }: { refreshed: number; onPick: (userId: string) => void }) {
  const earliest = trackingDay(Date.now() - 29 * 86400000), today = trackingDay();
  const [from, setFrom] = useState(() => trackingDay(Date.now() - 6 * 86400000));
  const [to, setTo] = useState(today);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (from > to) { setError("The start date must be on or before the end date."); return; }
    let current = true;
    fetch(`/api/track/team?${new URLSearchParams({ from, to })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load the team dashboard.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load the team dashboard."); });
    return () => { current = false; };
  }, [from, to, refreshed]);
  useEffect(() => { setData(null); }, [from, to]);

  const range = <div className="row">
    <label className="field">From<input type="date" min={earliest} max={to} value={from} onChange={e => setFrom(e.target.value)} /></label>
    <label className="field">To<input type="date" min={from} max={today} value={to} onChange={e => setTo(e.target.value)} /></label>
  </div>;
  const alert = error && <p role="alert" className="alert">{error}</p>;
  if (!data) return <div className="analytics">{range}{alert || <p className="soft">Loading team dashboard…</p>}</div>;

  const people = data.people.map(p => ({ ...p, timeline: p.days.some(d => d.hasTimeline), total: Object.fromEntries(METRICS.map(m => [m.key, p.days.reduce((sum, d) => sum + d[m.key], 0)])) as Record<(typeof METRICS)[number]["key"], number> }))
    .sort((a, b) => b.total.workedMs - a.total.workedMs || a.name.localeCompare(b.name));
  // One scale for everyone, so bars compare across people.
  const max = Math.max(1, ...people.flatMap(p => METRICS.map(m => p.total[m.key])));
  const days = people[0]?.days.map(d => d.date) ?? [];

  return <div className="analytics">
    {range}
    {alert}
    <div className="charts">
      <figure className="chart wide">
        <figcaption>Totals per person · {from === to ? from : `${from} to ${to}`}</figcaption>
        <ul className="legend row-legend">{METRICS.map(m => <li key={m.key}><i style={{ background: m.color }} />{m.label}</li>)}</ul>
        {people.length ? <div className="team">{people.map(p => <div key={p.userId} className="team-person">
          <button className="link-plain name" title="Open this person's analytics" onClick={() => onPick(p.userId)}>{p.name}</button>
          <ol className="bars">{METRICS.map(m => <li key={m.key}>
            <span className="soft name">{m.label}</span>
            <span className="track"><span style={{ width: `${p.total[m.key] / max * 100}%`, background: m.color }} /></span>
            <span className="soft value">{m.key === "awayMs" && !p.timeline ? "—" : duration(p.total[m.key])}</span>
          </li>)}</ol>
        </div>)}</div> : <p className="empty">No active people.</p>}
      </figure>
      {days.length > 1 && people.map(p => <Columns key={p.userId} wide={false} title={p.name} days={days} format={duration} short={compactMs} totals={p.days.map(d => d.workedMs)} series={p.days.map(d => [
        { label: "TA System", value: d.taMs, color: "var(--c2)" },
        { label: "Recruiting sites", value: d.recruitingMs, color: "var(--c4)" },
        // TA and recruiting are website time (can include idle), so other work never goes below zero.
        { label: "Other work", value: Math.max(0, d.workedMs - d.taMs - d.recruitingMs), color: "var(--c1)" },
        { label: "Away from keyboard", value: d.awayMs, color: "var(--c9)" }])} />)}
    </div>
    {people.some(p => !p.timeline) && <p className="faint">"—" means away time is not known: that person needs the latest notice accepted in the extension.</p>}
  </div>;
}
