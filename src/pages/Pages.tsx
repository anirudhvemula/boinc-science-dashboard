import { useControlRoom } from "../hooks/usePersistentState";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { cpuBenchmark, gpuEstimate, localDay } from "../lib/format";
import { Insights } from "./Monitoring";
import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type { BoincTask, ContributionHistory, DashboardSnapshot } from "../types";
import { isActiveStatus } from "../lib/status";
import { getProjectDiscipline, getProjectScience, projectColor } from "../science";
import { formatBytes, formatCredit, formatDateTime, formatFlops, formatPercent, runModeLabel, suspendReasonLabel } from "../lib/format";
import { calculateProjection, makeStatisticsSeries, type ContributionMeasure } from "../lib/statistics";
import { getAchievements, getProgression } from "../lib/achievements";
import { ContributionChart, ExternalLink, LockIcon, MetricCard, OrbitIcon, PageIntro, ProjectIcon } from "../components/Shared";
import { ConnectionAlert, DisconnectedPanel, EmptyFilter, NoTasks, ProjectStatusGrid, TaskCard, TaskToolbar, taskGroup, taskGroupLabel } from "../components/TaskComponents";
import { InstitutionGlobe } from "../components/Telemetry";
import { ScienceVisualizer } from "../components/ScienceVisualizers";
type DashboardPageProps = {
  snapshot: DashboardSnapshot | null;
  history: ContributionHistory;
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
  const [controlRoom, setControlRoom] = useControlRoom();
  const [showAllReady, setShowAllReady] = useState(false);
  const [showReported, setShowReported] = useState(false);
  const groupedTasks = useMemo(() => ({
    error: tasks.filter((task) => taskGroup(task) === "error"),
    running: tasks.filter((task) => taskGroup(task) === "running"),
    ready: tasks.filter((task) => taskGroup(task) === "ready"),
    reported: tasks.filter((task) => taskGroup(task) === "reported"),
  }), [tasks]);
  const gpuPaused = snapshot?.clientStatus?.gpuMode === 3;
  const cpuPaused = snapshot?.clientStatus?.taskMode === 3;
  return (
    <div className="page-wrap dashboard-page-wrap">
      {error && <ConnectionAlert message={error} onRetry={props.onRetry} onSettings={props.onSettings} />}

      {(gpuPaused || cpuPaused) && <div className="compute-paused-banner" role="status"><span className="paused-banner-mark">Ⅱ</span><div><strong>{gpuPaused && cpuPaused ? "CPU and GPU computing are suspended in BOINC Manager." : gpuPaused ? "GPU computing is suspended in BOINC Manager." : "CPU computing is suspended in BOINC Manager."}</strong><p>Tasks will resume when BOINC allows them to run. Your dashboard and local history tracking can continue in the background.</p></div></div>}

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
          <MetricCard label="PENDING" value={snapshot ? String(readyCount) : "—"} detail="Queued, transferring or paused" icon="waiting" tone="violet" />
          <MetricCard label="BOINC CLIENT" value={snapshot?.clientVersion ? `v${snapshot.clientVersion}` : snapshot ? "Connected" : "Offline"} detail={snapshot ? `Read-only · ${snapshot.endpoint}` : "Local client status"} icon="client" tone={snapshot ? "green" : "muted"} />
        </div>
      </section>

      <div className="section-heading-row">
        <div><div className="eyebrow small"><span className="eyebrow-line" /> LIVE WORKLOAD</div><h2>Current BOINC tasks</h2></div>
        <div className="dashboard-heading-actions"><button className={`control-room-toggle ${controlRoom ? "selected" : ""}`} aria-pressed={controlRoom} onClick={() => { setControlRoom(!controlRoom); }}>{controlRoom ? "Exit control room" : "Control room"}</button><div className="section-meta">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Awaiting first refresh"}<span className={`meta-dot ${snapshot ? "online" : ""}`} /></div></div>
      </div>

      {snapshot && snapshot.tasks.length > 0 ? <>
        <TaskToolbar snapshot={snapshot} projectFilter={props.projectFilter} statusFilter={props.statusFilter} sortBy={props.sortBy} onProjectFilter={props.onProjectFilter} onStatusFilter={props.onStatusFilter} onSortBy={props.onSortBy} />
        {controlRoom && snapshot ? <div className="task-list-scroll control-room-scroll" tabIndex={0} aria-label="Control room" role="region"><ControlRoomView snapshot={snapshot} tasks={tasks} history={props.history} /></div> : tasks.length ? <div className="task-list-scroll" aria-label="Scrollable BOINC task list">
          {groupedTasks.error.length > 0 && <section className="task-list-group"><h3 className="task-group-heading">Failed or aborted <span>{groupedTasks.error.length}</span></h3><div className="task-list">{groupedTasks.error.map((task,index) => <TaskCard key={task.id} task={task} index={index} />)}</div></section>}
          {groupedTasks.running.length > 0 && <section className="task-list-group"><h3 className="task-group-heading">Running <span>{groupedTasks.running.length}</span></h3><div className="task-list">{groupedTasks.running.map((task, index) => <TaskCard task={task} index={index} key={task.id} />)}</div></section>}
          {groupedTasks.ready.length > 0 && <section className="task-list-group"><h3 className="task-group-heading">Queued, transferring or paused <span>{groupedTasks.ready.length}</span></h3><div className="task-list">{groupedTasks.ready.slice(0, showAllReady ? undefined : 10).map((task, index) => <TaskCard task={task} index={index} key={task.id} />)}</div>{groupedTasks.ready.length > 10 && <button className="view-all-button inline-view-all" onClick={() => setShowAllReady((shown) => !shown)}>{showAllReady ? "Show first 10" : `Show all ${groupedTasks.ready.length}`} <span>{showAllReady ? "↑" : "↓"}</span></button>}</section>}
          {groupedTasks.reported.length > 0 && <section className={`task-list-group reported-group ${showReported ? "expanded" : ""}`}><button className="reported-group-toggle" aria-expanded={showReported} onClick={() => setShowReported((shown) => !shown)}><span>{showReported ? "▾" : "▸"} {taskGroupLabel("reported")}</span><b>{groupedTasks.reported.length}</b></button>{showReported && <div className="task-list">{groupedTasks.reported.map((task, index) => <TaskCard task={task} index={index} key={task.id} />)}</div>}</section>}
          {groupedTasks.error.length === 0 && groupedTasks.running.length === 0 && groupedTasks.ready.length === 0 && groupedTasks.reported.length === 0 && <EmptyFilter />}
          {snapshot.tasks.length > 6 && <button className="view-all-button" onClick={props.onExperiments}>Open experiments view <span>→</span></button>}
        </div> : <div className="task-list-scroll"><EmptyFilter /></div>}
      </> : snapshot ? <NoTasks /> : <DisconnectedPanel loading={loading} onRetry={props.onRetry} onSettings={props.onSettings} />}

    </div>
  );
}

