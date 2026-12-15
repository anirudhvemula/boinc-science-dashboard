import { useMemo, useState } from "react";
import { PageIntro } from "../components/Shared";
import { type deadlines, type HealthAlert, summarize } from "../lib/monitor";
import { formatDuration } from "../lib/format";
import type { ContributionHistory, DashboardSnapshot } from "../types";
import "./monitor.css";

const number = (v:number) => v.toLocaleString(undefined,{maximumFractionDigits:3});
export function HealthCenter({snapshot, alerts, error, rows, dismiss}: {
  snapshot: DashboardSnapshot | null;
  alerts: HealthAlert[];
  error: string | null;
  rows: ReturnType<typeof deadlines>;
  dismiss: (id: string) => void;
}) {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="LIVE MONITORING" title="BOINC Health Center" />
    <section className="monitor" aria-live="polite">
      <h2>{alerts.length ? "Needs attention" : snapshot ? "No active alerts" : "Waiting for BOINC"}</h2>
      {alerts.map(a => <p className="warning" key={a.id}>
        <strong>{a.severity === "error" ? "Error" : "Warning"}</strong> · {a.message}{" "}
        {a.id !== "rpc" && a.id !== "rpc-recent" && <button className="secondary-button" onClick={() => dismiss(a.id)}>Dismiss</button>}
      </p>)}
      {error && <p>{error}</p>}
      <p>Checks for repeated connection failures, missing NVIDIA readings, suspended work and unchanged progress. Some applications report progress infrequently.</p>
    </section>
    <section className="monitor"><h2>Deadline Monitor</h2>
      <p>Due soon means within 24 hours. Tight means under one hour of spare time. Estimates schedule known durations by deadline across reported logical CPUs and GPUs. BOINC limits, unknown durations, transfers and pauses may delay completion.</p>
      {error ? <p>Estimates paused until BOINC reconnects.</p> : rows.length ?
      <div className="monitor-scroll"><table><thead><tr><th>Project / task</th><th>Status</th><th>Due locally</th><th>Time spare</th><th>Risk</th></tr></thead>
        <tbody>{rows.map(({task,margin,risk})=><tr key={task.id}><td>{task.projectName}<small>{task.name}</small></td><td>{task.status}</td>
          <td>{new Date(task.deadline! * 1000).toLocaleString()}</td>
          <td>{margin === null ? "No ETA" : (margin < 0 ? "−" : "") + (Math.abs(margin)<60 ? "<1m" : formatDuration(Math.abs(margin)))}</td>
          <td className={["Overdue","Likely late","Tight","Due soon"].includes(risk) ? "warning" : ""}>{risk}</td></tr>)}</tbody></table></div>
      : <p>No outstanding tasks with known deadlines.</p>}
    </section>
  </div>;
}

export function Insights({history}:{history:ContributionHistory}) {
  const [weekly,setWeekly] = useState(false);
  const [watts,setWatts] = useState("");
  const {hours,count,credit,periods,projects} = useMemo(()=>summarize(history,weekly),[history,weekly]);
  const max = periods.reduce((m,[,n])=>Math.max(n,m),1);
  return <div className="insight-grid">
    <section className="monitor"><h2>Hardware Efficiency</h2>
      <div className="rates"><span><b>{number(hours)}</b>Active hours</span><span><b>{hours ? number(count/hours) : "—"}</b>Tasks / h</span><span><b>{hours && credit != null ? number(credit/hours) : "—"}</b>Host credit / h</span></div>
      <label>Estimated active power <input type="number" min="0" placeholder="Watts" value={watts} onChange={e=>setWatts(e.target.value)}/></label>
      {+watts > 0 && hours > 0 && <p>Estimated energy · {number(hours * +watts/1000)} kWh</p>}
      <p>Results cover retained history. Credit change starts with the latest endpoint switch or credit reset.</p>
    </section>
    <section className="monitor"><header><h2>Contribution Timeline</h2>
      <div className="range-tabs">{["Daily","Weekly"].map((label,i)=><button key={label} aria-pressed={weekly===!!i} className={weekly===!!i?"selected":""} onClick={()=>setWeekly(!!i)}>{label}</button>)}</div></header>
      <p>Recorded completions · {weekly?"week starting Monday":"local calendar day"}</p>
      <div className="periods">{periods.length ? periods.map(([at,n])=><div key={at}><span>{new Date(at).toLocaleDateString()}</span><i style={{width:n/max*100+"%"}}/><strong>{n}</strong></div>) : "Waiting for local history"}</div>
    </section>
    <section className="monitor projects"><h2>Project Insights</h2>
      <p>All retained history · host credit change between first and latest readings.</p>
      {projects.length ? <div className="monitor-scroll"><table><thead><tr><th>Project</th><th>Completed</th><th>Host credit</th><th>Change</th></tr></thead>
      <tbody>{projects.map(([key,r])=><tr key={key}><td>{r.name}</td><td>{r.count}</td><td>{r.last == null ? "—" : number(r.last)}</td><td>{r.delta != null ? number(r.delta) : "—"}</td></tr>)}</tbody></table></div> : "Waiting for project data"}
    </section>
  </div>;
}
