"use client";

import { Fragment, useEffect, useState } from "react";
import { duration, trackingDay, TASK_CATALOG, type Analytics, type Group } from "@/lib/tracking";
import { TaTagBar } from "./TaTagBar";

type Period = "today" | "day" | "week" | "month" | "custom";
type TaskSummary = {
  tasks: { task: string; foregroundMs: number; activeMs: number; clicks: number; sessions: number }[];
  people: { userId: string; name: string; totalMs: number; activeMs: number; tasks: Record<string, number> }[];
};

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map(p => p[0]?.toUpperCase() ?? "").join("") || "TA";

const hoursShort = (ms: number) => `${(ms / 3600000).toFixed(ms >= 3600000 ? 1 : 0)}h`;

function periodDates(period: Period, singleDay: string, customFrom: string, customTo: string): { from: string; to: string; goalHours: number; label: string } {
  const today = trackingDay();
  const earliest = trackingDay(Date.now() - 29 * 86400000);
  if (period === "today") return { from: today, to: today, goalHours: 6, label: "Today" };
  if (period === "day") {
    const d = singleDay < earliest ? earliest : singleDay > today ? today : singleDay;
    return { from: d, to: d, goalHours: 6, label: d };
  }
  if (period === "month") return { from: earliest, to: today, goalHours: 120, label: "This month" };
  if (period === "custom") {
    const f = customFrom < earliest ? earliest : customFrom > today ? today : customFrom;
    const t = customTo < f ? f : customTo > today ? today : customTo;
    const days = Math.max(1, Math.round((Date.parse(`${t}T12:00:00+05:30`) - Date.parse(`${f}T12:00:00+05:30`)) / 86400000) + 1);
    return { from: f, to: t, goalHours: Math.round(days * 5.6), label: `${f} → ${t}` };
  }
  const weekStart = trackingDay(Date.now() - 6 * 86400000);
  return { from: weekStart < earliest ? earliest : weekStart, to: today, goalHours: 28, label: "This week" };
}

function DualRing({ outerPct, innerPct, text }: { outerPct: number; innerPct: number; text: string }) {
  const r1 = 38, c1 = 2 * Math.PI * r1;
  const r2 = 30, c2 = 2 * Math.PI * r2;
  const o1 = c1 * (1 - Math.min(1, Math.max(0, outerPct)));
  const o2 = c2 * (1 - Math.min(1, Math.max(0, innerPct)));
  return (
    <div className="ring-wrap">
      <svg viewBox="0 0 88 88" aria-hidden="true">
        <circle cx="44" cy="44" r={r1} fill="none" stroke="var(--ring-track)" strokeWidth="5" />
        <circle cx="44" cy="44" r={r1} fill="none" stroke="var(--accent-bright)" strokeWidth="5" strokeLinecap="round" strokeDasharray={c1} strokeDashoffset={o1} />
        <circle cx="44" cy="44" r={r2} fill="none" stroke="var(--ring-track)" strokeWidth="4" />
        <circle cx="44" cy="44" r={r2} fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={c2} strokeDashoffset={o2} />
      </svg>
      <span className="ring-initials">{text}</span>
    </div>
  );
}

