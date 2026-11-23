"use client";

import { useEffect, useState } from "react";
import { duration, type LinkedinKind, type LinkedinVisits } from "@/lib/tracking";
import { Spans, rangeFrom } from "./Analytics";

const KINDS: [LinkedinKind, string][] = [["profile", "Profiles"], ["recruiter", "Recruiter"], ["job", "Jobs"], ["other", "Other"]];
const OTHER = "/*other*";
// The same person is /in/<slug> however deep the page, or one Recruiter profile address.
const profileKey = (path: string) => (path.split("?")[0].match(/^\/in\/[^/]+|^\/talent\/profile\/[^/]+/)?.[0] ?? path.split("?")[0]).toLowerCase();

/** One person's LinkedIn pages over a day, a week or 30 days ending on `date`, newest day first, filtered by kind. */
export function Linkedin({ date, userId, refreshed, span, onSpan }: { date: string; userId: string; refreshed: number; span: number; onSpan: (n: number) => void }) {
  const [data, setData] = useState<LinkedinVisits | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<LinkedinKind | "">("");
  const from = rangeFrom(date, span);
  useEffect(() => {
    let current = true;
    fetch(`/api/track/linkedin?${new URLSearchParams({ from, to: date, userId })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load LinkedIn pages.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load LinkedIn pages."); });
    return () => { current = false; };
  }, [from, date, userId, refreshed]);
  useEffect(() => { setData(null); }, [from, date, userId]);

  const spans = <Spans span={span} onChange={onSpan} />;
  // A failed refresh keeps the data on screen with the error above it.
  const alert = error && <p role="alert" className="alert">{error}</p>;
  if (!data) return <div className="analytics">{spans}{alert || <p className="soft">Loading LinkedIn pages…</p>}</div>;

  const count = (k: LinkedinKind) => data.pages.filter(p => p.kind === k).length;
  const pages = data.pages.filter(p => !kind || p.kind === kind);
  const byDate = new Map<string, typeof pages>();
  for (const p of pages) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  const profiles = new Map<string, Set<string>>();
  for (const p of data.pages) if (p.kind === "profile") profiles.set(p.date, (profiles.get(p.date) ?? new Set()).add(profileKey(p.path)));
  // Over-the-limit pages hide some profiles ("n+"), and a cut-off oldest day is incomplete (no count).
  const capped = new Set(data.pages.filter(p => p.path === OTHER).map(p => p.date)), oldest = data.pages.at(-1)?.date;
  const shownProfiles = [...profiles].filter(([d]) => !(data.truncated && d === oldest));
  const label = KINDS.find(([k]) => k === kind)?.[1];
  return <div className="analytics">
    {spans}
    {alert}
    <div className="tabs wrap" role="group" aria-label="Page type">
      <button aria-pressed={kind === ""} onClick={() => setKind("")}>All ({data.pages.length})</button>
      {KINDS.map(([k, name]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(c => c === k ? "" : k)}>{name} ({count(k)})</button>)}
    </div>
    <p className="soft">{shownProfiles.length ? `Profiles viewed: ${shownProfiles.map(([d, s]) => `${d.slice(5)} ${s.size}${capped.has(d) ? "+" : ""}`).join(" · ")}` : "No profiles viewed in this range."}</p>
    {data.truncated && <p className="alert" role="note">This range has more than 1000 pages, so the oldest days are cut off. Choose a shorter range to see them.</p>}
    {byDate.size ? [...byDate].map(([d, list]) => <section key={d} className="chart linkedin-day">
      <h2>{d} <span className="soft">· {list.length} page{list.length === 1 ? "" : "s"} · {duration(list.reduce((s, p) => s + p.foregroundMs, 0))}</span></h2>
      <ul>{list.map(p => <li key={p.kind + p.path}>
        <span className="badge">{KINDS.find(([k]) => k === p.kind)?.[1]}</span>{" "}
        {p.path === OTHER ? <span className="soft">Other pages (over the daily limit for this website)</span>
          : p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{p.title || p.path}</a> : p.title || p.path}
        <span className="soft"> — {duration(p.foregroundMs)} · {p.clicks} click{p.clicks === 1 ? "" : "s"}</span>
        {p.title && p.path !== OTHER && <div className="faint">{p.path}</div>}
      </li>)}</ul>
    </section>) : <div className="table-wrap"><p className="empty">{data.pages.length ? `No ${label} pages in this range.` : "No LinkedIn pages for this range. Page detail needs the page-level notice accepted in the extension."}</p></div>}
  </div>;
}
