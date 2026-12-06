"use client";

import { useEffect, useState } from "react";
import { CATEGORIES, duration, trackingDay, type Analytics as Data } from "@/lib/tracking";

type Slice = { label: string; value: number; color: string };
export const CATEGORY_NAMES = [...new Set(Object.values(CATEGORIES)), "Other"];
export const colorOf = (category: string) => `var(--c${CATEGORY_NAMES.indexOf(category) + 1})`;
export const compactMs = (ms: number) => ms >= 3600000 ? `${(ms / 3600000).toFixed(1)}h` : `${Math.round(ms / 60000)}m`;
export const compactN = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
export const hours = (ms: number) => `${(ms / 3600000).toFixed(1)}h`;
const pct = (part: number, whole: number) => whole ? `${Math.round(part / whole * 100)}%` : "0%";

/** A donut: one SVG circle per slice, offset along a circumference of 100. */
export function Pie({ title, slices, format, selected, onSelect }: { title: string; slices: Slice[]; format: (v: number) => string; selected?: string; onSelect?: (label: string) => void }) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  let offset = 0;
  return <figure className="chart">
    <figcaption>{title}</figcaption>
    {total ? <div className="pie">
      <svg viewBox="0 0 42 42" role="img" aria-label={`${title}: ${slices.map(s => `${s.label} ${pct(s.value, total)}`).join(", ")}`}>
        {slices.map(s => {
          const share = s.value / total * 100, start = offset;
          offset += share;
          return <circle key={s.label} cx="21" cy="21" r="15.9155" fill="none" stroke={s.color} strokeWidth={selected === s.label ? 8 : 6}
            strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={25 - start} opacity={selected && selected !== s.label ? .35 : 1}
            onClick={onSelect && (() => onSelect(s.label))} style={onSelect && { cursor: "pointer" }}><title>{`${s.label}: ${format(s.value)} (${pct(s.value, total)})`}</title></circle>;
        })}
      </svg>
      <ul className="legend">{slices.map(s => <li key={s.label}>
        {onSelect
          ? <button className="link-plain" aria-pressed={selected === s.label} onClick={() => onSelect(s.label)}><i style={{ background: s.color }} />{s.label}</button>
          : <><i style={{ background: s.color }} />{s.label}</>}
        <span className="soft"> {format(s.value)} · {pct(s.value, total)}</span>
      </li>)}</ul>
    </div> : <p className="empty">No time recorded.</p>}
  </figure>;
}

/** Stacked columns, one per day. The table below repeats the numbers for screen readers. */
export function Columns({ title, days, series, format, short = format, totals, wide = true }: { title: string; days: string[]; series: Slice[][]; format: (v: number) => string; short?: (v: number) => string; totals?: number[]; wide?: boolean }) {
  const max = Math.max(1, ...series.map(day => day.reduce((sum, s) => sum + s.value, 0)));
  return <figure className={wide ? "chart wide" : "chart"}>
    <figcaption>{title}</figcaption>
    <div className="columns" aria-hidden="true">{series.map((day, i) => <div key={days[i]} className="column" title={`${days[i]}\n${day.map(s => `${s.label}: ${format(s.value)}`).join("\n")}`}>
      <span className="faint total">{short(totals?.[i] ?? day.reduce((sum, s) => sum + s.value, 0))}</span>
      <div className="stack">{day.map(s => <span key={s.label} style={{ height: `${s.value / max * 100}%`, background: s.color }} />)}</div>
      <span className="faint">{days[i].slice(5)}</span>
    </div>)}</div>
    {series[0]?.length > 1 && <ul className="legend row-legend">{series[0].map(s => <li key={s.label}><i style={{ background: s.color }} />{s.label}</li>)}</ul>}
    <table className="sr-only"><caption>{title}</caption><thead><tr><th>Date</th>{series[0]?.map(s => <th key={s.label}>{s.label}</th>)}</tr></thead>
      <tbody>{series.map((day, i) => <tr key={days[i]}><td>{days[i]}</td>{day.map(s => <td key={s.label}>{format(s.value)}</td>)}</tr>)}</tbody></table>
  </figure>;
}

/** Day / 7 days / 30 days picker. */
export function Spans({ span, onChange }: { span: number; onChange: (n: number) => void }) {
  return <div className="tabs" role="group" aria-label="Range">{([[1, "Day"], [7, "7 days"], [30, "30 days"]] as const).map(([n, label]) =>
    <button key={n} aria-pressed={span === n} onClick={() => onChange(n)}>{label}</button>)}</div>;
}
/** First day of a range of `span` days ending on `date`, never before the 30-day window. */
export function rangeFrom(date: string, span: number) {
  const earliest = trackingDay(Date.now() - 29 * 86400000), back = trackingDay(Date.parse(`${date}T12:00:00+05:30`) - (span - 1) * 86400000);
  const from = back < earliest ? earliest : back;
  return from > date ? date : from;
}

