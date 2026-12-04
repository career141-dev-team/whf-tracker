"use client";

import { useEffect, useState } from "react";
import { duration, linkedinKind, trackingDay } from "@/lib/tracking";
import { rangeFrom, Spans } from "../Analytics";
import { TaTagBar } from "../TaTagBar";

type LinkItem = {
  date: string;
  domain: string;
  path: string;
  title: string;
  url: string | null;
  foregroundMs: number;
  activeMs: number;
  clicks: number;
};

const QUICK_DOMAINS = ["", "new.career141.com", "ta-system.career141.com", "aura.career141.com", "linkedin.com", "chatgpt.com", "docs.google.com"];

export function LinksView({ people, selfId, fixedUserId, fixedDate }: { people: { id: string; name: string; active: boolean }[]; selfId: string; fixedUserId?: string; fixedDate?: string }) {
  const canAll = people.length > 0;
  const [localUserId, setLocalUserId] = useState(() => (canAll ? people[0]?.id ?? selfId : selfId));
  const [localDate, setLocalDate] = useState(() => trackingDay());
  const userId = fixedUserId ?? localUserId;
  const date = fixedDate ?? localDate;
  const setUserId = setLocalUserId;
  const setDate = setLocalDate;
  const [span, setSpan] = useState(1);
  const [domain, setDomain] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<{ links: LinkItem[]; truncated: boolean } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const from = rangeFrom(date, span);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams({
      from,
      to: date,
      ...(userId ? { userId } : {}),
      ...(domain ? { domain } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    });
    fetch(`/api/track/links?${qs}`, { cache: "no-store" })
      .then(async res => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Could not load visited links.");
        if (active) { setData(body); setError(""); }
      })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load visited links."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [from, date, userId, domain, search]);

  return (
    <>
      <div className="overview-head">
        <div>
          <h1>Visited Links</h1>
          <p className="soft">All recorded pages across TA Systems, AURA, LinkedIn, and other sites</p>
        </div>
        <Spans span={span} onChange={setSpan} />
      </div>

      {!fixedUserId && canAll && <TaTagBar people={people} selectedId={userId} onSelect={setUserId} />}

      <div className="row" style={{ marginTop: 0 }}>
        {!fixedDate && (
          <label className="field">
            End date
            <input type="date" value={date} min={trackingDay(Date.now() - 29 * 86400000)} max={trackingDay()} onChange={e => setDate(e.target.value)} />
          </label>
        )}
        <label className="field" style={{ flex: "1 1 220px" }}>
          Search URL or page title
          <input type="search" placeholder="e.g. candidate, opening, recruiter…" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
      </div>

      <div className="tabs" role="group" aria-label="Filter by system">
        {QUICK_DOMAINS.map(d => (
          <button key={d || "all"} type="button" aria-pressed={domain === d} onClick={() => setDomain(d)}>
            {d || "All sites"}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="alert">{error}</p>}

      <div className="table-wrap">
        {loading ? (
          <p className="empty">Loading visited links…</p>
        ) : data && data.links.length ? (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Site</th>
                <th>Page / Link</th>
                <th>Time on page</th>
                <th>Active time</th>
                <th>Clicks</th>
              </tr>
            </thead>
            <tbody>
              {data.links.map((item, idx) => (
                <tr key={`${item.date}-${item.domain}-${item.path}-${idx}`}>
                  <td className="soft">{item.date}</td>
                  <td>
                    <strong>{item.domain}</strong>
                    {item.domain === "linkedin.com" && <span className="badge">{linkedinKind(item.path)}</span>}
                  </td>
                  <td className="title">
                    {item.url ? (
                      <a href={item.url} target="_blank" rel="noopener noreferrer">
                        {item.title || item.path}
                      </a>
                    ) : (
                      <span>{item.title || item.path}</span>
                    )}
                    <div className="faint">{item.path}</div>
                  </td>
                  <td>{duration(item.foregroundMs)}</td>
                  <td>{duration(item.activeMs)}</td>
                  <td>{item.clicks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="empty">No matching links found for this period.</p>
        )}
      </div>
      {data?.truncated && <p className="faint" style={{ marginTop: 8 }}>Showing top 500 links. Narrow the date range or search to see more.</p>}
    </>
  );
}
