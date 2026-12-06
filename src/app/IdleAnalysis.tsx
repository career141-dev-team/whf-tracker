"use client";

import { useCallback, useEffect, useState } from "react";
import { duration, type IdleSummary } from "@/lib/tracking";
import { rangeFrom, Spans } from "./Analytics";

const time = (at: number) => new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Colombo" });

export function IdleAnalysis({ date, userId, refreshed, span, onSpan }: { date: string; userId: string; refreshed: number; span: number; onSpan: (n: number) => void }) {
  const [data, setData] = useState<(IdleSummary & { canClassify?: boolean }) | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const from = rangeFrom(date, span);

  const load = useCallback(() => {
    let current = true;
    fetch(`/api/track/idle?${new URLSearchParams({ from, to: date, ...(userId ? { userId } : {}) })}`, { cache: "no-store" })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Could not load idle analysis.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load idle analysis."); });
    return () => { current = false; };
  }, [from, date, userId]);

  useEffect(() => load(), [load, refreshed]);
  useEffect(() => { setData(null); }, [from, date, userId]);

  const classify = async (segmentId: string, classifiedAs: string) => {
    setSaving(segmentId);
    try {
      const res = await fetch("/api/track/idle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segmentId, classifiedAs: classifiedAs || undefined }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Failed to classify.");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to classify.");
    } finally {
      setSaving(null);
    }
  };

  const spans = <Spans span={span} onChange={onSpan} />;
  if (error && !data) return <div className="analytics">{spans}<p role="alert" className="alert">{error}</p></div>;
  if (!data) return <div className="analytics">{spans}<p className="soft">Loading idle &amp; break analysis…</p></div>;

  const total = data.totalActiveMs + data.totalIdleMs;
  const activePct = total ? Math.round((data.totalActiveMs / total) * 100) : 0;

  return (
    <div className="analytics">
      {spans}
      {error && <p role="alert" className="alert">{error}</p>}
      <div className="cards fit">
        <div className="card"><span className="soft">Active vs Idle</span><strong>{activePct}% active</strong><span className="faint">{duration(data.totalActiveMs)} active / {duration(data.totalIdleMs)} idle</span></div>
        <div className="card"><span className="soft">Idle frequency</span><strong>{data.idleFrequency} sessions</strong></div>
        <div className="card"><span className="soft">Extended (&gt;10m / 15m / 20m)</span><strong>{data.extended10mCount} / {data.extended15mCount} / {data.extended20mCount}</strong></div>
        <div className="card"><span className="soft">Lunch</span><strong>{duration(data.lunchMs)}</strong></div>
        <div className="card"><span className="soft">Approved breaks</span><strong>{duration(data.approvedBreakMs)}</strong></div>
        <div className="card"><span className="soft">Unclassified idle</span><strong>{duration(data.unclassifiedIdleMs)}</strong></div>
      </div>
      {(data.shortBreakCount ?? 0) > 0 && (
        <p className="soft" style={{ marginTop: 10 }}>
          {data.shortBreakCount} short (&lt;2m) accidental break click{data.shortBreakCount === 1 ? "" : "s"} ({duration(data.shortBreakMs ?? 0)}) excluded from Lunch &amp; Break totals.
        </p>
      )}

      <div className="table-wrap" style={{ marginTop: 16 }}>
        {data.sessions.filter(s => !s.short && s.durationMs >= 60000 && (s.classification === "unclassified" || s.durationMs >= 120000)).length ? (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Start</th>
                <th>End</th>
                <th>Duration</th>
                <th>Source</th>
                <th>Classification</th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.filter(s => !s.short && s.durationMs >= 60000 && (s.classification === "unclassified" || s.durationMs >= 120000)).map((s, i) => (
                <tr key={s.id ?? `${s.start}-${i}`}>
                  <td>{s.date}</td>
                  <td>{time(s.start)}</td>
                  <td>{time(s.end)}</td>
                  <td><strong>{duration(s.durationMs)}</strong></td>
                  <td className="soft">{s.kind === "lunch" ? "Popup · Lunch" : s.kind === "break" ? "Popup · Break" : "Auto idle"}</td>
                  <td>
                    {data.canClassify && s.id ? (
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <select
                          disabled={saving === s.id}
                          value={s.classification === "unclassified" ? "" : s.classification}
                          onChange={e => classify(s.id!, e.target.value)}
                        >
                          <option value="">Unclassified idle</option>
                          <option value="lunch">Lunch</option>
                          <option value="approved_break">Approved break</option>
                        </select>
                        {s.classification === "unclassified" && s.durationMs >= 10 * 60000 && (
                          <button type="button" className="secondary" style={{ whiteSpace: "nowrap", padding: "4px 8px", fontSize: 12 }} disabled={saving === s.id} onClick={() => classify(s.id!, "lunch")}>
                            Mark as Lunch
                          </button>
                        )}
                      </div>
                    ) : (
                      <span>{s.classification === "lunch" ? "Lunch" : s.classification === "approved_break" ? "Approved break" : "Unclassified idle"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="empty">No idle or break sessions recorded for this period.</p>
        )}
      </div>
    </div>
  );
}
