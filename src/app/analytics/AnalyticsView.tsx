"use client";

import { useState } from "react";
import { trackingDay } from "@/lib/tracking";
import { Analytics } from "../Analytics";
import { GroupView } from "../GroupView";
import { Team } from "../Team";
import { Tasks } from "../Tasks";

export function AnalyticsView({ people, selfId }: { people: { id: string; name: string; active: boolean }[]; selfId: string }) {
  const canAll = people.length > 0;
  const [userId, setUserId] = useState("");
  const [date, setDate] = useState(() => trackingDay());
  const [span, setSpan] = useState(7);
  const [tab, setTab] = useState<"charts" | "tasks" | "team">("charts");
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <div className="overview-head">
        <div>
          <h1>Analytics</h1>
          <p className="soft">Website categories, daily trends, task distribution, and team comparisons</p>
        </div>
        <div className="overview-controls">
          {canAll && (
            <select aria-label="Filter by TA" value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">All TAs</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <input type="date" aria-label="End date" value={date} min={trackingDay(Date.now() - 29 * 86400000)} max={trackingDay()} onChange={e => setDate(e.target.value)} />
          <button type="button" onClick={() => setRefresh(n => n + 1)}>Refresh</button>
        </div>
      </div>

      <div className="tabs" role="group" aria-label="Analytics section">
        <button type="button" aria-pressed={tab === "charts"} onClick={() => setTab("charts")}>Time &amp; Categories</button>
        <button type="button" aria-pressed={tab === "tasks"} onClick={() => setTab("tasks")}>Task Analytics</button>
        {canAll && <button type="button" aria-pressed={tab === "team"} onClick={() => setTab("team")}>Team Matrix</button>}
      </div>

      {tab === "team" && canAll ? (
        <Team refreshed={refresh} onPick={id => { setUserId(id); setTab("charts"); }} />
      ) : tab === "tasks" ? (
        <Tasks date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
      ) : canAll && !userId ? (
        <GroupView date={date} refreshed={refresh} span={span} onSpan={setSpan} onPick={id => setUserId(id)} />
      ) : (
        <Analytics date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
      )}
    </>
  );
}