function ControlRoomView({ snapshot, tasks, history }: { snapshot: DashboardSnapshot; tasks: BoincTask[]; history: ContributionHistory }) {
  const running = tasks.filter((task) => isActiveStatus(task.status));
  const failures = snapshot.tasks.filter(t => taskGroup(t) === "error").length;
  const notices = [
    ...(failures ? [failures + " failed or aborted. See Health Center."] : []),
    ...(snapshot.clientStatus?.taskMode === 3 ? ["CPU computing is suspended in BOINC Manager."] : []),
    ...(snapshot.clientStatus?.gpuMode === 3 ? ["GPU computing is suspended in BOINC Manager."] : []),
    ...(snapshot.clientStatus?.taskSuspendReason ? [`BOINC pause reason: ${suspendReasonLabel(snapshot.clientStatus.taskSuspendReason)}.`] : []),
  ];
  return <div className="control-room-grid">
    <section className="control-room-panel hardware-gauge-panel"><div className="control-panel-heading"><span>HARDWARE GAUGES</span><span>LOCAL TELEMETRY</span></div><div className="hardware-gauges"><HardwareGauge label="CPU LOAD" value={snapshot.hardwareTelemetry.cpuUsagePercent} tone="cyan" /><HardwareGauge label="NVIDIA GPU" value={snapshot.hardwareTelemetry.nvidiaGpuUsagePercent} tone="violet" /></div><div className="gauge-note">BOINC CPU mode · {runModeLabel(snapshot.clientStatus?.taskMode)}<br />BOINC GPU mode · {runModeLabel(snapshot.clientStatus?.gpuMode)}</div></section>
    <section className="control-room-panel active-work-panel"><div className="control-panel-heading"><span>ACTIVE TASKS</span><span>{running.length} RUNNING</span></div>{running.length ? <div className="control-room-task-list" tabIndex={0} aria-label="Running tasks" role="region">{running.map((task) => <div className="control-room-task" key={task.id}><i /><div><strong>{task.projectName}</strong><span title={task.name}>{task.name}</span></div><b>{task.progress === null ? "—" : `${Math.round(task.progress * 100)}%`}</b></div>)}</div> : <div className="control-room-empty">No task reports Running at this refresh.</div>}</section>
    <InstitutionGlobe tasks={tasks} />
    <section className="control-room-panel event-log-panel"><div className="control-panel-heading"><span>BOINC NOTICE / LOCAL EVENT LOG</span><span>{snapshot.clientStatus ? "CLIENT STATUS" : "NO STATUS"}</span></div><div className="notice-lines">{notices.length ? notices.map((notice) => <p className="notice-warning" key={notice}><i />{notice}</p>) : <p className="notice-ok"><i />BOINC reports CPU {runModeLabel(snapshot.clientStatus?.taskMode)} · GPU {runModeLabel(snapshot.clientStatus?.gpuMode)}.</p>}</div>{history.completions.length ? <div className="event-log-list">{[...history.completions.slice(-3)].reverse().map((event) => <div key={event.id}><time>{formatDateTime(event.completedAt ?? event.observedAt)}</time><span>{event.projectName} · result observed</span></div>)}</div> : <div className="control-room-empty">No local completion events recorded yet.</div>}<small>BOINC event messages are not exposed by the current read-only RPC feed.</small></section>
  </div>;
}