/** Charts for one person over a day, a week or 30 days ending on `date`. */
export function Analytics({ date, userId, refreshed, span, onSpan }: { date: string; userId: string; refreshed: number; span: number; onSpan: (n: number) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("");
  const from = rangeFrom(date, span);
  useEffect(() => {
    let current = true;
    fetch(`/api/track/analytics?${new URLSearchParams({ from, to: date, userId })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load analytics.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load analytics."); });
    return () => { current = false; };
  }, [from, date, userId, refreshed]);
  useEffect(() => { setData(null); }, [from, date, userId]);

  const spans = <Spans span={span} onChange={onSpan} />;
  // A failed refresh keeps the data on screen with the error above it.
  const alert = error && <p role="alert" className="alert">{error}</p>;
  if (!data) return <div className="analytics">{spans}{alert || <p className="soft">Loading analytics…</p>}</div>;

  const sum = (field: "workedMs" | "insideMs" | "outsideMs" | "awayMs" | "clicks" | "taMs" | "recruitingMs") => data.days.reduce((total, d) => total + d[field], 0);
  const timeline = data.days.some(d => d.hasTimeline);
  const byCategory = CATEGORY_NAMES.map(label => ({ label, color: colorOf(label), value: data.domains.filter(d => d.category === label).reduce((total, d) => total + d.foregroundMs, 0) })).filter(s => s.value);
  const sites = data.domains.filter(d => !category || d.category === category).slice(0, 10);
  const topSite = Math.max(1, ...sites.map(s => s.foregroundMs));
  const days = data.days.map(d => d.date);
  const cards = [["Worked", duration(sum("workedMs")), "Keyboard or mouse in use, in the browser or another app."], ["Inside browser", duration(sum("insideMs")), "Website time, including time with no keyboard or mouse use."],
    ["Outside browser", timeline ? duration(sum("outsideMs")) : "—", "Working in another app."], ["Away from keyboard", timeline ? duration(sum("awayMs")) : "—", "No keyboard or mouse use for 10 minutes, or screen locked."], ["TA System", duration(sum("taMs")), "Website time on the TA System, including idle time. Not a share of Worked."], ["Recruiting sites", duration(sum("recruitingMs")), "Website time on recruiting sites such as LinkedIn and Indeed, including idle time. Not a share of Worked."], ["Clicks", sum("clicks").toLocaleString(), "Mouse clicks on websites."]];

  return <div className="analytics">
    {spans}
    {alert}
    <div className="cards fit">{cards.map(([label, value, hint]) => <div className="card" key={label}><span className="soft" title={hint}>{label}</span><strong>{value}</strong></div>)}</div>
    {!timeline && <p className="faint">Outside-browser and away time need the latest notice accepted in the extension.</p>}
    <div className="charts">
      {timeline && <Pie title="Where the time went" format={duration} slices={[
        { label: "Inside browser", value: sum("insideMs"), color: "var(--c1)" },
        { label: "Outside browser", value: sum("outsideMs"), color: "var(--c3)" },
        { label: "Away from keyboard", value: sum("awayMs"), color: "var(--c9)" }].filter(s => s.value)} />}
      <Pie title="Website time by category" format={duration} slices={byCategory} selected={category} onSelect={label => setCategory(c => c === label ? "" : label)} />
      <figure className="chart">
        <figcaption>Top websites{category && <> · {category} <button className="link-plain soft" onClick={() => setCategory("")}>(show all)</button></>}</figcaption>
        {sites.length ? <ol className="bars">{sites.map(s => <li key={s.domain}>
          <span className="name" title={s.domain}>{s.domain}</span>
          <span className="track"><span style={{ width: `${s.foregroundMs / topSite * 100}%`, background: colorOf(s.category) }} /></span>
          <span className="soft value">{duration(s.foregroundMs)}</span>
        </li>)}</ol> : <p className="empty">No websites.</p>}
      </figure>
      {days.length > 1 && <>
        {/* Outside-browser time is always active, so worked splits into in-browser + outside. Without a timeline outside and away are 0. */}
        <Columns title="Hours per day" days={days} format={duration} short={compactMs} totals={data.days.map(d => d.workedMs)} series={data.days.map(d => [
          { label: "Worked in browser", value: Math.max(0, d.workedMs - d.outsideMs), color: "var(--c1)" },
          { label: "Worked outside browser", value: d.outsideMs, color: "var(--c3)" },
          { label: "Away from keyboard", value: d.awayMs, color: "var(--c9)" }])} />
        <Columns title="TA System & recruiting website time per day" days={days} format={duration} short={compactMs} series={data.days.map(d => [
          { label: "TA System", value: d.taMs, color: "var(--c2)" },
          { label: "Recruiting sites", value: d.recruitingMs, color: "var(--c4)" }])} />
        <Columns title="Clicks per day" days={days} format={v => v.toLocaleString()} short={compactN} series={data.days.map(d => [{ label: "Clicks", value: d.clicks, color: "var(--c2)" }])} />
        <Columns title="Scrolls per day" days={days} format={v => v.toLocaleString()} short={compactN} series={data.days.map(d => [{ label: "Scrolls", value: d.scrolls, color: "var(--c4)" }])} />
        <Columns title="Mouse moving per day" days={days} format={v => duration(v * 1000)} short={v => compactMs(v * 1000)} series={data.days.map(d => [{ label: "Mouse moving", value: d.movementSeconds, color: "var(--c5)" }])} />
      </>}
    </div>
  </div>;
}
