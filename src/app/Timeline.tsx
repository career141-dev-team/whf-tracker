"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { duration, pageUrl, taJob, TA_DOMAINS, type ClickEvent, type Timeline as Log, type TimelineSegment } from "@/lib/tracking";

const time = (at: number) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo" });
// TA System titles are the same on every page, so its pages are named by opening and section instead.
function pageName(s: TimelineSegment) {
  const ta = TA_DOMAINS.includes(s.domain) ? taJob(s.path) : null;
  return ta ? `Opening ${ta.job.length > 10 ? `${ta.job.slice(0, 8)}…` : ta.job} · ${ta.section}` : s.title || s.path;
}
const mouse = (s: TimelineSegment) => `mouse moving ${duration(s.movementSeconds * 1000)} / resting ${duration(Math.max(0, s.end - s.start - s.movementSeconds * 1000))}`;

function Click({ click, browser }: { click: ClickEvent; browser: boolean }) {
  return <li className="click"><span className="at">{time(click.at)}</span>{browser && click.client && <span className="badge">{click.client}</span>}{" "}
    Clicked {click.label ? <>“{click.label}”</> : <span className="soft">(no label)</span>}
    {click.link && <> → <a href={`https://${click.link}`} target="_blank" rel="noopener noreferrer">{click.link}</a></>}
    {!click.path && <span className="faint"> on {click.domain}</span>}
  </li>;
}

/** One person's day as it happened, newest first: pages, time outside the browser, and each click. Older pages load on scroll. */
export function Timeline({ date, userId, refreshed }: { date: string; userId: string; refreshed: number }) {
  const [data, setData] = useState<Log | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const more = useRef<HTMLButtonElement>(null);
  const load = useCallback((before?: number) => {
    const id = ++request.current;
    setLoading(true);
    fetch(`/api/track/timeline?${new URLSearchParams({ date, userId, ...(before !== undefined ? { before: String(before) } : {}) })}`, { cache: "no-store" })
      .then(async response => {
        const body: Log & { error?: string } = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load the log.");
        if (id !== request.current) return;
        setData(old => {
          if (!old) return body;
          if (before !== undefined) return { segments: [...old.segments, ...body.segments], clicks: [...old.clicks, ...body.clicks], next: body.next };
          // A refresh re-fetches only the newest page and keeps the older pages already scrolled to.
          const cut = body.next;
          if (cut === null) return body;
          return { segments: [...body.segments, ...old.segments.filter(s => s.start < cut)], clicks: [...body.clicks, ...old.clicks.filter(c => c.at < cut)], next: old.next === null ? null : Math.min(old.next, cut) };
        });
        setError("");
      })
      .catch(e => { if (id === request.current) setError(e instanceof Error ? e.message : "Could not load the log."); })
      .finally(() => { if (id === request.current) setLoading(false); });
  }, [date, userId]);
  useEffect(() => setData(null), [date, userId]);
  useEffect(() => { load(); return () => { request.current++; }; }, [load, refreshed]);
  const next = data?.next ?? null;
  useEffect(() => {
    const button = more.current;
    if (!button || next === null || loading || error) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) load(next); }, { rootMargin: "200px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [next, loading, error, load]);

  if (error && !data) return <p role="alert" className="alert">{error}</p>;
  if (!data) return <p className="soft">Loading the real-time log…</p>;
  if (!data.segments.length && !data.clicks.length) return <p className="empty">No timeline for this date. The person must accept the latest notice in the extension.</p>;
  // Browser names are shown only when the log holds more than one browser.
  const browser = new Set([...data.segments, ...data.clicks].map(item => item.client)).size > 1;
  // While someone works in one browser, their other browser logs "outside": drop those stretches where other browsers' pages cover them.
  const covered = (s: TimelineSegment) => s.kind !== "page" && data.segments
    .filter(p => p.kind === "page" && p.client !== s.client)
    .reduce((sum, p) => sum + Math.max(0, Math.min(p.end, s.end) - Math.max(p.start, s.start)), 0) >= s.end - s.start;
  // Each click goes under the page stretch it happened in, from the same browser; one that fits none stands alone.
  const placed = new Set<ClickEvent>();
  const items = data.segments.filter(segment => !covered(segment)).map(segment => {
    const clicks = segment.kind === "page" ? data.clicks.filter(c => c.client === segment.client && c.domain === segment.domain && c.at >= segment.start && c.at <= segment.end) : [];
    clicks.forEach(c => placed.add(c));
    return { at: segment.start, segment, clicks };
  });
  const loose = data.clicks.filter(c => !placed.has(c)).map(click => ({ at: click.at, click }));
  const all = [...items, ...loose].sort((a, b) => b.at - a.at);
  return <><ol className="log">{all.map(item => "click" in item
    ? <Click key={`c${item.click.at}${item.click.label}${item.click.client}`} click={item.click} browser={browser} />
    : <li key={`s${item.segment.start}${item.segment.kind}${item.segment.domain}${item.segment.client}`} className={item.segment.kind}>
      <span className="at">{time(item.segment.start)}</span>{browser && item.segment.client && <span className="badge">{item.segment.client}</span>}{" "}
      {item.segment.kind === "page"
        ? <><strong>{item.segment.domain}</strong>{item.segment.path && <> · {pageUrl(item.segment.domain, item.segment.path) ? <a href={pageUrl(item.segment.domain, item.segment.path)!} target="_blank" rel="noopener noreferrer">{pageName(item.segment)}</a> : pageName(item.segment)}</>}</>
        : <strong>{item.segment.kind === "outside" ? "Outside browser" : item.segment.kind === "lunch" ? "Lunch break" : item.segment.kind === "break" ? "Short break" : "Away"}</strong>}
      {" "}— {duration(item.segment.end - item.segment.start)}
      <div className="faint">{item.segment.kind === "page"
        ? `${mouse(item.segment)} · ${item.segment.clicks} click${item.segment.clicks === 1 ? "" : "s"}${item.segment.idleMs ? ` · inactive ${duration(item.segment.idleMs)}` : ""}`
        : item.segment.kind === "outside" ? "Keyboard or mouse in use in another app" : item.segment.kind === "lunch" ? "Marked as lunch in extension" : item.segment.kind === "break" ? "Marked as break in extension" : "No keyboard or mouse use, or screen locked"} · until {time(item.segment.end)}</div>
      {item.clicks.length > 0 && <ol>{item.clicks.map(c => <Click key={`${c.at}${c.label}`} click={c} browser={false} />)}</ol>}
    </li>)}</ol>
    {error && <p role="alert" className="alert">{error}</p>}
    {next !== null && <p className="soft" style={{ padding: "8px 16px" }}><button ref={more} disabled={loading} onClick={() => load(next)}>{loading ? "Loading…" : "Load older"}</button></p>}
  </>;
}