export function TaTrackOverview({ people, canAll: canAllProp, selfId, selfName }: { people: { id: string; name: string; active: boolean }[]; canAll?: boolean; selfId: string; selfName: string }) {
  const canAll = canAllProp ?? people.length > 0;
  const [period, setPeriod] = useState<Period>("week");
  const [singleDay, setSingleDay] = useState(() => trackingDay(Date.now() - 86400000));
  const [customFrom, setCustomFrom] = useState(() => trackingDay(Date.now() - 6 * 86400000));
  const [customTo, setCustomTo] = useState(() => trackingDay());
  const [expandedTa, setExpandedTa] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<"all" | "one">(canAll ? "all" : "one");
  const [selectedId, setSelectedId] = useState(() => (canAll ? (people[0]?.id ?? "") : selfId));

  const [group, setGroup] = useState<Group | null>(null);
  const [single, setSingle] = useState<Analytics | null>(null);
  const [tasks, setTasks] = useState<TaskSummary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const { from, to, goalHours, label } = periodDates(period, singleDay, customFrom, customTo);
  const targetUserId = scope === "one" ? selectedId : "";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const qs = new URLSearchParams({ from, to, ...(targetUserId ? { userId: targetUserId } : {}) });
    const mainReq = scope === "all" && canAll
      ? fetch(`/api/track/group?${new URLSearchParams({ from, to })}`, { cache: "no-store" }).then(r => r.json())
      : fetch(`/api/track/analytics?${qs}`, { cache: "no-store" }).then(r => r.json());
    const taskReq = fetch(`/api/track/tasks?${qs}`, { cache: "no-store" }).then(r => r.json());

    Promise.all([mainReq, taskReq])
      .then(([mainBody, taskBody]) => {
        if (!active) return;
        if (mainBody?.error) throw new Error(mainBody.error);
        if (scope === "all" && canAll) { setGroup(mainBody); setSingle(null); }
        else { setSingle(mainBody); setGroup(null); }
        setTasks(taskBody?.error ? null : taskBody);
      })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load overview."); })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [from, to, scope, targetUserId, canAll]);

  const teamList = group?.people ?? [];
  const topPerson = teamList[0];
  const taskByUser = new Map((tasks?.people ?? []).map(p => [p.userId, p]));
  const catalog = TASK_CATALOG as Record<string, { label: string; group: string }>;

  // Where the time goes calculation
  const totalCategoryMs = scope === "all" && group
    ? group.categories.reduce((s, c) => s + c.foregroundMs, 0)
    : (single?.domains ?? []).reduce((s, d) => s + d.foregroundMs, 0);

  const categories = scope === "all" && group
    ? group.categories
    : Object.entries(
        (single?.domains ?? []).reduce<Record<string, number>>((acc, d) => {
          acc[d.category] = (acc[d.category] ?? 0) + d.foregroundMs;
          return acc;
        }, {})
      ).map(([category, foregroundMs]) => ({ category, foregroundMs })).sort((a, b) => b.foregroundMs - a.foregroundMs);

  const totalWorkedMs = scope === "all" && group
    ? group.people.reduce((s, p) => s + p.workedMs, 0)
    : (single?.days ?? []).reduce((s, d) => s + d.workedMs, 0);

  const activeCount = scope === "all" ? Math.max(1, teamList.filter(p => p.workedMs > 0).length) : 1;
  const avgWorkedMs = Math.round(totalWorkedMs / activeCount);

  const catColors = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c9)"];

  // Horizontal bars: either by TA (All TAs) or by Task (One TA) — show all TAs with exact duration
  const barRows = scope === "all" && group
    ? teamList.map(p => ({
        name: p.name,
        value: p.workedMs,
        display: duration(p.workedMs),
      }))
    : (tasks?.tasks ?? []).map(t => ({
        name: catalog[t.task]?.label ?? t.task,
        value: t.foregroundMs,
        display: duration(t.foregroundMs),
      }));
  const maxBar = Math.max(1, ...barRows.map(b => b.value));

  // Insights for "What stands out"
  const insights: string[] = [];
  if (scope === "all" && topPerson && topPerson.workedMs > 0) {
    const tCount = Object.values(taskByUser.get(topPerson.userId)?.tasks ?? {}).length;
    insights.push(`${topPerson.name} logged the highest active time (${duration(topPerson.workedMs)})${tCount ? ` across ${tCount} tracked task types` : ""}.`);
  }
  if (tasks?.tasks[0]) {
    const topT = tasks.tasks[0];
    insights.push(`Top tracked task: ${catalog[topT.task]?.label ?? topT.task} (${duration(topT.foregroundMs)} across ${topT.sessions} sessions).`);
  }
  if (categories[0] && totalCategoryMs > 0) {
    const pct = Math.round((categories[0].foregroundMs / totalCategoryMs) * 100);
    insights.push(`${categories[0].category} accounted for ${pct}% of recorded browser time.`);
  }

  const exportCsv = () => {
    const rows = scope === "all" && group
      ? group.people.map(p => [p.name, duration(p.workedMs), duration(p.taMs), duration(p.recruitingMs), p.clicks])
      : (tasks?.tasks ?? []).map(t => [catalog[t.task]?.label ?? t.task, duration(t.foregroundMs), duration(t.activeMs), t.sessions, t.clicks]);
    const header = scope === "all" ? ["TA", "Worked", "TA System", "Recruiting", "Clicks"] : ["Task", "Total Time", "Active Time", "Sessions", "Clicks"];
    const csv = [header.join(","), ...rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `ta-track-${from}-${to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="overview-head">
        <h1>TA Track</h1>
        <div className="overview-controls">
          <div className="pill-group" role="group" aria-label="Timeframe">
            {(["today", "day", "week", "month", "custom"] as const).map(p => (
              <button key={p} type="button" className="pill" aria-pressed={period === p} onClick={() => setPeriod(p)}>
                {p === "today" ? "Today" : p === "day" ? "Pick day" : p === "week" ? "This week" : p === "month" ? "This month" : "Custom"}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" onClick={exportCsv} title="Export CSV" aria-label="Export CSV">↓</button>
        </div>
      </div>

      {canAll && (
        <TaTagBar
          people={people}
          selectedId={scope === "all" ? "" : selectedId}
          includeAll
          onSelect={id => {
            if (!id) setScope("all");
            else { setSelectedId(id); setScope("one"); }
          }}
        />
      )}

      {period === "day" && (
        <div className="row" style={{ marginTop: 0 }}>
          <label className="field">Select day<input type="date" value={singleDay} max={trackingDay()} min={trackingDay(Date.now() - 29 * 86400000)} onChange={e => setSingleDay(e.target.value)} /></label>
        </div>
      )}
      {period === "custom" && (
        <div className="row" style={{ marginTop: 0 }}>
          <label className="field">From<input type="date" value={customFrom} max={trackingDay()} min={trackingDay(Date.now() - 29 * 86400000)} onChange={e => setCustomFrom(e.target.value)} /></label>
          <label className="field">To<input type="date" value={customTo} max={trackingDay()} min={trackingDay(Date.now() - 29 * 86400000)} onChange={e => setCustomTo(e.target.value)} /></label>
        </div>
      )}

      {error && <p role="alert" className="alert">{error}</p>}

      <div className="overview-top">
        <section className="panel">
          <div className="panel-head">
            <h2>{scope === "all" ? `The team ${label.toLowerCase()}` : `${people.find(p => p.id === selectedId)?.name ?? selfName} · ${label}`}</h2>
            <p>Outer ring: active hours (goal {goalHours}h) · inner ring: TA System &amp; task focus</p>
          </div>
          {loading ? (
            <p className="soft">Loading team activity…</p>
          ) : scope === "all" && teamList.length ? (
            <div className="ring-strip">
              {teamList.map((p, idx) => {
                const outerPct = p.workedMs / (goalHours * 3600000);
                const innerPct = p.workedMs ? (p.taMs + p.recruitingMs) / p.workedMs : 0;
                const taskCount = Object.keys(taskByUser.get(p.userId)?.tasks ?? {}).length;
                return (
                  <button
                    key={p.userId}
                    type="button"
                    className="ring-item"
                    data-selected="false"
                    onClick={() => { setSelectedId(p.userId); setScope("one"); }}
                  >
                    <DualRing outerPct={outerPct} innerPct={innerPct} text={initials(p.name)} />
                    <span className="ring-name">{p.name}</span>
                    <span className="ring-sub">{duration(p.workedMs)} · {taskCount} tasks</span>
                    {idx === 0 && p.workedMs > 0 && <span className="top-badge">★ Top</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="ring-strip">
              <div className="ring-item" data-selected="true">
                <DualRing
                  outerPct={totalWorkedMs / (goalHours * 3600000)}
                  innerPct={totalWorkedMs ? ((single?.days.reduce((s, d) => s + d.taMs + d.recruitingMs, 0) ?? 0) / totalWorkedMs) : 0}
                  text={initials(people.find(p => p.id === selectedId)?.name ?? selfName)}
                />
                <span className="ring-name">{people.find(p => p.id === selectedId)?.name ?? selfName}</span>
                <span className="ring-sub">{duration(totalWorkedMs)}</span>
              </div>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Where the time goes</h2>
            <p>Active time, {scope === "all" ? "all TAs" : "selected TA"}</p>
          </div>
          <div className="time-goes">
            <div className="time-big">
              <strong>{duration(avgWorkedMs)}</strong>
              <span>{scope === "all" ? "avg / TA" : "total active"}</span>
            </div>
            <ul className="dot-list">
              {categories.slice(0, 6).map((c, i) => (
                <li key={c.category}>
                  <span className="dot-label"><i style={{ background: catColors[i % catColors.length] }} />{c.category}</span>
                  <span className="soft">{totalCategoryMs ? Math.round((c.foregroundMs / totalCategoryMs) * 100) : 0}%</span>
                </li>
              ))}
              {!categories.length && <li className="soft">No activity recorded yet.</li>}
            </ul>
          </div>
        </section>
      </div>

      <div className="overview-bottom">
        <section className="panel">
          <div className="panel-head">
            <h2>{scope === "all" ? "Active time by TA" : "Top tasks"}</h2>
            <p>{label}, {scope === "all" ? "ranked by active hours" : "ranked by time spent"}</p>
          </div>
          {barRows.length ? (
            <ul className="hbars">
              {barRows.map((b, i) => (
                <li key={b.name}>
                  <span className="hbar-name" title={b.name}>{b.name}</span>
                  <span className="hbar-track">
                    <span
                      className="hbar-fill"
                      style={{
                        width: `${Math.max(4, Math.round((b.value / maxBar) * 100))}%`,
                        background: i === 0 ? "var(--accent)" : i < 4 ? "var(--accent-soft)" : "var(--amber)",
                      }}
                    />
                  </span>
                  <span className="hbar-val">{b.display}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="soft">No activity recorded for this period.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>What stands out</h2>
            <p>Highlights for {label.toLowerCase()}</p>
          </div>
          <div className="insights">
            {insights.length ? insights.map((text, i) => (
              <div key={i} className="insight-card">{text}</div>
            )) : (
              <div className="insight-card soft">Highlights will appear once TAs sync activity from the browser extension.</div>
            )}
          </div>
        </section>
      </div>

      {scope === "all" && teamList.length > 0 && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <h2>Segregated TA Breakdown</h2>
            <p>Exact active time, browser vs. outside time, status, top sites, and tracked tasks per TA</p>
          </div>
          <div className="table-wrap flat">
            <table>
              <thead>
                <tr>
                  <th>TA</th>
                  <th>Status</th>
                  <th>Active time</th>
                  <th>Inside browser</th>
                  <th>Outside browser</th>
                  <th>Idle / Away</th>
                  <th>Top sites</th>
                  <th>Top tasks</th>
                </tr>
              </thead>
              <tbody>
                {teamList.map(p => {
                  const status = p.enabled ? { cls: "active", label: "Active" }
                    : p.stoppedAt ? { cls: "stopped", label: "Stopped for day" }
                    : p.lastSyncAt ? { cls: "paused", label: "Paused" }
                    : { cls: "offline", label: "Not synced" };
                  const topSites = (p.topDomains ?? []).slice(0, 3).map(d => `${d.domain} (${duration(d.foregroundMs)})`).join(", ") || "—";
                  const pTasks = Object.entries(taskByUser.get(p.userId)?.tasks ?? {})
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 3)
                    .map(([id, ms]) => `${catalog[id]?.label ?? id} (${duration(ms)})`)
                    .join(", ") || "—";
                  const days = p.days ?? [];
                  const isOpen = expandedTa.has(p.userId);
                  const toggleDays = () => setExpandedTa(prev => {
                    const next = new Set(prev);
                    if (!next.delete(p.userId)) next.add(p.userId);
                    return next;
                  });
                  return (
                    <Fragment key={p.userId}>
                      <tr>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {days.length > 0 && (
                              <button type="button" className="chev" aria-expanded={isOpen} onClick={toggleDays} title="Show per-day breakdown">
                                {isOpen ? "▾" : "▸"}
                              </button>
                            )}
                            <button type="button" className="name" style={{ border: 0, background: "none", padding: 0, cursor: "pointer", font: "inherit", fontWeight: 600 }} onClick={() => { setSelectedId(p.userId); setScope("one"); }}>
                              {p.name}
                            </button>
                          </div>
                          {days.length > 1 && (
                            <div className="faint" style={{ fontSize: 11.5 }}>{days.length} days · avg {duration(p.avgWorkedMs)}/day</div>
                          )}
                        </td>
                        <td><span className={`status-badge ${status.cls}`}>{status.label}</span></td>
                        <td><strong>{duration(p.workedMs)}</strong></td>
                        <td>{duration(p.insideMs)}</td>
                        <td>{duration(p.outsideMs)}</td>
                        <td>{duration(p.awayMs)}</td>
                        <td className="soft">{topSites}</td>
                        <td className="soft">{pTasks}</td>
                      </tr>
                      {isOpen && days.map(d => (
                        <tr key={`${p.userId}-${d.date}`} style={{ background: "var(--bg)" }}>
                          <td className="soft" style={{ paddingLeft: 28 }}>{d.date}</td>
                          <td className="faint">Day</td>
                          <td>{duration(d.workedMs)}</td>
                          <td>{duration(d.insideMs)}</td>
                          <td>{duration(d.outsideMs)}</td>
                          <td>{duration(d.awayMs)}</td>
                          <td className="soft" colSpan={2}>
                            Career141: {duration(d.taMs)} · LinkedIn/Recruiting: {duration(d.recruitingMs)}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {scope === "one" && (single?.days ?? []).length > 0 && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <h2>Daily Breakdown</h2>
            <p>Per-day active time and category totals for {people.find(p => p.id === selectedId)?.name ?? selfName}</p>
          </div>
          <div className="table-wrap flat">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Active time</th>
                  <th>Inside browser</th>
                  <th>Outside browser</th>
                  <th>Idle / Away</th>
                  <th>Career141</th>
                  <th>Recruiting</th>
                </tr>
              </thead>
              <tbody>
                {[...(single?.days ?? [])].reverse().map(d => (
                  <tr key={d.date}>
                    <td><strong>{d.date}</strong></td>
                    <td><strong>{duration(d.workedMs)}</strong></td>
                    <td>{duration(d.insideMs)}</td>
                    <td>{duration(d.outsideMs)}</td>
                    <td>{duration(d.awayMs)}</td>
                    <td>{duration(d.taMs)}</td>
                    <td>{duration(d.recruitingMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
