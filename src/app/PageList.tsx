"use client";

import { useEffect, useState } from "react";
import { duration, pageUrl, type PageList as Pages } from "@/lib/tracking";

const SIZE = 10;
const OTHER = "/*other*";

/** The pages one person visited on one website, longest first, ten at a time. */
export function PageList({ date, userId, domain, refreshed }: { date: string; userId: string; domain: string; refreshed: number }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Pages | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    fetch(`/api/track/pages?${new URLSearchParams({ date, userId, domain, page: String(page), size: String(SIZE) })}`, { cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load pages.");
        if (current) { setData(body); setError(""); }
      })
      .catch(e => { if (current) setError(e instanceof Error ? e.message : "Could not load pages."); });
    return () => { current = false; };
  }, [date, userId, domain, page, refreshed]);

  if (error) return <p role="alert" className="alert">{error}</p>;
  if (!data) return <p className="soft">Loading pages…</p>;
  if (!data.total) return <p className="soft">No page detail recorded for this website. Only its total is available: the person may not have accepted the page-level notice yet, or this site is recorded as time only.</p>;
  const last = Math.ceil(data.total / SIZE) - 1;
  return <>
    <table className="pages">
      <thead><tr>{["Page", "Time on page", "Active time", "Inactive time", "Clicks", "Scrolls"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{data.pages.map(p => <tr key={p.path}>
        <td className="title">{p.path === OTHER
          ? <span className="soft">Other pages (over the daily limit for this website)</span>
          : <>{pageUrl(domain, p.path) ? <a href={pageUrl(domain, p.path)!} target="_blank" rel="noopener noreferrer">{p.title || p.path}</a> : p.title || p.path}<div className="faint">{p.path}</div></>}</td>
        {[duration(p.foregroundMs), duration(p.activeMs), duration(p.idleMs), p.clicks, p.scrolls].map((value, i) => <td key={i}>{value}</td>)}
      </tr>)}</tbody>
    </table>
    <div className="pager">
      <button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span className="soft">Showing {page * SIZE + 1}–{Math.min(data.total, (page + 1) * SIZE)} of {data.total}</span>
      <button disabled={page >= last} onClick={() => setPage(page + 1)}>Next</button>
    </div>
    <p className="faint">Page times may not add up to the website total: sites recorded as time only have no pages.</p>
  </>;
}
