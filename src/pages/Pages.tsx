import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type { BoincTask, ContributionHistory, DashboardSnapshot } from "../types";
import { isActiveStatus } from "../history";
import { getProjectScience, projectColor } from "../science";
import { formatBytes, formatCredit, formatDateTime, formatFlops, formatPercent, suspendReasonLabel } from "../lib/format";
import { calculateProjection, makeStatisticsSeries, type ContributionMeasure } from "../lib/statistics";
import { getAchievements } from "../lib/achievements";
import { ContributionChart, ExternalLink, LockIcon, MetricCard, OrbitIcon, PageIntro, ProjectIcon } from "../components/Shared";
import { ConnectionAlert, DisconnectedPanel, EmptyFilter, NoTasks, ProjectStatusGrid, TaskCard, TaskToolbar, taskGroup, taskGroupLabel } from "../components/TaskComponents";
type DashboardPageProps = {
  snapshot: DashboardSnapshot | null;
  error: string | null;
  loading: boolean;
  lastUpdated: Date | null;
  tasks: BoincTask[];
  runningCount: number;
  readyCount: number;
  projectFilter: string;
  statusFilter: string;
  sortBy: string;
  onProjectFilter: (value: string) => void;
  onStatusFilter: (value: string) => void;
  onSortBy: (value: string) => void;
  onSettings: () => void;
  onExperiments: () => void;
  onRetry: () => void;
};

export function DashboardPage(props: DashboardPageProps) {
  const { snapshot, error, loading, lastUpdated, tasks, runningCount, readyCount } = props;
  return (
    <div className="page-wrap">
      {error && <ConnectionAlert message={error} onRetry={props.onRetry} onSettings={props.onSettings} />}

      <section className="dashboard-overview" aria-label="Current BOINC activity">
        <svg className="compute-wave-background" viewBox="0 0 1600 220" preserveAspectRatio="none" aria-hidden="true">
          <g className="compute-wave-layer compute-wave-layer-a" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path className="compute-wave-cyan" d="M0 46 C150 12 240 82 400 50 S650 16 800 48 S1080 83 1240 47 S1460 14 1600 40" />
            <path className="compute-wave-amber" d="M0 95 C160 124 240 72 410 96 S670 132 820 99 S1080 68 1250 96 S1460 126 1600 92" />
            <path className="compute-wave-cyan" d="M0 158 C170 126 260 183 430 156 S690 126 850 159 S1110 192 1280 156 S1470 130 1600 155" />
          </g>
          <g className="compute-wave-layer compute-wave-layer-b" fill="none" stroke="currentColor" strokeWidth="1">
            <path className="compute-wave-muted" d="M0 70 C190 46 280 103 460 73 S720 48 890 76 S1140 104 1320 72 S1500 51 1600 68" />
            <path className="compute-wave-cyan" d="M0 187 C170 166 270 207 440 186 S700 164 870 189 S1140 211 1310 185 S1500 167 1600 185" />
          </g>
        </svg>
        <div className="metrics-grid">
          <MetricCard label="PROJECTS ATTACHED" value={snapshot ? String(snapshot.projects.length) : "—"} detail="Projects attached to this client" icon="projects" tone="cyan" />
          <MetricCard label="RUNNING TASKS" value={snapshot ? String(runningCount) : "—"} detail="Currently executing on this host" icon="running" tone="green" />
          <MetricCard label="READY TO START" value={snapshot ? String(readyCount) : "—"} detail="Queued or waiting for BOINC" icon="waiting" tone="violet" />
          <MetricCard label="BOINC CLIENT" value={snapshot?.clientVersion ? `v${snapshot.clientVersion}` : snapshot ? "Connected" : "Offline"} detail={snapshot ? `Read-only · ${snapshot.endpoint}` : "Local client status"} icon="client" tone={snapshot ? "green" : "muted"} />
        </div>
      </section>

      <div className="section-heading-row">
        <div><div className="eyebrow small"><span className="eyebrow-line" /> LIVE WORKLOAD</div><h2>Current BOINC tasks</h2></div>
        <div className="section-meta">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Awaiting first refresh"}<span className={`meta-dot ${snapshot ? "online" : ""}`} /></div>
      </div>

      {snapshot && snapshot.tasks.length > 0 ? <>
        <TaskToolbar snapshot={snapshot} projectFilter={props.projectFilter} statusFilter={props.statusFilter} sortBy={props.sortBy} onProjectFilter={props.onProjectFilter} onStatusFilter={props.onStatusFilter} onSortBy={props.onSortBy} />
        {tasks.length ? <div className="task-list">
          {tasks.slice(0, 6).map((task, index, shown) => <div className="task-group-item" key={task.id}>
            {(index === 0 || taskGroup(task) !== taskGroup(shown[index - 1])) && <h3 className="task-group-heading">{taskGroupLabel(taskGroup(task))}</h3>}
            <TaskCard task={task} index={index} />
          </div>)}
        </div> : <div className="task-list"><EmptyFilter /></div>}
        {snapshot.tasks.length > 6 && <button className="view-all-button" onClick={props.onExperiments}>View all {snapshot.tasks.length} tasks <span>→</span></button>}
      </> : snapshot ? <NoTasks /> : <DisconnectedPanel loading={loading} onRetry={props.onRetry} onSettings={props.onSettings} />}

      <footer className="page-footer"><span>YOUR COMPUTER. THEIR RESEARCH. OUR FUTURE.</span><span>SCIENCE, SHARED.</span></footer>
    </div>
  );
}

