"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { duration, trackingDay, type TrackingReport, type TrackingReportRow } from "@/lib/tracking";
import { PageList } from "./PageList";
import { Timeline } from "./Timeline";
import { Analytics } from "./Analytics";

export function Report({ people }: { people: { id: string; name: string; active: boolean }[] }) {
  const [date, setDate] = useState(() => trackingDay());
  const [userId, setUserId] = useState("");
  const [report, setReport] = useState<TrackingReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updated, setUpdated] = useState(0);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"live" | "sites" | "charts">("live");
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
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30000);
    return () => { clearInterval(timer); ++request.current; };
  }, [refresh]);
  // Each browser uploads independent cumulative rows. Combine matching person/domain buckets.
  const grouped = new Map<string, TrackingReportRow>();
  for (const row of report?.rows ?? []) {
    const key = JSON.stringify([row.userId, row.domain]);
    const existing = grouped.get(key);
    if (!existing) grouped.set(key, { ...row });
    else for (const field of ["foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds"] as const) existing[field] += row[field];
  }
  const rows = [...grouped.values()].sort((a, b) => b.foregroundMs - a.foregroundMs);
  const total = (field: "foregroundMs" | "activeMs" | "idleMs") => rows.reduce((sum, row) => sum + row[field], 0);
  const lastSync = Math.max(0, ...(report?.devices ?? []).map(d => d.lastSyncAt));
  const recent = report?.devices.filter(d => d.enabled && Date.now() - d.lastSyncAt < 120000).length ?? 0;
  // People tracking in a browser that has not accepted the page notice: their websites have totals but no pages.
  const pagesOff = new Set(report?.devices.filter(d => d.enabled && !d.pageDetail).map(d => String(d.userId)));
  const exportCsv = () => {
    const fields = ["name", "domain", "date", "foregroundMs", "activeMs", "idleMs", "clicks", "scrolls", "movementSeconds"] as const;
    // A leading = + @ - or tab would run as a spreadsheet formula, so it is quoted off.
    const cell = (value: unknown) => `"${String(value).replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""')}"`;
    const csv = [fields.join(","), ...rows.map(row => fields.map(f => cell(row[f])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `wfh-${date}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const cards = [["Time on website", "foregroundMs", "Time this website was the selected tab while the browser was in focus."], ["Active time", "activeMs", "Website time when mouse or keyboard use was detected in the last minute."], ["Inactive time", "idleMs", "Website time with no mouse or keyboard use for a minute, or a locked computer."]] as const;
  return <>
    <h1>Activity report</h1>
    <p className="soft">Website activity · Asia/Colombo · Last 30 days</p>
    <div className="row">
      {people.length > 0 && <label className="field">Person<select value={userId} onChange={e => { setReport(null); setUserId(e.target.value); }}><option value="">Everyone</option>{people.map(u => <option key={u.id} value={u.id}>{u.name}{u.active ? "" : " (inactive)"}</option>)}</select></label>}
      <label className="field">Date<input type="date" min={trackingDay(Date.now() - 29 * 86400000)} max={trackingDay()} value={date} onChange={e => { setReport(null); setDate(e.target.value); }} /></label>
      <button disabled={loading} onClick={() => void refresh()}>{loading ? "Loading…" : "Refresh"}</button>
      <button disabled={!rows.length || loading} onClick={exportCsv}>Export CSV</button>
    </div>
    <div className="tabs" role="group" aria-label="Log view">
      <button aria-pressed={view === "live"} onClick={() => setView("live")}>Real-time</button>
      <button aria-pressed={view === "sites"} onClick={() => setView("sites")}>By website</button>
      <button aria-pressed={view === "charts"} onClick={() => setView("charts")}>Analytics</button>
    </div>
    {error && <p role="alert" className="alert">{error}</p>}
    <div className="cards">{cards.map(([label, field, hint]) => <div className="card" key={field}><span className="soft" title={hint}>{label}</span><strong>{report ? duration(total(field)) : "—"}</strong></div>)}</div>
    <p role="status" className="soft">{report ? `${recent} browser${recent === 1 ? "" : "s"} recently syncing · Last upload: ${lastSync ? new Date(lastSync).toLocaleString("en-GB", { timeZone: "Asia/Colombo" }) : "No uploads yet"}` : loading ? "Loading tracking data…" : "Report unavailable"}</p>
    {view === "charts" ? people.length > 0 && !userId
      ? <div className="table-wrap"><p className="empty">Choose a person to see their analytics.</p></div>
      : <Analytics date={date} userId={userId} refreshed={updated} />
    : view === "live" ? <div className="table-wrap">{people.length > 0 && !userId
      ? <p className="empty">Choose a person to see their real-time log.</p>
      : <Timeline date={date} userId={userId} refreshed={updated} />}</div> : <div className="table-wrap"><table>
      <thead><tr>{["Person", "Website", "Time on website", "Active time", "Inactive time", "Clicks", "Scrolls", "Mouse moving", "Mouse resting"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const key = JSON.stringify([row.userId, row.domain]);
        const isOpen = open.has(key);
        return <Fragment key={key}>
          <tr>
            <td>{row.name}{pagesOff.has(String(row.userId)) && <div className="faint" title="Ask them to open the extension, tick the notice and choose Accept.">Pages off: notice not accepted</div>}</td>
            <td><button className="chev" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} pages on ${row.domain}`} onClick={() => toggle(key)}>{isOpen ? "▾" : "▸"}</button>{row.domain}</td>
            {[duration(row.foregroundMs), duration(row.activeMs), duration(row.idleMs), row.clicks, row.scrolls, duration(row.movementSeconds * 1000), duration(Math.max(0, row.foregroundMs - row.movementSeconds * 1000))].map((value, index) => <td key={index}>{value}</td>)}
          </tr>
          {isOpen && <tr className="sub"><td colSpan={9}><PageList date={date} userId={row.userId} domain={row.domain} refreshed={updated} /></td></tr>}
        </Fragment>;
      })}</tbody>
    </table>{report && !rows.length && <p className="empty">No activity received for this date. The person must start tracking in the extension.</p>}</div>}
    {updated > 0 && <p className="faint">Report refreshed at {new Date(updated).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo" })}. Updates every 30 seconds.</p>}
  </>;
}
