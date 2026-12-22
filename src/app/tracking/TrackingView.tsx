"use client";

import { useState } from "react";
import { trackingDay } from "@/lib/tracking";
import { Analytics } from "../Analytics";
import { GroupView } from "../GroupView";
import { Team } from "../Team";
import { Tasks } from "../Tasks";
import { Linkedin } from "../Linkedin";
import { IdleAnalysis } from "../IdleAnalysis";
import { DailyTimelineBar } from "../DailyTimelineBar";
import { Report } from "../Report";
import { TaTagBar } from "../TaTagBar";

export function TrackingView({
  people,
  canAll: canAllProp,
  selfId,
  initialSection = "analytics",
  initialReportView = "live",
}: {
  people: { id: string; name: string; active: boolean }[];
  canAll?: boolean;
  selfId: string;
  initialSection?: "analytics" | "reports";
  initialReportView?: "live" | "links" | "sites" | "tasks" | "idle" | "charts" | "linkedin" | "team";
}) {
  const canAll = canAllProp ?? people.length > 0;
  const [section, setSection] = useState<"analytics" | "reports">(initialSection);
  // Leads and admins open on All TAs ("" = everyone); the first person on the list was often a lead with no data.
  const [userId, setUserId] = useState(() => (canAll ? "" : selfId));
  const [date, setDate] = useState(() => trackingDay());
  const [span, setSpan] = useState(1);
  const [tab, setTab] = useState<"charts" | "tasks" | "linkedin" | "idle" | "team">("charts");
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <div className="overview-head">
        <div>
          <h1>Tracking</h1>
          <p className="soft">Per-day TA analytics, visited sites, task breakdowns, and detailed activity reports</p>
        </div>
        <div className="pill-group" role="group" aria-label="Tracking section">
          <button type="button" className="pill" aria-pressed={section === "analytics"} onClick={() => setSection("analytics")}>
            Analytics
          </button>
          <button type="button" className="pill" aria-pressed={section === "reports"} onClick={() => setSection("reports")}>
            Reports
          </button>
        </div>
      </div>

      {section === "reports" ? (
        <Report people={people} selfId={selfId} initialView={initialReportView} />
      ) : (
        <>
          {canAll && (
            <TaTagBar
              people={people}
              selectedId={userId}
              includeAll
              onSelect={id => {
                setUserId(id);
                if (!id && (tab === "linkedin" || tab === "idle")) setTab("charts");
              }}
            />
          )}

          <div className="row" style={{ marginTop: 0 }}>
            <label className="field">
              Date
              <input
                type="date"
                aria-label="Date"
                value={date}
                min={trackingDay(Date.now() - 29 * 86400000)}
                max={trackingDay()}
                onChange={e => setDate(e.target.value)}
              />
            </label>
            <button type="button" onClick={() => setRefresh(n => n + 1)}>Refresh</button>
          </div>

          <div className="tabs" role="group" aria-label="Analytics view">
            <button type="button" aria-pressed={tab === "charts"} onClick={() => setTab("charts")}>Sites &amp; Daily Detail</button>
            <button type="button" aria-pressed={tab === "tasks"} onClick={() => setTab("tasks")}>Task Analytics</button>
            {(userId || !canAll) && (
              <>
                <button type="button" aria-pressed={tab === "linkedin"} onClick={() => setTab("linkedin")}>LinkedIn &amp; Projects</button>
                <button type="button" aria-pressed={tab === "idle"} onClick={() => setTab("idle")}>Idle &amp; Breaks</button>
              </>
            )}
            {canAll && <button type="button" aria-pressed={tab === "team"} onClick={() => setTab("team")}>Team Matrix</button>}
          </div>

          {(userId || !canAll) && tab !== "team" && (
            <DailyTimelineBar date={date} userId={canAll ? userId : selfId} refreshed={refresh} />
          )}

          {tab === "team" && canAll ? (
            <Team refreshed={refresh} onPick={id => { setUserId(id); setTab("charts"); }} />
          ) : tab === "tasks" ? (
            <Tasks date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
          ) : tab === "linkedin" ? (
            <Linkedin date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
          ) : tab === "idle" ? (
            <IdleAnalysis date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
          ) : canAll && !userId ? (
            <GroupView date={date} refreshed={refresh} span={span} onSpan={setSpan} onPick={id => setUserId(id)} />
          ) : (
            <Analytics date={date} userId={canAll ? userId : selfId} refreshed={refresh} span={span} onSpan={setSpan} />
          )}
        </>
      )}
    </>
  );
}