export function ExperimentsPage({ snapshot, error, loading, tasks, projectFilter, statusFilter, sortBy, onProjectFilter, onStatusFilter, onSortBy, onRetry }: {
  snapshot: DashboardSnapshot | null; error: string | null; loading: boolean; tasks: BoincTask[]; projectFilter: string; statusFilter: string; sortBy: string;
  onProjectFilter: (value: string) => void; onStatusFilter: (value: string) => void; onSortBy: (value: string) => void; onRetry: () => void;
}) {
  const [visibleTaskCount, setVisibleTaskCount] = useState(50);
  const activeTaskCount = snapshot?.tasks.filter((task) => isActiveStatus(task.status)).length ?? 0;
  const runningTaskCount = snapshot?.tasks.filter((task) => task.status === "Running").length ?? 0;
  useEffect(() => { setVisibleTaskCount(50); }, [projectFilter, statusFilter, sortBy]);
  return <div className="page-wrap inner-page">
    <section className="mission-banner" aria-label="Live volunteer computing mission status">
      <div className="mission-copy">
        <div className="eyebrow"><span className="eyebrow-line" /> RESEARCH MISSION CONTROL <span className="mission-code">/ VCOMP-01</span></div>
        <h1>Experiments <em>in motion.</em></h1>
        <p>Live BOINC workload with project science context, sourced from the teams running each experiment.</p>
        <div className="mission-readouts"><span><i className={`meta-dot ${snapshot && !error ? "online" : ""}`} />{snapshot ? error ? "LAST CLIENT UPDATE" : "LIVE CLIENT LINK" : "CLIENT OFFLINE"}</span><span>{snapshot?.projects.length ?? 0} PROJECTS</span><span>{snapshot?.clientStatus?.taskSuspendReason ? `COMPUTATION PAUSED · ${suspendReasonLabel(snapshot.clientStatus.taskSuspendReason)}` : `${activeTaskCount} ACTIVE TASKS · ${runningTaskCount} RUNNING`}</span></div>
      </div>
      <div className="mission-visual" aria-hidden="true"><div className="mission-gridlines" /><div className="mission-orbit mission-orbit-outer" /><div className="mission-orbit mission-orbit-mid" /><div className="mission-orbit mission-orbit-inner" /><div className="mission-core"><OrbitIcon /></div><i className="mission-satellite satellite-a" /><i className="mission-satellite satellite-b" /><span className="mission-visual-label">VOLUNTEER<br />COMPUTE ARRAY</span></div>
      <div className="mission-edge-label">LOCAL RPC · READ ONLY</div>
    </section>
    {error && <ConnectionAlert message={error} onRetry={onRetry} />}
    {snapshot ? <>
      <ProjectStatusGrid snapshot={snapshot} />
      <TaskToolbar snapshot={snapshot} projectFilter={projectFilter} statusFilter={statusFilter} sortBy={sortBy} onProjectFilter={onProjectFilter} onStatusFilter={onStatusFilter} onSortBy={onSortBy} />
      <div className="task-list full-task-list">{tasks.length ? tasks.slice(0, visibleTaskCount).map((task, index) => <TaskCard key={task.id} task={task} index={index} />) : <EmptyFilter />}</div>
      {tasks.length > visibleTaskCount && <button className="view-all-button" onClick={() => setVisibleTaskCount((count) => count + 50)}>Load 50 more tasks <span>↓</span><small>Showing {visibleTaskCount} of {tasks.length}</small></button>}
      <div className="data-provenance"><span className="provenance-icon"><LockIcon /></span><div><strong>Live data from BOINC</strong><span>Task names, status, progress, deadlines and time estimates come from the local client. Credit values come from BOINC project status. Local completion events are recorded when a task is seen ready to report or in BOINC’s recent reported-results feed.</span></div></div>
    </> : <DisconnectedPanel loading={loading} onRetry={onRetry} />}
  </div>;
}

