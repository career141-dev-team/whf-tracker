"use client";

import { useEffect, useState } from "react";
import { duration, pageUrl, taJob, type JobPage } from "@/lib/tracking";

type Job = { job: string; domain: string; pages: (JobPage & { section: string })[]; foregroundMs: number; clicks: number };

/** One person's TA System pages for a day, grouped by opening, most time first. Hidden when they used no TA System page. */
export function Jobs({ date, userId, refreshed }: { date: string; userId: string; refreshed: number }) {
  const [data, setData] = useState<JobPage[] | null>(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState(20);
  useEffect(() => {
    let current = true;
    fetch(`/api/track/jobs?${new URLSearchParams({ date, userId })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load TA System jobs.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load TA System jobs."); });
    return () => { current = false; };
  }, [date, userId, refreshed]);
  useEffect(() => { setData(null); setShown(20); }, [date, userId]);

  if (error) return <p role="alert" className="alert">{error}</p>;
  if (!data) return <p className="soft">Loading TA System jobs…</p>;
  if (!data.length) return null;
  const jobs = new Map<string, Job>();
  for (const page of data) {
    const found = taJob(page.path);
    // "" collects TA pages that belong to no opening (search, database, candidates).
    const key = found?.job ?? "";
    const job = jobs.get(key) ?? { job: key, domain: page.domain, pages: [], foregroundMs: 0, clicks: 0 };
    job.pages.push({ ...page, section: found?.section ?? page.path });
    job.foregroundMs += page.foregroundMs; job.clicks += page.clicks;
    jobs.set(key, job);
  }
  const sorted = [...jobs.values()].sort((a, b) => Number(a.job === "") - Number(b.job === "") || b.foregroundMs - a.foregroundMs);
  return <section className="jobs">
    <h2>TA System by job</h2>
    {sorted.slice(0, shown).map(job => <details key={job.job}>
      <summary>
        <strong>{job.job === "" ? "Not in a job" : job.job === "*" ? "Opening (ID hidden, older extension)" : `Opening ${job.job}`}</strong>
        <span className="soft"> · {duration(job.foregroundMs)} · {job.clicks} click{job.clicks === 1 ? "" : "s"} · {job.pages.length} page{job.pages.length === 1 ? "" : "s"}</span>
        {job.job && job.job !== "*" && <> · <a href={`https://${job.domain}/openings/${job.job}`} target="_blank" rel="noopener noreferrer">Open in TA System</a></>}
      </summary>
      <table className="pages">
        <thead><tr>{["Page", "Time on page", "Active time", "Clicks"].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{job.pages.sort((a, b) => b.foregroundMs - a.foregroundMs).map(p => <tr key={p.domain + p.path}>
          <td className="title">{pageUrl(p.domain, p.path)
            ? <a href={pageUrl(p.domain, p.path)!} target="_blank" rel="noopener noreferrer">{p.section}</a>
            : p.section}<div className="faint">{p.path}</div></td>
          {[duration(p.foregroundMs), duration(p.activeMs), p.clicks].map((value, i) => <td key={i}>{value}</td>)}
        </tr>)}</tbody>
      </table>
    </details>)}
    {sorted.length > shown && <p><button onClick={() => setShown(n => n + 20)}>Show more jobs ({sorted.length - shown} left)</button></p>}
  </section>;
}