function HardwareGauge({ label, value, tone }: { label: string; value: number | null; tone: "cyan" | "violet" }) {
  const numeric = value === null || !Number.isFinite(value) ? null : Math.max(0, Math.min(100, value));
  return <div className={`hardware-gauge ${tone}`}><div className="gauge-top"><span>{label}</span><strong>{formatPercent(numeric)}</strong></div><div className="gauge-track"><i style={{ width: `${numeric ?? 0}%` }} /></div><div className="gauge-scale"><span>0</span><span>50</span><span>100</span></div></div>;
}

export function ExperimentsPage({ snapshot, error, loading, tasks, projectFilter, statusFilter, sortBy, onProjectFilter, onStatusFilter, onSortBy, onRetry }: {
  snapshot: DashboardSnapshot | null; error: string | null; loading: boolean; tasks: BoincTask[]; projectFilter: string; statusFilter: string; sortBy: string;
  onProjectFilter: (value: string) => void; onStatusFilter: (value: string) => void; onSortBy: (value: string) => void; onRetry: () => void;
}) {
  const [visibleTaskCount, setVisibleTaskCount] = useState(50);
  const activeTaskCount = snapshot?.tasks.filter((task) => isActiveStatus(task.status)).length ?? 0;
  const runningTaskCount = snapshot?.tasks.filter((task) => task.status === "Running").length ?? 0;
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

export function ImpactPage({ snapshot, history, message, numberFormat = "system", onExport, onImport, onStatistics }: { snapshot: DashboardSnapshot | null; history: ContributionHistory; message: string | null; numberFormat?: string; onExport: () => void; onImport: (file: File) => void; onStatistics: () => void }) {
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
  const achievements = useMemo(() => getAchievements(history), [history]);
  const progression = useMemo(() => getProgression(history), [history]);
  const unlockedAchievements = achievements.filter((achievement) => achievement.unlockedAt !== null).length;
  const currentMonth = localDay(new Date()).slice(0, 7);
  const monthEvents = useMemo(() => history.completions.filter(event => localDay(event.completedAt ?? event.observedAt).slice(0, 7) === currentMonth), [history, currentMonth]);
  const monthDisciplines = new Set(monthEvents.map((event) => getProjectDiscipline(event.projectUrl, event.projectName, event.taskName)).filter((value): value is string => value !== null));
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="LOCAL CONTRIBUTION RECORD" title="My impact" />
    <div className="impact-note"><span className="impact-note-icon">✳</span><div><strong>Contribution records are not discovery claims.</strong><p>Completion events mean BOINC showed a task ready to report or recently reported. This does not, by itself, establish a scientific result or discovery.</p></div></div>
    <div className="metrics-grid impact-metrics">
      <MetricCard label="COMPLETED TASK RESULTS" value={history.trackingStartedAt ? history.completions.length.toLocaleString() : "—"} detail="Locally observed result completions" icon="waiting" tone="violet" />
      <MetricCard label="HOST CREDIT" value={hostCredit === null ? "—" : formatCredit(hostCredit, numberFormat)} detail={creditDetail(liveHostCredit, "host")} icon="projects" tone="cyan" />
      <MetricCard label="ACCOUNT CREDIT" value={userCredit === null ? "—" : formatCredit(userCredit, numberFormat)} detail={creditDetail(liveUserCredit, "account")} icon="projects" tone="green" />
      <MetricCard label="TRACKING SINCE" value={history.trackingStartedAt ? formatDateTime(history.trackingStartedAt) : "Waiting"} detail={history.trackingStartedAt ? "Local history start date" : "Begins after the first successful client read"} icon="client" tone="muted" />
    </div>
    <section className="progression-panel">
      <div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> BREADTH & CONSISTENCY</div><h2>Progression rank</h2></div><span className="rank-score">SCORE {progression.score}</span></div>
      <div className="rank-current"><span className="rank-emblem">✦</span><div><small>CURRENT RANK</small><strong>{progression.rank}</strong></div><div className="rank-next">{progression.nextRank ? `Next · ${progression.nextRank}` : "Top rank reached"}</div></div>
      <div className="rank-progress"><span style={{ width: `${progression.progress}%` }} /></div>
      <div className="rank-metrics"><span><b>{progression.disciplineCount}</b> disciplines supported</span><span><b>{progression.activeDays}</b> active days observed</span><small>Rank reflects research breadth and active days, not GPU hours or time spent idling.</small></div>
      <div className="discipline-badges">{progression.badges.map((badge) => <article className={`discipline-badge ${badge.unlocked ? "unlocked" : ""}`} key={badge.id}><span>{badge.unlocked ? "✦" : "·"}</span><div><strong>{badge.title}</strong><small>{badge.description}</small></div></article>)}</div>
      <div className="personal-records"><div><small>WIDEST DAY</small><strong>{progression.broadestDay ? `${progression.broadestDay.count} disciplines` : "No record yet"}</strong><span>{progression.broadestDay ? `${progression.broadestDay.date} · ${progression.broadestDay.disciplines.join(", ")}` : "Observed completed results can set this record."}</span></div><div><small>FIRST GPU RESULT</small><strong>{progression.firstGpuResult ? progression.firstGpuResult.projectName : "Not observed yet"}</strong><span>{progression.firstGpuResult ? `Recorded ${formatDateTime(progression.firstGpuResult.completedAt ?? progression.firstGpuResult.observedAt)}` : "Recorded when BOINC reports a completed GPU task."}</span></div></div>
    </section>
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
      <div className="history-actions"><button className="primary-button" onClick={onExport}>Save history to file</button><button className="secondary-button" onClick={() => exportImpactCard(monthEvents.length, monthDisciplines.size)}>Export impact card PNG</button><label className="secondary-button file-button">Load and merge history<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImport(file); event.currentTarget.value = ""; }} /></label><span className="history-file-hint">Local JSON history and shareable monthly summary</span></div>
      {message && <div className="history-message" role="status">{message}</div>}
    </section>
    <section className="activity-panel">
      <div className="section-heading-row"><div><div className="eyebrow small"><span className="eyebrow-line" /> RECENT ACTIVITY</div><h2>Observed completions</h2></div><span className="section-meta">{history.completions.length} recorded</span></div>
      {history.completions.length ? <div className="activity-list">{[...history.completions.slice(-8)].reverse().map((event) => { const eventDate = event.completedAt ?? event.observedAt; return <article className="activity-row" key={event.id}><span className="activity-marker" /><div><strong>{event.taskName}</strong><span>{event.projectName} · {event.completedAt ? "BOINC completion time" : "Observed ready to report"}</span></div><time dateTime={eventDate}>{formatDateTime(eventDate)}</time></article>; })}</div> : <div className="quiet-panel compact"><div className="quiet-panel-symbol">⌁</div><div><h3>No completion events observed yet</h3><p>Events are recorded when a task becomes ready to report or appears in BOINC’s recent reported-results feed. Tasks already complete before tracking begins are not counted retroactively.</p></div></div>}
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
    <Insights history={history} />
    <section className="chart-panel">
      <div className="chart-heading"><div><div className="eyebrow small"><span className="eyebrow-line" /> PROJECT COMPARISON</div><h2>{measureLabel(measure)}</h2><p>{measure === "hostCredit" ? "Cumulative credit attributed to this BOINC host, saved from live client reports." : measure === "accountCredit" ? "Cumulative project account credit across hosts, saved from live client reports." : "Cumulative task-result completion events observed and recorded on this device."}</p></div>
        <div className="chart-controls"><label className="visually-hidden" htmlFor="stat-measure">Contribution measure</label><select id="stat-measure" value={measure} onChange={(event) => setMeasure(event.target.value as ContributionMeasure)}><option value="hostCredit">Host credits</option><option value="accountCredit">Account credits</option><option value="units">Completed task results</option></select><div className="range-tabs" aria-label="Chart time range">{(["week", "month", "all"] as const).map((value) => <button className={range === value ? "selected" : ""} key={value} onClick={() => setRange(value)}>{value === "week" ? "Week" : value === "month" ? "Month" : "All time"}</button>)}</div></div>
      </div>
      {timeline.series.length ? <>
        {timeline.series.map(item => <article className="solo-chart" key={item.key}>
          <h3 style={{color: item.color}}>{item.name} · {item.points.at(-1)?.value.toLocaleString()}</h3>
          <ContributionChart series={[item]} dates={timeline.dates} />
        </article>)}
        <details className="chart-table-details"><summary>View latest values as a table</summary><div className="chart-table-scroll"><table><thead><tr><th>Project</th><th>Latest recorded value</th><th>Recorded</th></tr></thead><tbody>{timeline.series.map((series) => { const point = series.points.at(-1); return point ? <tr key={series.key}><td>{series.name}</td><td>{point.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}</td><td>{formatDateTime(new Date(point.at).toISOString())}</td></tr> : null; })}</tbody></table></div></details>
        <p className="chart-footnote">{measure === "units" ? "Source: local completion events observed since tracking began. Tasks already complete before the first snapshot are not included." : "Source: BOINC project status, sampled when this dashboard connected. Host credit and account credit are separate series; neither is a task-result count."}</p>
      </> : <div className="chart-empty"><span>⌁</span><strong>{history.trackingStartedAt ? "No recorded points for this measure yet" : "History begins with your first BOINC connection"}</strong><p>{measure === "units" ? "Completion points appear when a task reaches “Ready to report” or enters BOINC’s recently reported list." : "Credit points appear when the BOINC client reports project totals in a saved snapshot."}</p></div>}
    </section>
    <section className="projection-panel">
      <div className="projection-toggle"><div><div className="eyebrow small"><span className="eyebrow-line" /> OPTIONAL ESTIMATE</div><h2>30-day projection</h2></div><label className="switch-label"><input type="checkbox" checked={showProjection} onChange={(event) => setShowProjection(event.target.checked)} /><span>Show estimate</span></label></div>
      {showProjection && (projection ? <div className="projection-result"><strong>{projection.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} {measure === "units" ? "task results" : measure === "hostCredit" ? "host credits" : "account credits"}</strong><span>Estimated over the next 30 days from your recorded rate.</span><p>Uses {projection.days} days of observations ending at your latest snapshot, up to 30 days. Delayed credit can affect this estimate.</p></div> : <div className="projection-unavailable">A projection will appear after at least 7 days of history with two usable observations and a positive recorded increase.</div>)}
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
      return <article className="project-card science-card" key={project.url} style={{ "--project-accent": projectColor(project.url, project.name) } as CSSProperties}>
        <div className="project-card-top"><span className="project-orbit" style={{ "--project-accent": projectColor(project.url, project.name) } as CSSProperties}><ProjectIcon projectUrl={project.url} projectName={project.name} /></span><span className="verified-label"><span /> {details ? "VERIFIED SOURCE" : "PROJECT LINK"}</span></div>
        <h3>{project.name}</h3>
        <p>{details?.summary ?? "BOINC reports this project as attached. A verified research summary is not available in this dashboard yet; use the project’s own site for current information."}</p>
        <ScienceVisualizer projectUrl={project.url} projectName={project.name} applications={applicationNames} />
        <div className="application-detail"><strong>Applications reported by BOINC</strong>{applicationNames.length ? applicationNames.map((application) => <div className="application-row" key={application}><span>{application}</span><p>{details?.applicationSummary(application) ?? "Application name as reported by BOINC. No verified application-specific description is available here."}</p></div>) : <span className="application-empty">No application name in the current task list.</span>}</div>
        <div className="science-links"><ExternalLink href={details?.scienceSourceUrl ?? project.url}>{details?.scienceSourceName ?? "Project homepage"}</ExternalLink>{details && <ExternalLink href={details.applicationSourceUrl}>{details.applicationSourceName}</ExternalLink>}{applicationNames.some((application) => /sixtrack/i.test(application)) && <ExternalLink href="https://lhcathome.web.cern.ch/projects/sixtrack">CERN · SixTrack application</ExternalLink>}</div>
      </article>;
    })}</div> : <div className="quiet-panel"><div className="quiet-panel-symbol">⌁</div><div><h3>Project context will appear here</h3><p>Connect BOINC to show attached projects. Only projects with matched, reviewed source information receive a science summary; other projects link to the homepage reported by BOINC.</p></div></div>}
    <div className="data-provenance science-provenance"><span className="provenance-icon"><LockIcon /></span><div><strong>Scientific descriptions are source linked</strong><span>Descriptions are curated from the linked project or institutional pages. For unmatched projects, the dashboard shows no inferred experiment details. The task monitor continues to use standard BOINC progress unless a project provides a verifiable measure.</span></div></div>
  </div>;
}