export function ImpactPage({ snapshot, history, message, onExport, onImport, onStatistics }: { snapshot: DashboardSnapshot | null; history: ContributionHistory; message: string | null; onExport: () => void; onImport: (file: File) => void; onStatistics: () => void }) {
  const latestHistorySnapshot = history.snapshots.at(-1);
  const getCreditTotal = (projects: DashboardSnapshot["projects"], field: "hostTotalCredit" | "userTotalCredit") => {
    const values = projects.map((project) => project[field]).filter((value): value is number => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  };
  const liveHostCredit = snapshot ? getCreditTotal(snapshot.projects, "hostTotalCredit") : null;
  const liveUserCredit = snapshot ? getCreditTotal(snapshot.projects, "userTotalCredit") : null;
  const hostCredit = liveHostCredit ?? getCreditTotal(latestHistorySnapshot?.projects ?? [], "hostTotalCredit");
  const userCredit = liveUserCredit ?? getCreditTotal(latestHistorySnapshot?.projects ?? [], "userTotalCredit");
  const creditDetail = (liveValue: number | null, scope: "host" | "account") => liveValue !== null ? `Live BOINC value · ${scope === "host" ? "this host" : "all account hosts"}` : latestHistorySnapshot ? `Last local snapshot · ${formatDateTime(latestHistorySnapshot.capturedAt)}` : "No credit value reported by BOINC yet";
  const achievements = getAchievements(history);
  const unlockedAchievements = achievements.filter((achievement) => achievement.unlockedAt !== null).length;
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="LOCAL CONTRIBUTION RECORD" title="My impact" />
    <div className="impact-note"><span className="impact-note-icon">✳</span><div><strong>Contribution records are not discovery claims.</strong><p>Completion events mean BOINC showed a task ready to report or recently reported. This does not, by itself, establish a scientific result or discovery.</p></div></div>
    <div className="metrics-grid impact-metrics">
      <MetricCard label="COMPLETED TASK RESULTS" value={history.trackingStartedAt ? history.completions.length.toLocaleString() : "—"} detail="Locally observed result completions" icon="waiting" tone="violet" />
      <MetricCard label="HOST CREDIT" value={hostCredit === null ? "—" : formatCredit(hostCredit)} detail={creditDetail(liveHostCredit, "host")} icon="projects" tone="cyan" />
      <MetricCard label="ACCOUNT CREDIT" value={userCredit === null ? "—" : formatCredit(userCredit)} detail={creditDetail(liveUserCredit, "account")} icon="projects" tone="green" />
      <MetricCard label="TRACKING SINCE" value={history.trackingStartedAt ? formatDateTime(history.trackingStartedAt) : "Waiting"} detail={history.trackingStartedAt ? "Local history start date" : "Begins after the first successful client read"} icon="client" tone="muted" />
    </div>
    <section className="achievement-panel">
      <div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> CONTRIBUTION MILESTONES</div><h2>Achievements</h2></div><span className="section-meta">{unlockedAchievements} of {achievements.length} unlocked</span></div>
      <div className="achievement-grid">{achievements.map((achievement) => <article className={`achievement-card ${achievement.unlockedAt ? "unlocked" : "locked"}`} key={achievement.id}>
        <span className="achievement-mark">{achievement.unlockedAt ? "✦" : "·"}</span><div><strong>{achievement.title}</strong><p>{achievement.description}</p><div className="achievement-progress"><span style={{ width: `${achievement.progress / achievement.target * 100}%` }} /></div><small>{achievement.unlockedAt ? `Unlocked ${formatDateTime(achievement.unlockedAt)}` : `${achievement.progress.toLocaleString()} / ${achievement.target.toLocaleString()}`}</small></div>
      </article>)}</div>
    </section>
    <section className="history-panel">
      <div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> LOCAL HISTORY</div><h2>Contribution record</h2></div><span className="section-meta">{history.snapshots.length} snapshots · {history.completions.length} events</span><button className="text-button" onClick={onStatistics}>Open statistics <span>→</span></button></div>
      <div className="history-summary"><span className="history-dot" /><div><strong>{history.trackingStartedAt ? `Tracking began ${formatDateTime(history.trackingStartedAt)}` : "Tracking has not started"}</strong><p>{history.trackingStartedAt ? "Snapshots and completion events are stored on this device. Only values seen after tracking begins can be counted." : "Connect the BOINC client to start recording dated snapshots. Earlier contribution totals are not available from the live task list."}</p></div></div>
      <p className="credit-scope-note">Host credit is reported for this BOINC host. Account credit covers the project account across its hosts; it is not attributed to this computer alone.</p>
      <p className="credit-scope-note">BOINC exposes recently reported results for about an hour. If this app is quit longer than that, some completion events may no longer be available.</p>
      <div className="history-actions"><button className="primary-button" onClick={onExport}>Save history to file</button><label className="secondary-button file-button">Load and merge history<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImport(file); event.currentTarget.value = ""; }} /></label><span className="history-file-hint">JSON file · imported entries merge by date and task</span></div>
      {message && <div className="history-message" role="status">{message}</div>}
    </section>
    <section className="activity-panel">
      <div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> RECENT ACTIVITY</div><h2>Observed completions</h2></div><span className="section-meta">{history.completions.length} recorded</span></div>
      {history.completions.length ? <div className="activity-list">{[...history.completions].reverse().slice(0, 8).map((event) => { const eventDate = event.completedAt ?? event.observedAt; return <article className="activity-row" key={event.id}><span className="activity-marker" /><div><strong>{event.taskName}</strong><span>{event.projectName} · {event.completedAt ? "BOINC completion time" : "Observed ready to report"}</span></div><time dateTime={eventDate}>{formatDateTime(eventDate)}</time></article>; })}</div> : <div className="quiet-panel compact"><div className="quiet-panel-symbol">⌁</div><div><h3>No completion events observed yet</h3><p>Events are recorded when a task becomes ready to report or appears in BOINC’s recent reported-results feed. Tasks already complete before tracking begins are not counted retroactively.</p></div></div>}
    </section>
  </div>;
}

