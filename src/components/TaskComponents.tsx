import { useMemo, type CSSProperties } from "react";
import type { BoincTask, DashboardSnapshot } from "../types";
import { isActiveStatus, isErrorStatus } from "../lib/status";
import { getProjectScience, isHighlightedTask, projectColor, taskDisplayName } from "../science";
import { formatDate, formatDuration } from "../lib/format";
import { ExternalLink, OrbitIcon, ProjectIcon, RefreshIcon } from "./Shared";
export function ProjectStatusGrid({ snapshot }: { snapshot: DashboardSnapshot }) {
  const groups = useMemo(() => {
    const byProject = new Map<string, BoincTask[]>();
    for (const task of snapshot.tasks) {
      const tasks = byProject.get(task.projectUrl) ?? [];
      tasks.push(task);
      byProject.set(task.projectUrl, tasks);
    }
    return [...byProject].reduce((result, [url, tasks]) => {
      const counts = new Map<string, number>();
      for (const task of tasks) counts.set(task.status, (counts.get(task.status) ?? 0) + 1);
      return result.set(url, { tasks, statusCounts: Array.from(counts, ([status, count]) => ({status, count})) });
    }, new Map<string, { tasks: BoincTask[]; statusCounts: {status: string; count: number}[] }>());
  }, [snapshot.tasks]);
  return <section className="project-status-grid" aria-label="Per-project task status">
    {snapshot.projects.map((project) => {
      const {tasks, statusCounts} = groups.get(project.url) ?? {tasks: [], statusCounts: []};
      const active = tasks.filter((task) => isActiveStatus(task.status));
      const progressTasks = tasks.filter((task) => task.progress !== null && !task.completed && !isErrorStatus(task.status));
      const progress = progressTasks.length ? progressTasks.reduce((sum, task) => sum + (task.progress ?? 0), 0) / progressTasks.length : null;
      const deadlines = tasks.filter(t => !t.reported && !isErrorStatus(t.status)).map((task) => task.deadline).filter((deadline): deadline is number => deadline !== null).sort((a, b) => a - b);
      const science = getProjectScience(project.url, project.name);
      const applications = [...new Set(tasks.map((task) => task.application).filter((application): application is string => Boolean(application)))].slice(0, 2);
      const highlightedTask = tasks.find(isHighlightedTask);
      return <article className="project-status-card" key={project.url} style={{ "--project-accent": projectColor(project.url, project.name) } as CSSProperties}>
        <div className="project-status-title"><span className="project-accent-dot" /><span className="project-status-icon"><ProjectIcon projectUrl={project.url} projectName={project.name} /></span><strong title={project.name}>{project.name}</strong><span>{tasks.length} result{tasks.length === 1 ? "" : "s"}</span></div>
        <div className="project-status-metrics"><div><strong>{active.length}</strong><span>ACTIVE TASKS</span></div><div><strong>{progress === null ? "—" : `${Math.round(progress * 100)}%`}</strong><span>MEAN PROGRESS</span></div><div><strong>{deadlines.length ? formatDate(deadlines[0]) : "—"}</strong><span>NEXT DEADLINE</span></div></div>
        <div className={`project-progress-track ${active.length ? "has-active" : ""}`} role="img" aria-label={progress === null ? "No reported task progress" : `Mean task progress ${Math.round(progress * 100)} percent`}><span style={{ width: `${progress === null ? 0 : progress * 100}%` }} /></div>
        <div className="project-status-tags">{statusCounts.length ? statusCounts.map(({ status, count }) => <span key={status}>{status}<b>{count}</b></span>) : <span>No task results in this refresh</span>}</div>
        <div className="project-briefing">
          <div className="briefing-heading"><span>SCIENCE BRIEFING</span><span>{science ? "SOURCE LINKED" : "PROJECT CONTEXT"}</span></div>
          <p>{science?.summary ?? "BOINC reports this project as attached. A verified research description is not available here, so no experiment details are inferred."}</p>
          {applications.map((application) => <div className="briefing-application" key={application}><strong>{application}</strong><span>{science?.applicationSummary(application) ?? "Application name reported by BOINC; no verified application description is available here."}</span></div>)}
          {highlightedTask && <div className="briefing-marker-note">This work-unit ID does not identify a specific research marker.</div>}
          <ExternalLink href={science?.scienceSourceUrl ?? project.url}>{science?.scienceSourceName ?? "Project homepage reported by BOINC"}</ExternalLink>
        </div>
      </article>;
    })}
  </section>;
}

