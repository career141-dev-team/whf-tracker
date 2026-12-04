"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { duration, trackingDay, type TrackingReport, type TrackingReportRow } from "@/lib/tracking";
import { PageList } from "./PageList";
import { Timeline } from "./Timeline";
import { Analytics } from "./Analytics";
import { Jobs } from "./Jobs";
import { Team } from "./Team";
import { GroupView } from "./GroupView";
import { Linkedin } from "./Linkedin";
import { Tasks } from "./Tasks";
import { IdleAnalysis } from "./IdleAnalysis";
import { TaTagBar } from "./TaTagBar";
import { LinksView } from "./links/LinksView";

const STEP = 50;

export function Report({ people, selfId = "", initialView = "live" }: { people: { id: string; name: string; active: boolean }[]; selfId?: string; initialView?: "live" | "links" | "sites" | "tasks" | "idle" | "charts" | "linkedin" | "team" }) {
  const [date, setDate] = useState(() => trackingDay());
  const [userId, setUserId] = useState(() => (people[0]?.id ?? ""));
  const [report, setReport] = useState<TrackingReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updated, setUpdated] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"live" | "links" | "sites" | "tasks" | "idle" | "charts" | "linkedin" | "team">(initialView);
  const [span, setSpan] = useState(1);
  // Team-wide views read rollups only: they skip the live report and reload on a 5-minute tick or a manual refresh.
  const [tick, setTick] = useState(0);
  const [manual, setManual] = useState(0);
  const groupMode = view === "team" || (view === "charts" && people.length > 0 && !userId);
  // By website renders 50 rows at a time; more appear as the last one scrolls into view.
  const [shown, setShown] = useState(STEP);
  const more = useRef<HTMLButtonElement>(null);
  const toggle = (key: string) => setOpen(prev => { const next = new Set(prev); if (!next.delete(key)) next.add(key); return next; });
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const response = await fetch(`/api/track?${new URLSearchParams({ date, userId })}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the report.");
      if (id === request.current) { setReport(data); setUpdated(Date.now()); setError(""); }
    } catch (e) { if (id === request.current) { setReport(null); setError(e instanceof Error ? e.message : "Could not load the report."); } }
    finally { if (id === request.current) setLoading(false); }
  }, [date, userId]);
  useEffect(() => {
    setReport(null);
    setOpen(new Set());
    setShown(STEP);
    if (groupMode) setLoading(false); else void refresh();
    return () => { ++request.current; };
  }, [refresh, groupMode]);
  // Real-time is polled every 30s; the other views change slowly (group and team data lag by minutes), so every 2 minutes.
  const every = view === "live" ? 30000 : 120000;
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") groupMode ? setTick(t => t + 1) : void refresh(); }, groupMode ? 300000 : every);
    return () => clearInterval(timer);
  }, [refresh, every, groupMode]);
  // Each browser uploads independent cumulative rows. Combine matching person/domain buckets.
  const grouped = new Map<string, TrackingReportRow>();
  for (const row of report?.rows ?? []) {
    const key = JSON.stringify([row.userId, row.domain]);
    const existing = grouped.get(key);
    if (!existing) grouped.set(key, { ...row });
    else for (const field of ["foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds"] as const) existing[field] += row[field];
  }
  const rows = [...grouped.values()].sort((a, b) => b.foregroundMs - a.foregroundMs);
  const hasMore = view === "sites" && rows.length > shown;
  useEffect(() => {
    const button = more.current;
    if (!button || !hasMore) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) setShown(n => n + STEP); }, { rootMargin: "200px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [hasMore, shown]);
  // Group and team rollups lag up to 5 minutes, so they reload on the 5-minute tick or a manual refresh.
  const rollup = tick * 1000 + manual;
  const total = (field: "foregroundMs" | "activeMs" | "idleMs") => rows.reduce((sum, row) => sum + row[field], 0);
  const lastSync = Math.max(0, ...(report?.devices ?? []).map(d => d.lastSyncAt));
  const recent = report?.devices.filter(d => d.enabled && Date.now() - d.lastSyncAt < 120000).length ?? 0;
  // People tracking in a browser that has not accepted the page notice: their websites have totals but no pages.
  const pagesOff = new Set(report?.devices.filter(d => d.enabled && !d.pageDetail).map(d => String(d.userId)));
  // Safari and Firefox can block the extension from seeing websites; such a browser tracks nothing.
  const accessOff = new Set(report?.devices.filter(d => d.enabled && !d.hostAccess).map(d => String(d.userId)));
  // For one person, name each browser that is tracking, so two browsers on one account are visible.
  const browsers = (userId || !people.length) ? (report?.devices ?? []).filter(d => d.enabled).map(d => `${d.client || "Browser"}${d.hostAccess ? "" : " (website access off)"}`) : [];
  const exportCsv = () => {
    const fields = ["name", "domain", "date", "foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds"] as const;
    // A leading = + @ - or tab would run as a spreadsheet formula, so it is quoted off.
    const cell = (value: unknown) => `"${String(value).replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const csv = [fields.join(","), ...rows.map(row => fields.map(f => cell(row[f])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `wfh-${date}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const cards = [["Time on website", "foregroundMs", "Time this website was the selected tab while the browser was in focus."], ["Active time", "activeMs", "Website time when mouse or keyboard use was detected in the last 10 minutes."], ["Inactive time", "idleMs", "Website time with no mouse or keyboard use for 10 minutes, or a locked computer."]] as const;
  return <>
    {people.length > 0 && (
      <TaTagBar
        people={people}
        selectedId={userId}
        includeAll
        allLabel="Everyone"
        onSelect={id => { setReport(null); setUserId(id); }}
      />
    )}
    <div className="row" style={{ marginTop: 0 }}>
      <label className="field">Date<input type="date" min={trackingDay(Date.now() - 30 * 86400000)} max={trackingDay()} value={date} onChange={e => { setReport(null); setDate(e.target.value); }} /></label>
      <button disabled={loading} onClick={() => { setManual(n => n + 1); if (!groupMode) void refresh(); }}>{loading ? "Loading…" : "Refresh"}</button>
      <button disabled={!rows.length || loading} onClick={exportCsv}>Export CSV</button>
    </div>
    <div className="tabs" role="group" aria-label="Log view">
      <button aria-pressed={view === "live"} onClick={() => setView("live")}>Real-time</button>
      <button aria-pressed={view === "links"} onClick={() => setView("links")}>Filter by Links</button>
      <button aria-pressed={view === "sites"} onClick={() => setView("sites")}>By website</button>
      <button aria-pressed={view === "tasks"} onClick={() => setView("tasks")}>Tasks</button>
      <button aria-pressed={view === "idle"} onClick={() => setView("idle")}>Idle &amp; Breaks</button>
      <button aria-pressed={view === "linkedin"} onClick={() => setView("linkedin")}>LinkedIn</button>
      {people.length > 0 && <button aria-pressed={view === "team"} onClick={() => setView("team")}>Team</button>}
    </div>
    {error && <p role="alert" className="alert">{error}</p>}
    {!groupMode && <div className="cards">{cards.map(([label, field, hint]) => <div className="card" key={field}><span className="soft" title={hint}>{label}</span><strong>{report ? duration(total(field)) : "—"}</strong></div>)}</div>}
    {!groupMode && <p role="status" className="soft">{report ? `${recent} browser${recent === 1 ? "" : "s"} recently syncing${browsers.length ? ` (tracking in: ${browsers.join(", ")})` : ""} · Last upload: ${lastSync ? new Date(lastSync).toLocaleString("en-GB", { timeZone: "Asia/Colombo" }) : "No uploads yet"}` : loading ? "Loading tracking data…" : "Report unavailable"}</p>}
    {view === "links" ? (
      people.length > 0 && !userId
        ? <div className="table-wrap"><p className="empty">Select a TA tag above to filter their visited links.</p></div>
        : <LinksView people={people} selfId={selfId || userId} fixedUserId={userId || selfId} fixedDate={date} />
    ) : view === "team" ? <Team refreshed={rollup} onPick={id => { setReport(null); setUserId(id); setView("live"); }} />
    : view === "tasks" ? <Tasks date={date} userId={userId} refreshed={updated + manual} span={span} onSpan={setSpan} />
    : view === "idle" ? people.length > 0 && !userId
      ? <div className="table-wrap"><p className="empty">Choose a person to see their idle &amp; break sessions.</p></div>
      : <IdleAnalysis date={date} userId={userId} refreshed={updated + manual} span={span} onSpan={setSpan} />
    : view === "charts" ? people.length > 0 && !userId
      ? <GroupView date={date} refreshed={rollup} span={span} onSpan={setSpan} onPick={id => { setReport(null); setUserId(id); }} />
      : <Analytics date={date} userId={userId} refreshed={updated + manual} span={span} onSpan={setSpan} />
    : view === "linkedin" ? people.length > 0 && !userId
      ? <div className="table-wrap"><p className="empty">Choose a person to see their LinkedIn pages.</p></div>
      : <Linkedin date={date} userId={userId} refreshed={updated + manual} span={span} onSpan={setSpan} />
    : view === "live" ? people.length > 0 && !userId
      ? <div className="table-wrap"><p className="empty">Choose a person to see their real-time log.</p></div>
      : <><Jobs date={date} userId={userId} refreshed={updated} /><div className="table-wrap"><Timeline date={date} userId={userId} refreshed={updated} /></div></> : <div className="table-wrap" aria-busy={loading && !report}><table>
      <thead><tr>{["Person", "Website", "Time on website", "Active time", "Inactive time", "Clicks", "Scrolls", "Mouse moving", "Mouse resting"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{!report && loading && <tr><td colSpan={9} className="soft">Loading websites…</td></tr>}{rows.slice(0, shown).map(row => {
        const key = JSON.stringify([row.userId, row.domain]);
        const isOpen = open.has(key);
        return <Fragment key={key}>
          <tr>
            <td>{row.name}{pagesOff.has(String(row.userId)) && <div className="faint" title="Ask them to open the extension, tick the notice and choose Accept.">Pages off: notice not accepted</div>}{accessOff.has(String(row.userId)) && <div className="faint" title="Ask them to open the extension and choose Allow access (in Safari: Settings → Extensions → Always Allow on Every Website).">Website access off in a browser</div>}</td>
            <td><button className="chev" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} pages on ${row.domain}`} onClick={() => toggle(key)}>{isOpen ? "▾" : "▸"}</button>{row.domain}</td>
            {[duration(row.foregroundMs), duration(row.activeMs), duration(row.idleMs), row.clicks, row.scrolls, duration(row.movementSeconds * 1000), duration(Math.max(0, row.foregroundMs - row.movementSeconds * 1000))].map((value, index) => <td key={index}>{value}</td>)}
          </tr>
          {isOpen && <tr className="sub"><td colSpan={9}><PageList date={date} userId={row.userId} domain={row.domain} refreshed={updated} /></td></tr>}
        </Fragment>;
      })}</tbody>
    </table>{hasMore && <p className="soft" style={{ padding: "8px 16px" }}><button ref={more} onClick={() => setShown(n => n + STEP)}>Show more ({rows.length - shown} left)</button></p>}{report && !rows.length && <p className="empty">No activity received for this date. The person must start tracking in the extension.</p>}</div>}
    {groupMode ? <p className="faint">Team numbers reload every 5 minutes, or when you press Refresh.</p> : updated > 0 && <p className="faint">Report refreshed at {new Date(updated).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo" })}. Updates every {view === "live" ? "30 seconds" : "2 minutes"}.</p>}
  </>;
}