export function StatisticsPage({ history }: { history: ContributionHistory }) {
  const [range, setRange] = useState<"week" | "month" | "all">("month");
  const [measure, setMeasure] = useState<ContributionMeasure>("hostCredit");
  const [showProjection, setShowProjection] = useState(false);
  const timeline = useMemo(() => makeStatisticsSeries(history, range, measure), [history, range, measure]);
  const projection = useMemo(() => calculateProjection(history, measure), [history, measure]);
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="RECORDED DATA" title="Statistics" />
    <section className="chart-panel">
      <div className="chart-heading"><div><div className="eyebrow small"><span className="eyebrow-line" /> PROJECT COMPARISON</div><h2>{measureLabel(measure)}</h2><p>{measure === "hostCredit" ? "Cumulative credit attributed to this BOINC host, saved from live client reports." : measure === "accountCredit" ? "Cumulative project account credit across hosts, saved from live client reports." : "Cumulative task-result completion events observed and recorded on this device."}</p></div>
        <div className="chart-controls"><label className="visually-hidden" htmlFor="stat-measure">Contribution measure</label><select id="stat-measure" value={measure} onChange={(event) => setMeasure(event.target.value as ContributionMeasure)}><option value="hostCredit">Host credits</option><option value="accountCredit">Account credits</option><option value="units">Completed task results</option></select><div className="range-tabs" aria-label="Chart time range">{(["week", "month", "all"] as const).map((value) => <button className={range === value ? "selected" : ""} key={value} onClick={() => setRange(value)}>{value === "week" ? "Week" : value === "month" ? "Month" : "All time"}</button>)}</div></div>
      </div>
      {timeline.series.length ? <>
        <ContributionChart series={timeline.series} dates={timeline.dates} />
        <div className="chart-legend">{timeline.series.map((series) => <span key={series.key}><i style={{ background: series.color }} />{series.name}</span>)}</div>
        <details className="chart-table-details"><summary>View latest values as a table</summary><div className="chart-table-scroll"><table><thead><tr><th>Project</th><th>Latest recorded value</th><th>Recorded</th></tr></thead><tbody>{timeline.series.map((series) => { const point = series.points.at(-1); return point ? <tr key={series.key}><td>{series.name}</td><td>{point.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}</td><td>{formatDateTime(new Date(point.at).toISOString())}</td></tr> : null; })}</tbody></table></div></details>
        <p className="chart-footnote">{measure === "units" ? "Source: local completion events observed since tracking began. Tasks already complete before the first snapshot are not included." : "Source: BOINC project status, sampled when this dashboard connected. Host credit and account credit are separate series; neither is a task-result count."}</p>
      </> : <div className="chart-empty"><span>⌁</span><strong>{history.trackingStartedAt ? "No recorded points for this measure yet" : "History begins with your first BOINC connection"}</strong><p>{measure === "units" ? "Completion points appear when a task reaches “Ready to report” or enters BOINC’s recently reported list." : "Credit points appear when the BOINC client reports project totals in a saved snapshot."}</p></div>}
    </section>
    <section className="projection-panel">
      <div className="projection-toggle"><div><div className="eyebrow small"><span className="eyebrow-line" /> OPTIONAL ESTIMATE</div><h2>30-day projection</h2></div><label className="switch-label"><input type="checkbox" checked={showProjection} onChange={(event) => setShowProjection(event.target.checked)} /><span>Show estimate</span></label></div>
      {showProjection && (projection ? <div className="projection-result"><strong>{projection.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} {measure === "units" ? "task results" : measure === "hostCredit" ? "host credits" : "account credits"}</strong><span>Estimated over the next 30 days from your recorded rate.</span><p>Assumption: a straight-line average based on {projection.days} days between recorded observations. This is an estimate, not a BOINC forecast; credit can vary or arrive later.</p></div> : <div className="projection-unavailable">A projection will appear after at least 7 days of history with two usable observations and a positive recorded increase.</div>)}
      {!showProjection && <p className="projection-help">Off by default. Uses only recorded history and requires at least 7 days of observations.</p>}
    </section>
    <div className="data-provenance"><span className="provenance-icon"><LockIcon /></span><div><strong>Source boundaries</strong><span>Live client values are read-only. History is stored locally. Projections extrapolate past rates. Task-result completions and credits are separate measures; neither is a measure of scientific discovery.</span></div></div>
  </div>;
}

