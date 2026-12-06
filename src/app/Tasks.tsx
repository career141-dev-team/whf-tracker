"use client";

import { useEffect, useState } from "react";
import { duration, TASK_CATALOG } from "@/lib/tracking";
import { rangeFrom, Spans } from "./Analytics";

type TaskEntry = { task: string; foregroundMs: number; activeMs: number; idleMs: number; clicks: number; sessions: number; domains: Record<string, number> };
type PersonTasks = { userId: string; name: string; totalMs: number; activeMs: number; tasks: Record<string, number> };
type TasksData = { tasks: TaskEntry[]; people: PersonTasks[] };

export function Tasks({ date, userId, refreshed, span, onSpan }: { date: string; userId: string; refreshed: number; span: number; onSpan: (n: number) => void }) {
  const [data, setData] = useState<TasksData | null>(null);
  const [error, setError] = useState("");
  const from = rangeFrom(date, span);

  useEffect(() => {
    let current = true;
    fetch(`/api/track/tasks?${new URLSearchParams({ from, to: date, ...(userId ? { userId } : {}) })}`, { cache: "no-store" })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Could not load task breakdown.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load task breakdown."); });
    return () => { current = false; };
  }, [from, date, userId, refreshed]);

  useEffect(() => { setData(null); }, [from, date, userId]);

  const spans = <Spans span={span} onChange={onSpan} />;
  if (error) return <div className="analytics">{spans}<p role="alert" className="alert">{error}</p></div>;
  if (!data) return <div className="analytics">{spans}<p className="soft">Loading task breakdown…</p></div>;

  const catalog = TASK_CATALOG as Record<string, { label: string; group: string }>;
  const byId = new Map(data.tasks.map(t => [t.task, t]));
  const totalMs = data.tasks.reduce((s, t) => s + t.foregroundMs, 0);
  const totalActiveMs = data.tasks.reduce((s, t) => s + t.activeMs, 0);
  const profileMs = data.tasks.filter(t => catalog[t.task]?.group === "Candidate Profile & Addition").reduce((s, t) => s + t.foregroundMs, 0);
  const sourcingMs = data.tasks.filter(t => catalog[t.task]?.group === "Job & Sourcing" || catalog[t.task]?.group === "LinkedIn Sourcing & Research").reduce((s, t) => s + t.foregroundMs, 0);
  const top = data.tasks[0];

  const groups = [
    "LinkedIn Sourcing & Research",
    "Research & Benchmarking",
    "Job & Sourcing",
    "Candidate Profile & Addition",
    "Follow-ups",
  ] as const;

  return (
    <div className="analytics">
      {spans}
      <div className="cards fit">
        <div className="card"><span className="soft">Total tracked task time</span><strong>{duration(totalMs)}</strong></div>
        <div className="card"><span className="soft">Active task time</span><strong>{duration(totalActiveMs)}</strong></div>
        <div className="card"><span className="soft">Candidate profile updates</span><strong>{duration(profileMs)}</strong></div>
        <div className="card"><span className="soft">Job posting &amp; sourcing</span><strong>{duration(sourcingMs)}</strong></div>
        <div className="card"><span className="soft">Top task</span><strong>{top ? (catalog[top.task]?.label ?? top.task) : "—"}</strong></div>
      </div>

      {groups.map(groupName => {
        const items = Object.entries(catalog).filter(([, meta]) => meta.group === groupName);
        const groupTotal = items.reduce((s, [id]) => s + (byId.get(id)?.foregroundMs ?? 0), 0);
        const groupPct = totalMs ? Math.round((groupTotal / totalMs) * 100) : 0;
        return (
          <div key={groupName} className="table-wrap" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--rule)" }}>
              <strong>{groupName}</strong>
              <span className="soft">{duration(groupTotal)} ({groupPct}% of tracked tasks)</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Share</th>
                  <th>Total time</th>
                  <th>Active time</th>
                  <th>Idle time</th>
                  <th>Sessions</th>
                  <th>Clicks</th>
                  <th>Systems</th>
                </tr>
              </thead>
              <tbody>
                {items.map(([id, meta]) => {
                  const row = byId.get(id);
                  const domains = row ? Object.entries(row.domains).sort((a, b) => b[1] - a[1]).map(([d]) => d).join(", ") : "—";
                  const pct = totalMs && row ? Math.round((row.foregroundMs / totalMs) * 100) : 0;
                  return (
                    <tr key={id}>
                      <td><strong>{meta.label}</strong></td>
                      <td style={{ minWidth: 110 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span className="hbar-track" style={{ flex: 1, height: 8 }}>
                            <span className="hbar-fill" style={{ width: `${row ? Math.max(3, pct) : 0}%`, background: "var(--accent)" }} />
                          </span>
                          <span className="faint" style={{ fontSize: 11.5, minWidth: 28 }}>{pct}%</span>
                        </div>
                      </td>
                      <td>{row ? duration(row.foregroundMs) : "0h 0m 0s"}</td>
                      <td>{row ? duration(row.activeMs) : "0h 0m 0s"}</td>
                      <td>{row ? duration(row.idleMs) : "0h 0m 0s"}</td>
                      <td>{row?.sessions ?? 0}</td>
                      <td>{row?.clicks ?? 0}</td>
                      <td className="soft">{domains}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}

      {!userId && data.people.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 20 }}>
          <table>
            <thead>
              <tr>
                <th>TA</th>
                <th>Total task time</th>
                <th>Active time</th>
                <th>Top tasks</th>
              </tr>
            </thead>
            <tbody>
              {data.people.map(p => {
                const topTasks = Object.entries(p.tasks)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3)
                  .map(([id, ms]) => `${catalog[id]?.label ?? id} (${duration(ms)})`)
                  .join(" · ");
                return (
                  <tr key={p.userId}>
                    <td><strong>{p.name}</strong></td>
                    <td>{duration(p.totalMs)}</td>
                    <td>{duration(p.activeMs)}</td>
                    <td className="soft">{topTasks || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