export function TaskToolbar({ snapshot, projectFilter, statusFilter, sortBy, onProjectFilter, onStatusFilter, onSortBy }: {
  snapshot: DashboardSnapshot; projectFilter: string; statusFilter: string; sortBy: string;
  onProjectFilter: (value: string) => void; onStatusFilter: (value: string) => void; onSortBy: (value: string) => void;
}) {
  return <div className="task-toolbar">
    <span className="task-count"><span className="task-count-light" />{snapshot.tasks.length} {snapshot.tasks.length === 1 ? "task" : "tasks"}</span>
    <div className="toolbar-controls">
      <label className="visually-hidden" htmlFor="filter-project">Filter by project</label>
      <select id="filter-project" value={projectFilter} onChange={(event) => onProjectFilter(event.target.value)}><option value="all">All projects</option>{snapshot.projects.map((project) => <option value={project.url} key={project.url}>{project.name}</option>)}</select>
      <label className="visually-hidden" htmlFor="filter-status">Filter by status</label>
      <select id="filter-status" value={statusFilter} onChange={(event) => onStatusFilter(event.target.value)}><option value="unreported">Hide reported</option><option value="all">All statuses</option><option value="running">Running</option><option value="ready">Queued, transferring or paused</option><option value="error">Failed or aborted</option><option value="reported">Reported</option></select>
      <label className="visually-hidden" htmlFor="sort-tasks">Sort tasks</label>
      <select id="sort-tasks" value={sortBy} onChange={(event) => onSortBy(event.target.value)}><option value="deadline">Report deadline</option><option value="progress">Progress</option><option value="remaining">Time remaining</option><option value="name">Task name</option></select>
    </div>
  </div>;
}

export function TaskCard({ task, index }: { task: BoincTask; index: number }) {
  const failed = isErrorStatus(task.status);
  const progress = failed ? null : task.completed ? 100 : task.progress === null ? null : Math.round(task.progress * 1000) / 10;
  const running = isActiveStatus(task.status);
  const suspended = task.status === "Suspended" || task.suspendedViaGui;
  const statusTone = failed ? "error" : running ? "running" : task.completed ? "completed" : suspended ? "suspended" : "waiting";
  const urgency = !failed && deadlineUrgency(task.deadline, !task.reported && !task.gotServerAck && taskGroup(task) !== "reported");
  const highlightedTask = isHighlightedTask(task);
  const displayName = taskDisplayName(task);
  return <article className={`task-card ${running ? "is-running" : ""} ${suspended ? "is-suspended" : ""} ${task.completed ? "is-completed" : ""}`} style={{ "--card-index": Math.min(index, 12), "--project-accent": projectColor(task.projectUrl || task.projectName, task.projectName) } as CSSProperties & { "--card-index": number }}>
    <div className="task-card-main">
      <div className={`task-discipline-icon ${running ? "running" : "waiting"}`}><ProjectIcon projectUrl={task.projectUrl} projectName={task.projectName} taskName={task.name} application={task.application} running={running} /></div>
      <div className="task-title-block"><div className="task-project">{task.projectName}<span className="project-separator">/</span>{task.application || "BOINC task"}</div><h3 title={displayName}>{displayName}</h3><div className="task-subline"><span className={`task-status ${statusTone}`}><i />{task.status}</span><span className="resource-pill">{resourceLabel(task)}</span>{task.schedulerWait && <span className="task-science-note" title={task.schedulerWaitReason || "BOINC is waiting to schedule this task."}>SCHEDULER WAIT</span>}{task.networkWait && <span className="task-science-note" title="BOINC is waiting for network access.">NETWORK WAIT</span>}{task.suspendedViaGui && <span className="task-science-note" title="This task was suspended through the BOINC interface.">PAUSED VIA BOINC</span>}{task.coprocMissing && <span className="task-science-note" title="A required coprocessor is unavailable.">COPROCESSOR MISSING</span>}{highlightedTask && <span className="task-science-note">MARKER NOT REPORTED</span>}</div></div>
      <div className="task-progress-ring"><ProgressRing value={progress} /><div className="ring-label">{progress === null ? "—" : `${progress.toFixed(progress % 1 === 0 ? 0 : 1)}%`}</div></div>
      <div className="task-progress-detail"><div className="progress-detail-top"><span>COMPLETION</span><span>{progress === null ? "Not reported" : `${progress.toFixed(progress % 1 === 0 ? 0 : 1)}%`}</span></div><div className="progress-track"><div className={`progress-fill ${task.completed ? "completed" : running ? "running" : "waiting"}`} style={{ width: `${progress ?? 0}%` }} /></div><div className="progress-detail-bottom"><span>{failed ? task.status : progress === null ? "Progress unavailable" : task.completed ? task.reported ? "Recently reported by BOINC" : "Ready to report" : "Work unit progress"}</span><span>{failed ? "—" : task.remainingSeconds === null ? "— remaining" : running ? `${formatDuration(task.remainingSeconds)} left` : `est. run time ${formatDuration(task.remainingSeconds)}`}</span></div></div>
    </div>
    <div className="task-card-footer"><span><span className="footer-label">{failed ? "ENDED" : task.reported ? "COMPLETED" : "REPORT DEADLINE"}</span>{failed ? (task.completedAt ? formatDate(task.completedAt) : "Time unavailable") : task.reported && task.completedAt !== null ? formatDate(task.completedAt) : task.reported ? "Recently" : task.deadline === null ? "Not provided" : formatDate(task.deadline)}{urgency && <span className={`deadline-urgency ${urgency.tone}`} title={urgency.label}>{urgency.label}</span>}</span><span className="task-id" title={task.name}>TASK ID · {shorten(task.name, 34)}</span></div>
  </article>;
}