export function SciencePage({ snapshot }: { snapshot: DashboardSnapshot | null }) {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="PROJECT DIRECTORY" title="Explore science" />
    {snapshot?.projects.length ? <div className="project-grid">{snapshot.projects.map((project) => {
      const details = getProjectScience(project.url, project.name);
      const applicationNames = [...new Set(snapshot.tasks.filter((task) => task.projectUrl === project.url && task.application).map((task) => task.application as string))];
      return <article className="project-card science-card" key={project.url} style={{ "--project-accent": projectColor(project.url) } as CSSProperties}>
        <div className="project-card-top"><span className="project-orbit" style={{ "--project-accent": projectColor(project.url) } as CSSProperties}><ProjectIcon projectUrl={project.url} projectName={project.name} /></span><span className="verified-label"><span /> {details ? "VERIFIED SOURCE" : "PROJECT LINK"}</span></div>
        <h3>{project.name}</h3>
        <p>{details?.summary ?? "BOINC reports this project as attached. A verified research summary is not available in this dashboard yet; use the project’s own site for current information."}</p>
        <div className="application-detail"><strong>Applications reported by BOINC</strong>{applicationNames.length ? applicationNames.map((application) => <div className="application-row" key={application}><span>{application}</span><p>{details?.applicationSummary(application) ?? "Application name as reported by BOINC. No verified application-specific description is available here."}</p></div>) : <span className="application-empty">No application name in the current task list.</span>}</div>
        <div className="science-links"><ExternalLink href={details?.scienceSourceUrl ?? project.url}>{details?.scienceSourceName ?? "Project homepage"}</ExternalLink>{details && <ExternalLink href={details.applicationSourceUrl}>{details.applicationSourceName}</ExternalLink>}{applicationNames.some((application) => /sixtrack/i.test(application)) && <ExternalLink href="https://lhcathome.web.cern.ch/projects/sixtrack">CERN · SixTrack application</ExternalLink>}</div>
      </article>;
    })}</div> : <div className="quiet-panel"><div className="quiet-panel-symbol">⌁</div><div><h3>Project context will appear here</h3><p>Connect BOINC to show attached projects. Only projects with matched, reviewed source information receive a science summary; other projects link to the homepage reported by BOINC.</p></div></div>}
    <div className="data-provenance science-provenance"><span className="provenance-icon"><LockIcon /></span><div><strong>Scientific descriptions are source linked</strong><span>Descriptions are curated from the linked project or institutional pages. For unmatched projects, the dashboard shows no inferred experiment details. The task monitor continues to use standard BOINC progress unless a project provides a verifiable measure.</span></div></div>
  </div>;
}

