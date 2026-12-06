"use client";

import { useEffect, useState } from "react";
import { duration, trackingDay, type Group } from "@/lib/tracking";
import { CATEGORY_NAMES, Columns, Pie, Spans, colorOf, compactMs, compactN, hours, rangeFrom } from "./Analytics";

type Key = "name" | "workedMs" | "avgWorkedMs" | "daysActive" | "taMs" | "recruitingMs" | "awayMs" | "clicks";
const COLUMNS: [Key, string][] = [["name", "Person"], ["workedMs", "Worked"], ["avgWorkedMs", "Avg per active day"], ["daysActive", "Days active"], ["taMs", "TA System"], ["recruitingMs", "Recruiting sites"], ["awayMs", "Away from keyboard"], ["clicks", "Clicks"]];

/** The whole team over a day, a week or 30 days ending on `date`: totals, charts and a sortable leaderboard. Admins and leads only. */
export function GroupView({ date, refreshed, span, onSpan, onPick }: { date: string; refreshed: number; span: number; onSpan: (n: number) => void; onPick: (userId: string) => void }) {
  const [data, setData] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: "workedMs", desc: true });
  const from = rangeFrom(date, span);
  useEffect(() => {
    let current = true;
    fetch(`/api/track/group?${new URLSearchParams({ from, to: date })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load group analytics.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load group analytics."); });
    return () => { current = false; };
  }, [from, date, refreshed]);
  useEffect(() => { setData(null); }, [from, date]);

  const spans = <Spans span={span} onChange={onSpan} />;
  // A failed refresh keeps the data on screen with the error above it.
  const alert = error && <p role="alert" className="alert">{error}</p>;
  if (!data) return <div className="analytics">{spans}{alert || <p className="soft">Loading group analytics…</p>}</div>;

  const sum = (field: "workedMs" | "taMs" | "recruitingMs" | "clicks", list = data.days) => list.reduce((total, d) => total + d[field], 0);
  const active = data.people.filter(p => p.daysActive > 0).length;
  // Today is a partial day, so the average leaves it out when other days exist.
  const done = data.days.filter(d => d.date !== trackingDay()), basis = done.some(d => d.people) ? done : data.days;
  const personDays = basis.reduce((total, d) => total + d.people, 0);
  const days = data.days.map(d => d.date);
  const byCategory = CATEGORY_NAMES.map(label => ({ label, color: colorOf(label), value: data.categories.find(c => c.category === label)?.foregroundMs ?? 0 })).filter(s => s.value);
  const topSite = Math.max(1, ...data.domains.map(s => s.foregroundMs));
  const people = [...data.people].sort((a, b) => (sort.key === "name" ? a.name.localeCompare(b.name) : a[sort.key] - b[sort.key]) * (sort.desc ? -1 : 1));
  const cards = [["Team worked", duration(sum("workedMs")), "Keyboard or mouse in use, summed over everyone."],
    ["Avg worked per active day", duration(personDays ? sum("workedMs", basis) / personDays : 0), "Worked time divided by person-days with activity. Today is left out while it is still in progress."],
    ["People active", `${active} of ${data.people.length}`, "People with activity in this range, out of all active accounts."],
    ["TA System", duration(sum("taMs")), "Website time on the TA System, including idle time. Not a share of Worked."],
    ["Recruiting sites", duration(sum("recruitingMs")), "Website time on recruiting sites such as LinkedIn and Indeed, including idle time. Not a share of Worked."],
    ["Clicks", sum("clicks").toLocaleString(), "Mouse clicks on websites."]];
  const unknown = data.people.some(p => p.daysActive > 0 && !p.hasTimeline);

  return <div className="analytics">
    {spans}
    {alert}
    <p className="soft">{from === date ? date : `${from} to ${date}`} · team numbers update every few minutes, so the latest activity can take up to 5 minutes to appear.</p>
    <div className="cards fit">{cards.map(([label, value, hint]) => <div className="card" key={label}><span className="soft" title={hint}>{label}</span><strong>{value}</strong></div>)}</div>
    <div className="charts">
      <Pie title="Website time by category" format={duration} slices={byCategory} />
      <figure className="chart">
        <figcaption>Top team websites (website time)</figcaption>
        {data.domains.length ? <ol className="bars">{data.domains.map(s => <li key={s.domain}>
          <span className="name" title={s.domain}>{s.domain}</span>
          <span className="track"><span style={{ width: `${s.foregroundMs / topSite * 100}%`, background: colorOf(s.category) }} /></span>
          <span className="soft value">{duration(s.foregroundMs)}</span>
        </li>)}</ol> : <p className="empty">No websites.</p>}
      </figure>
      {days.length > 1 && <>
        <Columns title="Team hours per day" days={days} format={duration} short={compactMs} totals={data.days.map(d => d.workedMs)} series={data.days.map(d => [
          { label: "Worked in browser", value: Math.max(0, d.workedMs - d.outsideMs), color: "var(--c1)" },
          { label: "Worked outside browser", value: d.outsideMs, color: "var(--c3)" },
          { label: "Away from keyboard", value: d.awayMs, color: "var(--c9)" }])} />
        <Columns title="People active per day" days={days} format={String} short={compactN} series={data.days.map(d => [{ label: "People", value: d.people, color: "var(--c2)" }])} />
      </>}
      <figure className="chart wide">
        <figcaption>People</figcaption>
        <div className="table-wrap flat"><table className="zebra" aria-label="People">
          <thead><tr>{COLUMNS.map(([key, label]) => <th key={key} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
            <button className="link-plain" onClick={() => setSort(s => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))}>{label}{sort.key === key && <span aria-hidden="true">{sort.desc ? " ▾" : " ▴"}</span>}</button></th>)}</tr></thead>
          <tbody>{people.map(p => <tr key={p.userId}>
            <td><button className="link-plain name" title="Open this person's analytics" onClick={() => onPick(p.userId)}>{p.name}</button></td>
            {[duration(p.workedMs), duration(p.avgWorkedMs), p.daysActive, duration(p.taMs), duration(p.recruitingMs), p.hasTimeline ? duration(p.awayMs) : "—", p.clicks.toLocaleString()].map((v, i) => <td key={i}>{v}</td>)}
          </tr>)}</tbody>
        </table>{!people.length && <p className="empty">No active people.</p>}</div>
      </figure>
    </div>
    {unknown && <p className="faint">"—" means away time is not known: that person needs the latest notice accepted in the extension.</p>}
  </div>;
}