function deadlineUrgency(deadline: number | null, eligible: boolean): { label: string; tone: "soon" | "critical" } | null {
  if (!eligible || deadline === null) return null;
  const remaining = deadline - Date.now() / 1000;
  if (deadline <= 0) return null;
  if (remaining <= 0) return { label: "OVERDUE", tone: "critical" };
  if (remaining > 24 * 60 * 60) return null;
  return remaining <= 6 * 60 * 60 ? { label: "DUE < 6H", tone: "critical" } : { label: "DUE < 24H", tone: "soon" };
}

function ProgressRing({ value }: { value: number | null }) {
  const radius = 22;
  const circumference = Math.PI * 2 * radius;
  const dash = value === null ? 0 : (Math.max(0, Math.min(value, 100)) / 100) * circumference;
  return <svg viewBox="0 0 56 56" className="progress-ring" aria-hidden="true"><circle className="ring-track" cx="28" cy="28" r={radius} /><circle className="ring-progress" cx="28" cy="28" r={radius} strokeDasharray={`${dash} ${circumference}`} transform="rotate(-90 28 28)" /></svg>;
}

export function ConnectionAlert({ message, onRetry, onSettings }: { message: string; onRetry: () => void; onSettings?: () => void }) {
  return <div className="connection-alert"><span className="alert-symbol">!</span><div><strong>Couldn’t reach BOINC</strong><p>{message}</p></div><div className="alert-actions">{onSettings && <button className="text-button" onClick={onSettings}>Settings</button>}<button className="text-button" onClick={onRetry}>Retry</button></div></div>;
}

export function DisconnectedPanel({ loading, onRetry, onSettings }: { loading: boolean; onRetry: () => void; onSettings?: () => void }) {
  return <div className="empty-state disconnected-state" aria-busy={loading}>
    <div className={`empty-illustration ${loading ? "is-loading" : ""}`}><div className="empty-orbit one" /><div className="empty-orbit two" /><span><OrbitIcon /></span><i /></div>
    <div className="eyebrow small"><span className="eyebrow-line" /> LOCAL CONNECTION</div>
    <h3>{loading ? "Looking for your BOINC client…" : "Your client will show up here."}</h3>
    <p>{loading ? "Checking the configured RPC port on this computer." : "Start the BOINC client, or check that the local GUI RPC port is correct."}</p>
    <div className="empty-actions"><button className="primary-button" onClick={onRetry} disabled={loading}><RefreshIcon spinning={loading} />{loading ? "Connecting" : "Try again"}</button>{onSettings && <button className="secondary-button" onClick={onSettings}>Connection settings</button>}</div>
  </div>;
}

export function NoTasks() {
  return <div className="empty-state no-tasks-state"><div className="no-task-mark"><span>✳</span></div><div className="eyebrow small"><span className="eyebrow-line" /> READY FOR THE NEXT WORK UNIT</div><h3>No active tasks right now.</h3><p>BOINC is connected. New project work will appear here when it is available.</p></div>;
}

export function EmptyFilter() {
  return <div className="empty-filter"><span>⌕</span><div><strong>No tasks match these filters.</strong><p>Try another project, status, or sort option.</p></div></div>;
}

function resourceLabel(task: BoincTask) {
  const raw = task.resource?.replace(/\s+/g, " ").trim();
  if (task.resourceKind === "unknown") return "Resource not reported";
  if (task.resourceKind === "gpu") return raw || "GPU";
  if (task.cpuCount !== null) return `${task.cpuCount} ${task.cpuCount === 1 ? "CPU" : "CPUs"}`;
  return raw || "CPU";
}

export type TaskGroup = "error" | "running" | "ready" | "reported";

export function taskGroup(task: BoincTask): TaskGroup {
  if (isErrorStatus(task.status)) return "error";
  if (task.reported || task.completed) return "reported";
  if (isActiveStatus(task.status)) return "running";
  return "ready";
}

export function taskGroupLabel(group: TaskGroup) {
  return group === "error" ? "Failed or aborted" : group === "running" ? "Running" : group === "ready" ? "Queued, transferring or paused" : "Reported or complete";
}

function shorten(value: string, length: number) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