export function HardwarePage({ snapshot }: { snapshot: DashboardSnapshot | null }) {
  const host = snapshot?.hostInfo ?? null;
  const gpuPeak = host?.coprocessors.reduce((sum, device) => sum + (device.peakFlops ?? 0), 0) ?? 0;
  const telemetry = snapshot?.hardwareTelemetry ?? null;
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="RESOURCE MONITOR" title="Hardware" />
    <div className="metrics-grid impact-metrics">
      <MetricCard label="LOGICAL PROCESSORS" value={host?.cpuCount == null ? "—" : String(host.cpuCount)} detail={host?.cpuModel ?? "Reported by the BOINC client"} icon="client" tone="cyan" />
      <MetricCard label="INSTALLED MEMORY" value={host?.memoryBytes == null ? "—" : formatBytes(host.memoryBytes)} detail="BOINC host information" icon="projects" tone="green" />
      <MetricCard label="CPU PEAK" value={host?.cpuPeakFlops == null ? "—" : formatFlops(host.cpuPeakFlops)} detail="Client reported peak capability" icon="running" tone="violet" />
      <MetricCard label="COPROCESSOR PEAK" value={!host?.coprocessors.length || !gpuPeak ? "—" : formatFlops(gpuPeak)} detail={host?.coprocessors.map((device) => `${device.name}${device.count ? ` ×${device.count}` : ""}`).join(", ") || "No accelerator peak data reported"} icon="client" tone="green" />
      <MetricCard label="LIVE CPU LOAD" value={formatPercent(telemetry?.cpuUsagePercent)} detail={telemetry?.cpuUsagePercent == null ? "Waiting for system sample" : "Local system average"} icon="running" tone="cyan" />
      <MetricCard label="NVIDIA GPU LOAD" value={formatPercent(telemetry?.nvidiaGpuUsagePercent)} detail={telemetry?.nvidiaGpuUsagePercent == null ? "Requires a supported NVIDIA driver" : "Average across detected NVIDIA GPUs"} icon="client" tone="green" />
    </div>
    <div className="hardware-empty">
      <div className="eyebrow small"><span className="eyebrow-line" /> TELEMETRY SOURCES</div><h2>Live load alongside reported capability.</h2><p>CPU utilization is measured locally and sampled every two seconds. NVIDIA GPU utilization is read through NVML when a supported NVIDIA driver is available; other GPU vendors may show no live reading. BOINC peak FLOPS are capability estimates, not measured throughput. Temperature and power draw are not available.</p>
    </div>
  </div>;
}

export function CommunityPage() {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="VOLUNTEER NETWORK" title="Community" />
    <div className="community-hero"><div className="community-stars">✳　·　✦　·　✧　·　✳</div><h2>Many computers.<br /><em>One shared effort.</em></h2><p>Team rankings, contribution maps and global activity can add useful context once the local dashboard is stable.</p><span className="planned-badge">COMMUNITY FEATURES PLANNED</span></div>
  </div>;
}

function measureLabel(measure: ContributionMeasure) {
  return measure === "hostCredit" ? "BOINC host credit" : measure === "accountCredit" ? "BOINC account credit" : "Completed task results";
}