export function HardwarePage({ snapshot }: { snapshot: DashboardSnapshot | null }) {
  const host = snapshot?.hostInfo ?? null;
  const gpuPeak = gpuEstimate(host);
  const telemetry = snapshot?.hardwareTelemetry ?? null;
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="RESOURCE MONITOR" title="Hardware" />
    <div className="metrics-grid impact-metrics">
      <MetricCard label="LOGICAL PROCESSORS" value={host?.cpuCount == null ? "—" : String(host.cpuCount)} detail={host?.cpuModel ?? "Reported by the BOINC client"} icon="client" tone="cyan" />
      <MetricCard label="INSTALLED MEMORY" value={host?.memoryBytes == null ? "—" : formatBytes(host.memoryBytes)} detail="BOINC host information" icon="projects" tone="green" />
      <MetricCard label="CPU BENCHMARK" value={formatFlops(cpuBenchmark(host))} detail="Whetstone × logical CPUs" icon="running" tone="violet" />
      <MetricCard label="GPU ESTIMATE" value={!host?.coprocessors.length || !gpuPeak ? "—" : formatFlops(gpuPeak)} detail={host?.coprocessors.map((device) => `${device.name}${device.count ? ` ×${device.count}` : ""}`).join(", ") || "No accelerator peak data reported"} icon="client" tone="green" />
      <MetricCard label="LIVE CPU LOAD" value={formatPercent(telemetry?.cpuUsagePercent)} detail={telemetry?.cpuUsagePercent == null ? "Waiting for system sample" : "Local system average"} icon="running" tone="cyan" />
      <MetricCard label="NVIDIA GPU LOAD" value={formatPercent(telemetry?.nvidiaGpuUsagePercent)} detail={telemetry?.nvidiaGpuUsagePercent == null ? "Requires a supported NVIDIA driver" : "Average across detected NVIDIA GPUs"} icon="client" tone="green" />
    </div>
    <div className="hardware-empty">
      <div className="eyebrow small"><span className="eyebrow-line" /> TELEMETRY SOURCES</div><h2>Live load alongside reported capability.</h2><p>CPU load is sampled locally about every 2 seconds and displayed with BOINC updates about every 3 seconds. Background sampling slows to about every 30 seconds. NVIDIA GPU utilization is read through NVML when a supported NVIDIA driver is available; other GPU vendors may show no live reading. Combined FLOPS estimate adds CPU benchmarks and GPU estimates across devices. Actual workload throughput varies. Temperature and power draw are not available.</p>
    </div>
  </div>;
}

