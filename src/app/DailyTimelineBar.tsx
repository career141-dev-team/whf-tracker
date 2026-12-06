"use client";

import { useEffect, useState } from "react";
import { categoryOf, duration, isTaDomain, type Timeline } from "@/lib/tracking";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo", hour: "2-digit", minute: "2-digit" });

function blockColor(kind: string, domain: string): { color: string; label: string } {
  if (kind === "lunch" || kind === "break") return { color: "#ca8a04", label: kind === "lunch" ? "Lunch" : "Break" };
  if (kind === "away") return { color: "#cbd5e1", label: "Away" };
  if (kind === "outside") return { color: "#ea580c", label: "Outside browser" };
  if (isTaDomain(domain)) return { color: "#16a34a", label: domain };
  if (domain === "linkedin.com" || domain.endsWith(".linkedin.com")) return { color: "#2563eb", label: "LinkedIn" };
  if (categoryOf(domain) === "Docs & work") return { color: "#9333ea", label: domain };
  return { color: "#64748b", label: domain || "Other" };
}

export function DailyTimelineBar({ date, userId, refreshed }: { date: string; userId: string; refreshed: number }) {
  const [segments, setSegments] = useState<Timeline["segments"]>([]);

  useEffect(() => {
    if (!userId) { setSegments([]); return; }
    let active = true;
    (async () => {
      const all: Timeline["segments"] = [];
      let before: number | null = null;
      for (let page = 0; page < 10; page++) {
        const qs = new URLSearchParams({ date, userId, ...(before ? { before: String(before) } : {}) });
        const res = await fetch(`/api/track/timeline?${qs}`, { cache: "no-store" });
        if (!res.ok) break;
        const body = (await res.json()) as Timeline;
        if (!body?.segments?.length) break;
        all.push(...body.segments);
        if (!body.next) break;
        before = body.next;
      }
      if (active) setSegments(all);
    })().catch(() => {});
    return () => { active = false; };
  }, [date, userId, refreshed]);

  const segs = segments.filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
  if (!segs.length) return null;

  // Anchor the bar to standard Sri Lankan workday hours (08:00–19:00 Asia/Colombo), expanding if activity falls outside.
  const workStart = Date.parse(`${date}T08:00:00+05:30`);
  const workEnd = Date.parse(`${date}T19:00:00+05:30`);
  const minStart = Math.min(workStart, segs[0].start);
  const maxEnd = Math.max(workEnd, segs[segs.length - 1].end);
  const totalSpan = Math.max(1, maxEnd - minStart);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => minStart + Math.round(totalSpan * f));

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-head" style={{ marginBottom: 10 }}>
        <h2>Workday Visual Timeline · {date} (IST)</h2>
        <p>First activity: {fmtTime(segs[0].start)} · Last activity: {fmtTime(segs[segs.length - 1].end)} · Hover any block to see details</p>
      </div>
      <div className="timeline-bar" role="img" aria-label={`Workday timeline for ${date}`}>
        {segs.map((s, idx) => {
          const leftPct = Math.max(0, ((s.start - minStart) / totalSpan) * 100);
          const widthPct = Math.max(0.25, ((s.end - s.start) / totalSpan) * 100);
          const { color, label } = blockColor(s.kind, s.domain);
          const tip = `${fmtTime(s.start)}–${fmtTime(s.end)} · ${label}${s.title ? ` (${s.title})` : ""} · ${duration(s.end - s.start)}`;
          return (
            <span
              key={`${s.start}-${idx}`}
              className="timeline-block"
              style={{ left: `${leftPct}%`, width: `${widthPct}%`, background: color }}
              title={tip}
            />
          );
        })}
      </div>
      <div className="timeline-axis">
        {ticks.map((t, i) => <span key={i}>{fmtTime(t)}</span>)}
      </div>
      <div className="timeline-legend">
        <span><i style={{ background: "#16a34a" }} />Career141</span>
        <span><i style={{ background: "#2563eb" }} />LinkedIn</span>
        <span><i style={{ background: "#9333ea" }} />Research / Docs</span>
        <span><i style={{ background: "#ea580c" }} />Outside browser</span>
        <span><i style={{ background: "#ca8a04" }} />Lunch / Break</span>
        <span><i style={{ background: "#cbd5e1" }} />Away</span>
      </div>
    </section>
  );
}
