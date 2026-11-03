"use client";

import { useEffect, useState } from "react";
import { duration, type ClickEvent, type Timeline as Log, type TimelineSegment } from "@/lib/tracking";

const time = (at: number) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo" });
const mouse = (s: TimelineSegment) => `mouse moving ${duration(s.movementSeconds * 1000)} / resting ${duration(Math.max(0, s.end - s.start - s.movementSeconds * 1000))}`;

function Click({ click }: { click: ClickEvent }) {
  return <li className="click"><span className="at">{time(click.at)}</span>
    Clicked {click.label ? <>“{click.label}”</> : <span className="soft">(no label)</span>}
    {click.link && <> → <a href={`https://${click.link}`} target="_blank" rel="noopener noreferrer">{click.link}</a></>}
    {!click.path && <span className="faint"> on {click.domain}</span>}
  </li>;
}

/** One person's day as it happened, newest first: pages, time outside the browser, and each click. */
export function Timeline({ date, userId, refreshed }: { date: string; userId: string; refreshed: number }) {
  const [data, setData] = useState<Log | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    fetch(`/api/track/timeline?${new URLSearchParams({ date, userId })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load the log.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load the log."); });
    return () => { current = false; };
  }, [date, userId, refreshed]);

  if (error) return <p role="alert" className="alert">{error}</p>;
  if (!data) return <p className="soft">Loading the real-time log…</p>;
  if (!data.segments.length && !data.clicks.length) return <p className="empty">No timeline for this date. The person must accept the latest notice in the extension.</p>;
  // Each click goes under the page stretch it happened in; a click from another browser may fit none and stands alone.
  const placed = new Set<ClickEvent>();
  const items = data.segments.map(segment => {
    const clicks = segment.kind === "page" ? data.clicks.filter(c => c.domain === segment.domain && c.at >= segment.start && c.at <= segment.end) : [];
    clicks.forEach(c => placed.add(c));
    return { at: segment.start, segment, clicks };
  });
  const loose = data.clicks.filter(c => !placed.has(c)).map(click => ({ at: click.at, click }));
  const all = [...items, ...loose].sort((a, b) => b.at - a.at);
  return <ol className="log">{all.map(item => "click" in item
    ? <Click key={`c${item.click.at}${item.click.label}`} click={item.click} />
    : <li key={`s${item.segment.start}${item.segment.kind}${item.segment.domain}`} className={item.segment.kind}>
      <span className="at">{time(item.segment.start)}</span>
      {item.segment.kind === "page"
        ? <><strong>{item.segment.domain}</strong>{item.segment.path && <> · <a href={`https://${item.segment.domain}${item.segment.path}`} target="_blank" rel="noopener noreferrer">{item.segment.title || item.segment.path}</a></>}</>
        : <strong>{item.segment.kind === "outside" ? "Outside browser" : "Away"}</strong>}
      {" "}— {duration(item.segment.end - item.segment.start)}
      <div className="faint">{item.segment.kind === "page"
        ? `${mouse(item.segment)} · ${item.segment.clicks} click${item.segment.clicks === 1 ? "" : "s"}${item.segment.idleMs ? ` · inactive ${duration(item.segment.idleMs)}` : ""}`
        : item.segment.kind === "outside" ? "Keyboard or mouse in use in another app" : "No keyboard or mouse use, or screen locked"} · until {time(item.segment.end)}</div>
      {item.clicks.length > 0 && <ol>{item.clicks.map(c => <Click key={`${c.at}${c.label}`} click={c} />)}</ol>}
    </li>)}</ol>;
}