export function CommunityPage() {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="VOLUNTEER NETWORK" title="Community" />
    <div className="community-hero"><div className="community-stars">✳ · ✦ · ✧ · ✳</div><h2>Many computers.<br /><em>One shared effort.</em></h2><p>Team rankings, contribution maps and global activity can add useful context once the local dashboard is stable.</p><span className="planned-badge">COMMUNITY FEATURES PLANNED</span></div>
  </div>;
}

function measureLabel(measure: ContributionMeasure) {
  return measure === "hostCredit" ? "BOINC host credit" : measure === "accountCredit" ? "BOINC account credit" : "Completed task results";
}

function exportImpactCard(resultCount: number, disciplineCount: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext("2d");
  if (!context) return;
  const background = context.createLinearGradient(0, 0, 1200, 630);
  background.addColorStop(0, "#07131b");
  background.addColorStop(1, "#102b31");
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "rgba(113,220,208,.18)";
  context.lineWidth = 1;
  for (let x = 44; x < 1200; x += 48) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, 630); context.stroke(); }
  for (let y = 34; y < 630; y += 48) { context.beginPath(); context.moveTo(0, y); context.lineTo(1200, y); context.stroke(); }
  context.fillStyle = "#71dcd0";
  context.font = "600 18px Consolas, monospace";
  context.fillText("BOINC · VOLUNTEER COMPUTING", 72, 90);
  context.fillStyle = "#edf6f6";
  context.font = "600 54px Segoe UI, Arial, sans-serif";
  context.fillText("Science, shared.", 72, 190);
  context.fillStyle = "#a7c2c1";
  context.font = "28px Segoe UI, Arial, sans-serif";
  context.fillText(`This month: ${resultCount.toLocaleString()} completed results`, 74, 285);
  context.fillText(`Across ${disciplineCount.toLocaleString()} research discipline${disciplineCount === 1 ? "" : "s"}`, 74, 335);
  context.fillStyle = "#76908f";
  context.font = "17px Consolas, monospace";
  context.fillText("Contribution records are not discovery claims.", 74, 500);
  context.fillText(new Date().toLocaleDateString([], { year: "numeric", month: "long" }), 74, 550);
  context.strokeStyle = "rgba(113,220,208,.52)";
  context.lineWidth = 3;
  context.strokeRect(24, 24, 1152, 582);
  canvas.toBlob(async (blob) => {
    if (!blob) return window.alert("Could not render the Impact card.");
    if (isTauri()) {
      try {
        const path = await save({ defaultPath: "boinc-impact-card.png", filters: [{name: "PNG", extensions: ["png"]}] });
        if (path) await invoke("export_impact_png", {path, bytes: Array.from(new Uint8Array(await blob.arrayBuffer()))});
      } catch (error) { window.alert("Could not save the Impact card. " + String(error)); }
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "boinc-impact-card.png";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

