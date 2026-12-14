import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { BoincTask, ContributionHistory, DashboardSnapshot, Section } from "./types";
import { isActiveStatus, mergeHistory, parseHistory, readHistory, recordSnapshot } from "./history";
import { getProjectScience, projectColor } from "./science";

const sections: Section[] = ["Dashboard", "Experiments", "Statistics", "My Impact", "Explore Science", "Hardware", "Community", "Settings"];
const refreshEveryMs = 15_000;
const fontScaleOptions = [
  { value: "auto", label: "Auto" },
  { value: "compact", label: "90%" },
  { value: "standard", label: "100%" },
  { value: "large", label: "110%" },
  { value: "larger", label: "120%" },
  { value: "xlarge", label: "130%" },
  { value: "xxlarge", label: "140%" },
  { value: "maximum", label: "150%" },
] as const;
const fontScales = fontScaleOptions.map(({ value }) => value) as readonly string[];
const motionModes = ["system", "reduced", "full"] as const;
type ContributionMeasure = "hostCredit" | "accountCredit" | "units";

function App() {
  const [section, setSection] = useState<Section>("Dashboard");
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [history, setHistory] = useState<ContributionHistory>(() => readHistory());
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [fontScale, setFontScale] = useState(() => storedChoice("boinc-font-scale", fontScales, "auto"));
  const [motionMode, setMotionMode] = useState(() => storedChoice("boinc-motion", motionModes, "system"));
  const [milestoneSound, setMilestoneSound] = useState(() => localStorage.getItem("boinc-milestone-sound") === "true");
  const [closeToTray, setCloseToTray] = useState(true);
  const [closeBehaviorError, setCloseBehaviorError] = useState<string | null>(null);
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);
  const [milestoneMessage, setMilestoneMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [host, setHost] = useState(() => localStorage.getItem("boinc-host") || "127.0.0.1");
  const [port, setPort] = useState(() => localStorage.getItem("boinc-port") || "");
  const [projectFilter, setProjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("progress");
  const hostRef = useRef(host);
  const portRef = useRef(port);
  const historyRef = useRef(history);
  const milestoneSoundRef = useRef(milestoneSound);
  const refreshInFlightRef = useRef(false);
  historyRef.current = history;

  useEffect(() => { hostRef.current = host; }, [host]);
  useEffect(() => { portRef.current = port; }, [port]);
  useEffect(() => { void invoke<boolean>("get_close_to_tray").then(setCloseToTray).catch(() => undefined); }, []);
  useEffect(() => {
    if (!isTauri()) { setHistoryLoaded(true); return; }
    let cancelled = false;
    void invoke<unknown>("load_history")
      .then((stored) => {
        if (!cancelled && stored) {
          const merged = mergeHistory(parseHistory(stored), historyRef.current);
          historyRef.current = merged;
          setHistory(merged);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setHistoryLoaded(true); });
    return () => { cancelled = true; };
  }, []);

  const updateCloseToTray = useCallback(async (enabled: boolean) => {
    try {
      await invoke("set_close_to_tray", { enabled });
      setCloseToTray(enabled);
      setCloseBehaviorError(null);
    } catch {
      setCloseBehaviorError("Could not save the window close preference.");
    }
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (!quiet) setLoading(true);
    try {
      const currentPort = portRef.current;
      const parsedPort = currentPort.trim() ? Number(currentPort) : null;
      const result = await invoke<DashboardSnapshot>("refresh_dashboard", {
        host: hostRef.current.trim() || "127.0.0.1",
        port: parsedPort,
      });
      setSnapshot(result);
      const priorCount = historyRef.current.completions.length;
      const updatedHistory = recordSnapshot(historyRef.current, result, new Date());
      if (updatedHistory !== historyRef.current) {
        historyRef.current = updatedHistory;
        setHistory(updatedHistory);
      }
      const newCount = updatedHistory.completions.length;
      const milestone = [1, 10, 25, 50, 100, 250, 500, 1000].filter((count) => priorCount < count && newCount >= count).at(-1);
      if (milestone !== undefined) {
        setMilestoneMessage(`${milestone.toLocaleString()} locally observed completed task results`);
        if (milestoneSoundRef.current) playMilestoneSound();
      }
      setError(null);
      setLastUpdated(new Date());
    } catch (reason) {
      setError(typeof reason === "string" ? reason : "Could not read the BOINC client.");
    } finally {
      refreshInFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("boinc-host", host);
    localStorage.setItem("boinc-port", port);
    if (isTauri()) {
      const parsedPort = port.trim() ? Number(port) : null;
      void invoke("set_monitor_target", { host: host.trim() || "127.0.0.1", port: parsedPort }).catch(() => undefined);
    }
  }, [host, port]);

  useEffect(() => {
    if (!historyLoaded) return;
    try { localStorage.setItem("boinc-contribution-history-v1", JSON.stringify(history)); } catch { setHistoryMessage("Browser storage is full. Export your history to a file to keep a backup."); }
    if (isTauri()) void invoke("save_history", { history }).catch(() => setHistoryMessage("Could not save contribution history to this device."));
  }, [history, historyLoaded]);
  useEffect(() => { localStorage.setItem("boinc-font-scale", fontScale); }, [fontScale]);
  useEffect(() => { localStorage.setItem("boinc-motion", motionMode); }, [motionMode]);
  useEffect(() => { milestoneSoundRef.current = milestoneSound; localStorage.setItem("boinc-milestone-sound", String(milestoneSound)); }, [milestoneSound]);
  useEffect(() => {
    document.documentElement.dataset.scale = fontScale;
    const applyZoom = () => {
      const zoomByChoice: Record<string, number> = { compact: .9, standard: 1, large: 1.1, larger: 1.2, xlarge: 1.3, xxlarge: 1.4, maximum: 1.5 };
      const zoom = fontScale === "auto" ? window.innerWidth <= 1000 ? .96 : window.innerWidth >= 1600 ? 1.12 : 1.08 : zoomByChoice[fontScale] ?? 1;
      try { void getCurrentWebview().setZoom(zoom).catch(() => undefined); } catch { /* The web preview has no native webview bridge. */ }
    };
    applyZoom();
    window.addEventListener("resize", applyZoom);
    return () => window.removeEventListener("resize", applyZoom);
  }, [fontScale]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyMotion = () => { document.documentElement.dataset.motion = motionMode === "reduced" || (motionMode === "system" && media.matches) ? "reduced" : "full"; };
    applyMotion();
    if (motionMode !== "system") return;
    media.addEventListener("change", applyMotion);
    return () => media.removeEventListener("change", applyMotion);
  }, [fontScale, motionMode]);

  useEffect(() => {
    let cancelled = false;
    const applyVisibility = (visible: boolean) => { document.documentElement.dataset.visible = String(visible); };
    const onVisibilityChange = () => applyVisibility(!document.hidden);
    applyVisibility(!document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);
    let unlisten: (() => void) | undefined;
    void listen<boolean>("app-window-visibility", (event) => applyVisibility(event.payload)).then((stop) => {
      if (cancelled) stop(); else unlisten = stop;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const stops: Array<() => void> = [];
    const subscriptions = Promise.all([
      listen<DashboardSnapshot>("dashboard-updated", (event) => {
        setSnapshot(event.payload);
        setError(null);
        setLoading(false);
        setLastUpdated(new Date());
      }),
      listen<string>("dashboard-error", (event) => setError(event.payload)),
      listen<unknown>("contribution-history-updated", (event) => {
        try {
          const updated = mergeHistory(historyRef.current, parseHistory(event.payload));
          if (updated !== historyRef.current) {
            historyRef.current = updated;
            setHistory(updated);
          }
        } catch {
          setHistoryMessage("Could not read the locally saved contribution history.");
        }
      }),
    ]);
    void subscriptions.then((unlisten) => {
      if (cancelled) unlisten.forEach((stop) => stop()); else stops.push(...unlisten);
    }).catch(() => undefined);
    return () => { cancelled = true; stops.forEach((stop) => stop()); };
  }, []);

  useEffect(() => {
    if (!historyLoaded) return;
    void refresh();
    if (isTauri()) return;
    const timer = window.setInterval(() => void refresh(true), refreshEveryMs);
    return () => window.clearInterval(timer);
  }, [refresh, historyLoaded]);

  const tasks = snapshot?.tasks ?? [];
  const runningCount = tasks.filter((task) => task.status === "Running").length;
  const waitingCount = tasks.length - runningCount;
  const runningTasks = tasks.filter((task) => task.status === "Running");
  const cpuTaskCount = runningTasks.filter((task) => task.resourceKind === "cpu").length;
  const gpuTaskCount = runningTasks.filter((task) => task.resourceKind === "gpu").length;

  const exportHistory = useCallback(() => {
    const content = JSON.stringify(historyRef.current, null, 2);
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `boinc-contribution-history-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setHistoryMessage("Contribution history saved as a JSON file.");
  }, []);

  const importHistory = useCallback(async (file: File) => {
    try {
      const imported = parseHistory(JSON.parse(await file.text()));
      const merged = mergeHistory(historyRef.current, imported);
      historyRef.current = merged;
      setHistory(merged);
      setHistoryMessage(`Merged ${imported.snapshots.length} dated snapshots and ${imported.completions.length} completion events. Existing entries were preserved.`);
    } catch (reason) {
      setHistoryMessage(reason instanceof Error ? reason.message : "Could not read this contribution history file.");
    }
  }, []);

  const filteredTasks = useMemo(() => {
    const visible = tasks.filter((task) => {
      const matchesProject = projectFilter === "all" || task.projectUrl === projectFilter;
      const matchesStatus = statusFilter === "all" || (statusFilter === "running" ? task.status === "Running" : task.status !== "Running");
      return matchesProject && matchesStatus;
    });
    return visible.sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "remaining") return (a.remainingSeconds ?? Number.POSITIVE_INFINITY) - (b.remainingSeconds ?? Number.POSITIVE_INFINITY);
      return (b.progress ?? -1) - (a.progress ?? -1);
    });
  }, [tasks, projectFilter, statusFilter, sortBy]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><OrbitIcon /></div>
          <div>
            <div className="brand-title">BOINC <span>SCIENCE</span></div>
            <div className="brand-subtitle">VOLUNTEER COMPUTING</div>
          </div>
        </div>

        <div className="nav-caption">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {sections.map((item, index) => (
            <button className={`nav-item ${section === item ? "active" : ""}`} key={item} onClick={() => setSection(item)} aria-label={item} aria-current={section === item ? "page" : undefined} title={item}>
              <NavIcon index={index} />
              <span>{item}</span>
              {item === "Dashboard" && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className={`connection-card ${snapshot && !error ? "connected" : "disconnected"}`}>
          <div className="connection-card-top">
            <span className="connection-light" />
            <span>{snapshot ? error ? "Showing last update" : "Client connected" : "Client unavailable"}</span>
          </div>
          <p>{snapshot ? snapshot.endpoint : "Waiting for local BOINC"}</p>
          <button className="connection-settings" onClick={() => setSection("Settings")}>Connection settings <span>↗</span></button>
        </div>
        <div className="sidebar-footer">
          <span className="app-version">DASHBOARD · 0.1.0</span>
          <span className="footer-dot" />
          <span>READ ONLY</span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>BOINC SCIENCE</span><span className="breadcrumb-slash">/</span><strong>{section.toUpperCase()}</strong></div>
          <div className="topbar-actions">
            <label className="topbar-scale-control"><span aria-hidden="true">Aa</span><select aria-label="Text size" title="Change text size" value={fontScale} onChange={(event) => setFontScale(event.target.value)}>{fontScaleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <div className={`live-status ${snapshot && !error ? "online" : "offline"}`}>
              <span className="status-pulse" />
              {snapshot ? error ? "STALE DATA" : "LIVE CLIENT" : "OFFLINE"}
            </div>
            <button className="icon-button refresh-button" onClick={() => void refresh()} aria-label="Refresh BOINC data" title="Refresh now" disabled={loading}>
              <RefreshIcon spinning={loading} />
            </button>
            <button className="avatar-button" onClick={() => setSection("Settings")} aria-label="Open settings">S</button>
          </div>
        </header>
        {loading && <div className="refresh-progress" role="progressbar" aria-label="Loading BOINC data" aria-valuetext="Loading"><span /></div>}

        {milestoneMessage && <div className="milestone-toast" role="status"><span>✦</span> Milestone recorded · {milestoneMessage}<button onClick={() => setMilestoneMessage(null)} aria-label="Dismiss milestone">×</button></div>}

        {section === "Dashboard" && <DashboardPage
          snapshot={snapshot}
          error={error}
          loading={loading}
          lastUpdated={lastUpdated}
          tasks={filteredTasks}
          runningCount={runningCount}
          waitingCount={waitingCount}
          projectFilter={projectFilter}
          statusFilter={statusFilter}
          sortBy={sortBy}
          onProjectFilter={setProjectFilter}
          onStatusFilter={setStatusFilter}
          onSortBy={setSortBy}
          onSettings={() => setSection("Settings")}
          onExperiments={() => setSection("Experiments")}
          onRetry={() => void refresh()}
        />}
        {section === "Experiments" && <ExperimentsPage snapshot={snapshot} error={error} loading={loading} tasks={filteredTasks} projectFilter={projectFilter} statusFilter={statusFilter} sortBy={sortBy} onProjectFilter={setProjectFilter} onStatusFilter={setStatusFilter} onSortBy={setSortBy} onRetry={() => void refresh()} />}
        {section === "Statistics" && <StatisticsPage history={history} />}
        {section === "My Impact" && <ImpactPage snapshot={snapshot} history={history} message={historyMessage} onExport={exportHistory} onImport={importHistory} onStatistics={() => setSection("Statistics")} />}
        {section === "Explore Science" && <SciencePage snapshot={snapshot} />}
        {section === "Hardware" && <HardwarePage />}
        {section === "Community" && <CommunityPage />}
        {section === "Settings" && <SettingsPage host={host} port={port} error={error} fontScale={fontScale} motionMode={motionMode} milestoneSound={milestoneSound} closeToTray={closeToTray} closeBehaviorError={closeBehaviorError} onHost={setHost} onPort={setPort} onRefresh={() => void refresh()} onFontScale={setFontScale} onMotionMode={setMotionMode} onMilestoneSound={setMilestoneSound} onCloseToTray={updateCloseToTray} />}
        <footer className={`telemetry-dock ${snapshot ? "connected" : "disconnected"}`} role="group" aria-label="Live BOINC status and resource task allocations">
          <span className="telemetry-client"><i />{snapshot ? error ? "BOINC STALE" : "BOINC ACTIVE" : "BOINC OFFLINE"}</span>
          <span className="telemetry-divider" aria-hidden="true" />
          <strong>{snapshot ? `${runningCount} ${runningCount === 1 ? "TASK" : "TASKS"} RUNNING` : "Waiting for local client"}</strong>
          {snapshot && <><span className="telemetry-divider" aria-hidden="true" /><span className="telemetry-resource">CPU tasks <b>{cpuTaskCount}</b></span><span className="telemetry-resource">GPU tasks <b>{gpuTaskCount}</b></span>{snapshot.clientStatus?.taskSuspendReason ? <span className="telemetry-resource" title={`BOINC suspend reason ${snapshot.clientStatus.taskSuspendReason}`}>Computation paused <b>{suspendReasonLabel(snapshot.clientStatus.taskSuspendReason)}</b></span> : null}<span className="telemetry-divider" aria-hidden="true" /><span className="telemetry-unavailable" title="The read-only BOINC task interface does not report system-wide utilization or measured throughput.">CPU load <b>—</b></span><span className="telemetry-unavailable" title="The read-only BOINC task interface does not report system-wide utilization or measured throughput.">GPU load <b>—</b></span><span className="telemetry-unavailable" title="The read-only BOINC task interface does not report system-wide utilization or measured throughput.">TFLOPS <b>—</b></span></>}
          <span className="telemetry-limit">BOINC does not report system load or measured FLOPS</span>
        </footer>
      </main>
    </div>
  );
}

type DashboardPageProps = {
  snapshot: DashboardSnapshot | null;
  error: string | null;
  loading: boolean;
  lastUpdated: Date | null;
  tasks: BoincTask[];
  runningCount: number;
  waitingCount: number;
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

function DashboardPage(props: DashboardPageProps) {
  const { snapshot, error, loading, lastUpdated, tasks, runningCount, waitingCount } = props;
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
          <MetricCard label="OTHER TASKS" value={snapshot ? String(waitingCount) : "—"} detail="Not currently executing" icon="waiting" tone="violet" />
          <MetricCard label="BOINC CLIENT" value={snapshot?.clientVersion ? `v${snapshot.clientVersion}` : snapshot ? "Connected" : "Offline"} detail={snapshot ? `Read-only · ${snapshot.endpoint}` : "Local client status"} icon="client" tone={snapshot ? "green" : "muted"} />
        </div>
      </section>

      <div className="section-heading-row">
        <div><div className="eyebrow small"><span className="eyebrow-line" /> LIVE WORKLOAD</div><h2>Current BOINC tasks</h2></div>
        <div className="section-meta">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Awaiting first refresh"}<span className={`meta-dot ${snapshot ? "online" : ""}`} /></div>
      </div>

      {snapshot && snapshot.tasks.length > 0 ? <>
        <TaskToolbar snapshot={snapshot} projectFilter={props.projectFilter} statusFilter={props.statusFilter} sortBy={props.sortBy} onProjectFilter={props.onProjectFilter} onStatusFilter={props.onStatusFilter} onSortBy={props.onSortBy} />
        <div className="task-list">
          {tasks.length ? tasks.slice(0, 6).map((task, index) => <TaskCard key={task.id} task={task} index={index} />) : <EmptyFilter />}
        </div>
        {snapshot.tasks.length > 6 && <button className="view-all-button" onClick={props.onExperiments}>View all {snapshot.tasks.length} tasks <span>→</span></button>}
      </> : snapshot ? <NoTasks /> : <DisconnectedPanel loading={loading} onRetry={props.onRetry} onSettings={props.onSettings} />}

      <footer className="page-footer"><span>YOUR COMPUTER. THEIR RESEARCH. OUR FUTURE.</span><span>SCIENCE, SHARED.</span></footer>
    </div>
  );
}

function ExperimentsPage({ snapshot, error, loading, tasks, projectFilter, statusFilter, sortBy, onProjectFilter, onStatusFilter, onSortBy, onRetry }: {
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

function ImpactPage({ snapshot, history, message, onExport, onImport, onStatistics }: { snapshot: DashboardSnapshot | null; history: ContributionHistory; message: string | null; onExport: () => void; onImport: (file: File) => void; onStatistics: () => void }) {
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
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="LOCAL CONTRIBUTION RECORD" title="My impact" />
    <div className="impact-note"><span className="impact-note-icon">✳</span><div><strong>Contribution records are not discovery claims.</strong><p>Completion events mean BOINC showed a task ready to report or recently reported. This does not, by itself, establish a scientific result or discovery.</p></div></div>
    <div className="metrics-grid impact-metrics">
      <MetricCard label="COMPLETED TASK RESULTS" value={history.trackingStartedAt ? history.completions.length.toLocaleString() : "—"} detail="Locally observed result completions" icon="waiting" tone="violet" />
      <MetricCard label="HOST CREDIT" value={hostCredit === null ? "—" : formatCredit(hostCredit)} detail={creditDetail(liveHostCredit, "host")} icon="projects" tone="cyan" />
      <MetricCard label="ACCOUNT CREDIT" value={userCredit === null ? "—" : formatCredit(userCredit)} detail={creditDetail(liveUserCredit, "account")} icon="projects" tone="green" />
      <MetricCard label="TRACKING SINCE" value={history.trackingStartedAt ? formatDateTime(history.trackingStartedAt) : "Waiting"} detail={history.trackingStartedAt ? "Local history start date" : "Begins after the first successful client read"} icon="client" tone="muted" />
    </div>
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

function StatisticsPage({ history }: { history: ContributionHistory }) {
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

function SciencePage({ snapshot }: { snapshot: DashboardSnapshot | null }) {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="PROJECT DIRECTORY" title="Explore science" />
    {snapshot?.projects.length ? <div className="project-grid">{snapshot.projects.map((project) => {
      const details = getProjectScience(project.url, project.name);
      const applicationNames = [...new Set(snapshot.tasks.filter((task) => task.projectUrl === project.url && task.application).map((task) => task.application as string))];
      return <article className="project-card science-card" key={project.url} style={{ "--project-accent": projectColor(project.url) } as CSSProperties}>
        <div className="project-card-top"><span className="project-orbit" style={{ "--project-accent": projectColor(project.url) } as CSSProperties}><ProjectIcon projectUrl={project.url} projectName={project.name} workUnitName={snapshot.tasks.find((task) => task.projectUrl === project.url && isMcmTask(task))?.name} /></span><span className="verified-label"><span /> {details ? "VERIFIED SOURCE" : "PROJECT LINK"}</span></div>
        <h3>{project.name}</h3>
        <p>{details?.summary ?? "BOINC reports this project as attached. A verified research summary is not available in this dashboard yet; use the project’s own site for current information."}</p>
        <div className="application-detail"><strong>Applications reported by BOINC</strong>{applicationNames.length ? applicationNames.map((application) => <div className="application-row" key={application}><span>{application}</span><p>{details?.applicationSummary(application) ?? "Application name as reported by BOINC. No verified application-specific description is available here."}</p></div>) : <span className="application-empty">No application name in the current task list.</span>}</div>
        <div className="science-links"><a href={details?.scienceSourceUrl ?? project.url} target="_blank" rel="noreferrer">{details?.scienceSourceName ?? "Project homepage"} ↗</a>{details && <a href={details.applicationSourceUrl} target="_blank" rel="noreferrer">{details.applicationSourceName} ↗</a>}{applicationNames.some((application) => /sixtrack/i.test(application)) && <a href="https://lhcathome.web.cern.ch/projects/sixtrack" target="_blank" rel="noreferrer">CERN · SixTrack application ↗</a>}</div>
      </article>;
    })}</div> : <div className="quiet-panel"><div className="quiet-panel-symbol">⌁</div><div><h3>Project context will appear here</h3><p>Connect BOINC to show attached projects. Only projects with matched, reviewed source information receive a science summary; other projects link to the homepage reported by BOINC.</p></div></div>}
    <div className="data-provenance science-provenance"><span className="provenance-icon"><LockIcon /></span><div><strong>Scientific descriptions are source linked</strong><span>Descriptions are curated from the linked project or institutional pages. For unmatched projects, the dashboard shows no inferred experiment details. The task monitor continues to use standard BOINC progress unless a project provides a verifiable measure.</span></div></div>
  </div>;
}

function HardwarePage() {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="RESOURCE MONITOR" title="Hardware" />
    <div className="hardware-empty"><div className="hardware-art"><div className="hardware-ring ring-one" /><div className="hardware-ring ring-two" /><div className="hardware-chip">⌘</div><div className="hardware-node hn-a" /><div className="hardware-node hn-b" /><div className="hardware-node hn-c" /></div>
      <div className="eyebrow small"><span className="eyebrow-line" /> SENSOR DATA</div><h2>Trustworthy readings first.</h2><p>The current BOINC status calls report tasks and their execution details. They do not provide system-wide CPU or GPU utilization, temperature, or measured power draw. This panel will stay honest until a sensor source is in place.</p><span className="planned-badge">SENSOR INTEGRATION PLANNED</span>
    </div>
  </div>;
}

function CommunityPage() {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="VOLUNTEER NETWORK" title="Community" />
    <div className="community-hero"><div className="community-stars">✳　·　✦　·　✧　·　✳</div><h2>Many computers.<br /><em>One shared effort.</em></h2><p>Team rankings, contribution maps and global activity can add useful context once the local dashboard is stable.</p><span className="planned-badge">COMMUNITY FEATURES PLANNED</span></div>
  </div>;
}

function SettingsPage({ host, port, error, fontScale, motionMode, milestoneSound, closeToTray, closeBehaviorError, onHost, onPort, onRefresh, onFontScale, onMotionMode, onMilestoneSound, onCloseToTray }: {
  host: string; port: string; error: string | null; fontScale: string; motionMode: string; milestoneSound: boolean; closeToTray: boolean; closeBehaviorError: string | null;
  onHost: (value: string) => void; onPort: (value: string) => void; onRefresh: () => void;
  onFontScale: (value: string) => void; onMotionMode: (value: string) => void; onMilestoneSound: (value: boolean) => void; onCloseToTray: (value: boolean) => void;
}) {
  return <div className="page-wrap inner-page">
    <PageIntro eyebrow="DISPLAY & CONNECTION" title="Settings" />
    <section className="settings-panel">
      <div className="settings-panel-heading"><span className="settings-shield"><LockIcon /></span><div><h2>BOINC connection</h2><p>Local-only access · read-only RPC</p></div></div>
      <div className="settings-fields">
        <label className="field-label">CLIENT ADDRESS<span>Keep this on the same computer</span><input value={host} onChange={(event) => onHost(event.target.value)} placeholder="127.0.0.1" spellCheck={false} /></label>
        <label className="field-label">GUI RPC PORT<span>Leave blank to detect from BOINC configuration</span><input value={port} onChange={(event) => onPort(event.target.value.replace(/\D/g, "").slice(0, 5))} placeholder="Auto detect (usually 31416)" inputMode="numeric" /></label>
      </div>
      <div className="settings-foot"><p>Only localhost addresses are accepted. Read-only status operations do not send or store your BOINC GUI RPC password.</p><button className="primary-button" onClick={onRefresh}><RefreshIcon /> Test connection</button></div>
      {error && <div className="settings-error"><span>!</span>{error}</div>}
    </section>
    <section className="settings-panel display-settings">
      <div className="settings-panel-heading"><span className="settings-shield">Aa</span><div><h2>Display and motion</h2><p>Saved on this device · applies immediately</p></div></div>
      <div className="settings-fields display-fields">
        <label className="field-label">FONT SIZE<span>Saved on this device · higher sizes may require scrolling</span><select value={fontScale} onChange={(event) => onFontScale(event.target.value)}>{fontScaleOptions.map((option) => <option key={option.value} value={option.value}>{option.value === "auto" ? "Auto" : `Text ${option.label}`}</option>)}</select></label>
        <label className="field-label">MOTION<span>System follows your operating-system preference</span><select value={motionMode} onChange={(event) => onMotionMode(event.target.value)}><option value="system">System preference</option><option value="reduced">Reduced motion</option><option value="full">Full motion</option></select></label>
      </div>
      <label className="sound-option"><input type="checkbox" checked={milestoneSound} onChange={(event) => onMilestoneSound(event.target.checked)} /><span><strong>Milestone sound</strong><small>Optional short tone when a locally tracked completion milestone is reached. Muted by default.</small></span><em>{milestoneSound ? "ON" : "MUTED"}</em></label>
      <label className="sound-option"><input type="checkbox" checked={closeToTray} onChange={(event) => onCloseToTray(event.target.checked)} /><span><strong>Close button hides to tray</strong><small>Keep BOINC monitoring in the background when the window closes.</small></span><em>{closeToTray ? "HIDE TO TRAY" : "EXIT APP"}</em></label>
      {closeBehaviorError && <div className="settings-error"><span>!</span>{closeBehaviorError}</div>}
    </section>
    <div className="settings-information"><span className="info-icon">i</span><p><strong>Automatic port detection</strong><br />The app checks the standard BOINC <code>cc_config.xml</code> paths and then the usual port 31416. If your client uses a custom data directory or port, enter the port above.</p></div>
  </div>;
}

function PageIntro({ eyebrow, title }: { eyebrow: string; title: string }) {
  return <section className="page-intro"><div className="eyebrow"><span className="eyebrow-line" /> {eyebrow}</div><h1>{title}</h1></section>;
}

function ProjectStatusGrid({ snapshot }: { snapshot: DashboardSnapshot }) {
  return <section className="project-status-grid" aria-label="Per-project task status">
    {snapshot.projects.map((project) => {
      const tasks = snapshot.tasks.filter((task) => task.projectUrl === project.url);
      const active = tasks.filter((task) => isActiveStatus(task.status));
      const progressTasks = tasks.filter((task) => task.progress !== null && !task.completed);
      const progress = progressTasks.length ? progressTasks.reduce((sum, task) => sum + (task.progress ?? 0), 0) / progressTasks.length : null;
      const statusCounts = [...new Set(tasks.map((task) => task.status))].map((status) => ({ status, count: tasks.filter((task) => task.status === status).length }));
      const deadlines = tasks.map((task) => task.deadline).filter((deadline): deadline is number => deadline !== null).sort((a, b) => a - b);
      const science = getProjectScience(project.url, project.name);
      const applications = [...new Set(tasks.map((task) => task.application).filter((application): application is string => Boolean(application)))].slice(0, 2);
      const mcmTask = tasks.find(isMcmTask);
      return <article className="project-status-card" key={project.url} style={{ "--project-accent": projectColor(project.url) } as CSSProperties}>
        <div className="project-status-title"><span className="project-accent-dot" /><span className="project-status-icon"><ProjectIcon projectUrl={project.url} projectName={project.name} workUnitName={mcmTask?.name} /></span><strong title={project.name}>{project.name}</strong><span>{tasks.length} result{tasks.length === 1 ? "" : "s"}</span></div>
        <div className="project-status-metrics"><div><strong>{active.length}</strong><span>ACTIVE TASKS</span></div><div><strong>{progress === null ? "—" : `${Math.round(progress * 100)}%`}</strong><span>MEAN PROGRESS</span></div><div><strong>{deadlines.length ? formatDate(deadlines[0]) : "—"}</strong><span>NEXT DEADLINE</span></div></div>
        <div className={`project-progress-track ${active.length ? "has-active" : ""}`} role="img" aria-label={progress === null ? "No reported task progress" : `Mean task progress ${Math.round(progress * 100)} percent`}><span style={{ width: `${progress === null ? 0 : progress * 100}%` }} /></div>
        <div className="project-status-tags">{statusCounts.length ? statusCounts.map(({ status, count }) => <span key={status}>{status}<b>{count}</b></span>) : <span>No task results in this refresh</span>}</div>
        <div className="project-briefing">
          <div className="briefing-heading"><span>SCIENCE BRIEFING</span><span>{science ? "SOURCE LINKED" : "PROJECT CONTEXT"}</span></div>
          <p>{science?.summary ?? "BOINC reports this project as attached. A verified research description is not available here, so no experiment details are inferred."}</p>
          {applications.map((application) => <div className="briefing-application" key={application}><strong>{application}</strong><span>{science?.applicationSummary(application) ?? "Application name reported by BOINC; no verified application description is available here."}</span></div>)}
          {mcmTask && <div className="briefing-marker-note">MCM1 work-unit ID does not identify its specific marker.</div>}
          <a href={science?.scienceSourceUrl ?? project.url} target="_blank" rel="noreferrer">{science?.scienceSourceName ?? "Project homepage reported by BOINC"} ↗</a>
        </div>
      </article>;
    })}
  </section>;
}

function MetricCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: string; tone: string }) {
  return <article className="metric-card"><div className="metric-card-top"><span>{label}</span><span className={`metric-icon ${tone}`}><MetricIcon type={icon} /></span></div><div className={`metric-value ${tone === "muted" ? "muted-value" : ""}`}>{value}</div><div className="metric-detail">{detail}</div><div className={`metric-accent ${tone}`} /></article>;
}

function TaskToolbar({ snapshot, projectFilter, statusFilter, sortBy, onProjectFilter, onStatusFilter, onSortBy }: {
  snapshot: DashboardSnapshot; projectFilter: string; statusFilter: string; sortBy: string;
  onProjectFilter: (value: string) => void; onStatusFilter: (value: string) => void; onSortBy: (value: string) => void;
}) {
  return <div className="task-toolbar">
    <span className="task-count"><span className="task-count-light" />{snapshot.tasks.length} {snapshot.tasks.length === 1 ? "task" : "tasks"}</span>
    <div className="toolbar-controls">
      <label className="visually-hidden" htmlFor="filter-project">Filter by project</label>
      <select id="filter-project" value={projectFilter} onChange={(event) => onProjectFilter(event.target.value)}><option value="all">All projects</option>{snapshot.projects.map((project) => <option value={project.url} key={project.url}>{project.name}</option>)}</select>
      <label className="visually-hidden" htmlFor="filter-status">Filter by status</label>
      <select id="filter-status" value={statusFilter} onChange={(event) => onStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="running">Running</option><option value="waiting">Waiting / other</option></select>
      <label className="visually-hidden" htmlFor="sort-tasks">Sort tasks</label>
      <select id="sort-tasks" value={sortBy} onChange={(event) => onSortBy(event.target.value)}><option value="progress">Progress</option><option value="remaining">Time remaining</option><option value="name">Task name</option></select>
    </div>
  </div>;
}

function TaskCard({ task, index }: { task: BoincTask; index: number }) {
  const progress = task.completed ? 100 : task.progress === null ? null : Math.round(task.progress * 1000) / 10;
  const running = task.status === "Running";
  const statusTone = running ? "running" : task.completed ? "completed" : "waiting";
  const isMcm = isMcmTask(task);
  const displayName = isMcm ? `Mapping Cancer Markers - ${task.name}` : task.name;
  return <article className={`task-card ${running ? "is-running" : ""} ${task.completed ? "is-completed" : ""}`} style={{ "--card-index": Math.min(index, 12), "--project-accent": projectColor(task.projectUrl || task.projectName) } as CSSProperties & { "--card-index": number }}>
    <div className="task-card-main">
      <div className={`task-discipline-icon ${running ? "running" : "waiting"}`}><ProjectIcon projectUrl={task.projectUrl} projectName={task.projectName} workUnitName={task.name} application={task.application} running={running} /></div>
      <div className="task-title-block"><div className="task-project">{isMcm ? "World Community Grid" : task.projectName}<span className="project-separator">/</span>{isMcm ? "Mapping Cancer Markers" : task.application || "BOINC task"}</div><h3 title={displayName}>{displayName}</h3><div className="task-subline"><span className={`task-status ${statusTone}`}><i />{task.status}</span><span className="resource-pill">{resourceLabel(task)}</span>{task.schedulerWait && <span className="task-science-note" title={task.schedulerWaitReason || "BOINC is waiting to schedule this task."}>SCHEDULER WAIT</span>}{task.networkWait && <span className="task-science-note" title="BOINC is waiting for network access.">NETWORK WAIT</span>}{task.suspendedViaGui && <span className="task-science-note" title="This task was suspended through the BOINC interface.">PAUSED VIA BOINC</span>}{task.coprocMissing && <span className="task-science-note" title="A required coprocessor is unavailable.">COPROCESSOR MISSING</span>}{isMcm && <span className="task-science-note">MARKER NOT REPORTED</span>}</div></div>
      <div className="task-progress-ring"><ProgressRing value={progress} /><div className="ring-label">{progress === null ? "—" : `${progress.toFixed(progress % 1 === 0 ? 0 : 1)}%`}</div></div>
      <div className="task-progress-detail"><div className="progress-detail-top"><span>COMPLETION</span><span>{progress === null ? "Not reported" : `${progress.toFixed(progress % 1 === 0 ? 0 : 1)}%`}</span></div><div className="progress-track"><div className={`progress-fill ${task.completed ? "completed" : running ? "running" : "waiting"}`} style={{ width: `${progress ?? 0}%` }} /></div><div className="progress-detail-bottom"><span>{progress === null ? "Progress unavailable" : task.completed ? task.reported ? "Recently reported by BOINC" : "Ready to report" : "Work unit progress"}</span><span>{task.remainingSeconds === null ? "— remaining" : running ? `${formatDuration(task.remainingSeconds)} left` : `est. run time ${formatDuration(task.remainingSeconds)}`}</span></div></div>
    </div>
    <div className="task-card-footer"><span><span className="footer-label">{task.reported ? "COMPLETED" : "REPORT DEADLINE"}</span>{task.reported && task.completedAt !== null ? formatDate(task.completedAt) : task.reported ? "Recently" : task.deadline === null ? "Not provided" : formatDate(task.deadline)}</span><span className="task-id" title={task.name}>TASK ID · {shorten(task.name, 34)}</span></div>
  </article>;
}

function ProgressRing({ value }: { value: number | null }) {
  const radius = 22;
  const circumference = Math.PI * 2 * radius;
  const dash = value === null ? 0 : (Math.max(0, Math.min(value, 100)) / 100) * circumference;
  return <svg viewBox="0 0 56 56" className="progress-ring" aria-hidden="true"><circle className="ring-track" cx="28" cy="28" r={radius} /><circle className="ring-progress" cx="28" cy="28" r={radius} strokeDasharray={`${dash} ${circumference}`} transform="rotate(-90 28 28)" /></svg>;
}

function ConnectionAlert({ message, onRetry, onSettings }: { message: string; onRetry: () => void; onSettings?: () => void }) {
  return <div className="connection-alert"><span className="alert-symbol">!</span><div><strong>Couldn’t reach BOINC</strong><p>{message}</p></div><div className="alert-actions">{onSettings && <button className="text-button" onClick={onSettings}>Settings</button>}<button className="text-button" onClick={onRetry}>Retry</button></div></div>;
}

function DisconnectedPanel({ loading, onRetry, onSettings }: { loading: boolean; onRetry: () => void; onSettings?: () => void }) {
  return <div className="empty-state disconnected-state" aria-busy={loading}>
    <div className={`empty-illustration ${loading ? "is-loading" : ""}`}><div className="empty-orbit one" /><div className="empty-orbit two" /><span><OrbitIcon /></span><i /></div>
    <div className="eyebrow small"><span className="eyebrow-line" /> LOCAL CONNECTION</div>
    <h3>{loading ? "Looking for your BOINC client…" : "Your client will show up here."}</h3>
    <p>{loading ? "Checking the configured RPC port on this computer." : "Start the BOINC client, or check that the local GUI RPC port is correct."}</p>
    <div className="empty-actions"><button className="primary-button" onClick={onRetry} disabled={loading}><RefreshIcon spinning={loading} />{loading ? "Connecting" : "Try again"}</button>{onSettings && <button className="secondary-button" onClick={onSettings}>Connection settings</button>}</div>
  </div>;
}

function NoTasks() {
  return <div className="empty-state no-tasks-state"><div className="no-task-mark"><span>✳</span></div><div className="eyebrow small"><span className="eyebrow-line" /> READY FOR THE NEXT WORK UNIT</div><h3>No active tasks right now.</h3><p>BOINC is connected. New project work will appear here when it is available.</p></div>;
}

function EmptyFilter() {
  return <div className="empty-filter"><span>⌕</span><div><strong>No tasks match these filters.</strong><p>Try another project, status, or sort option.</p></div></div>;
}

function resourceLabel(task: BoincTask) {
  const raw = task.resource?.replace(/\s+/g, " ").trim();
  if (task.resourceKind === "gpu") return raw || "GPU";
  if (task.cpuCount !== null) return `${task.cpuCount} ${task.cpuCount === 1 ? "CPU" : "CPUs"}`;
  return raw || "CPU";
}

function suspendReasonLabel(reason: number) {
  const specialReasons: Record<number, string> = {
    4097: "not connected to Wi-Fi", 4098: "battery charge is low", 4099: "battery thermal protection", 4100: "BOINC GUI is not active",
  };
  if (specialReasons[reason]) return specialReasons[reason];
  const reasons: Array<[number, string]> = [
    [1, "on battery"], [2, "computer in use"], [4, "paused by user"], [8, "time of day"],
    [16, "CPU benchmarks"], [32, "disk space"], [64, "CPU throttling"], [128, "waiting for user inactivity"],
    [256, "startup delay"], [512, "exclusive app running"], [1024, "CPU busy"], [2048, "network quota"], [4096, "operating system"],
  ];
  const labels = reasons.filter(([bit]) => (reason & bit) === bit).map(([, label]) => label);
  return labels.join(", ") || `reason ${reason}`;
}

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.round(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

function formatDate(epochSeconds: number) {
  const date = new Date(epochSeconds * 1000);
  return Number.isNaN(date.getTime()) ? "Not provided" : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

type StatisticPoint = { at: number; value: number };
type StatisticSeries = { key: string; name: string; color: string; points: StatisticPoint[] };

function makeStatisticsSeries(history: ContributionHistory, range: "week" | "month" | "all", measure: ContributionMeasure): { series: StatisticSeries[]; dates: number[] } {
  const now = Date.now();
  const windowMs = range === "week" ? 7 * 86_400_000 : range === "month" ? 30 * 86_400_000 : Number.POSITIVE_INFINITY;
  const start = Math.max(range === "all" ? 0 : now - windowMs, history.trackingStartedAt ? Date.parse(history.trackingStartedAt) : 0);
  const end = now;
  if (measure !== "units") {
    const creditField = measure === "hostCredit" ? "hostTotalCredit" : "userTotalCredit";
    const snapshots = history.snapshots.map((snapshot) => ({ at: Date.parse(snapshot.capturedAt), projects: snapshot.projects })).filter((snapshot) => snapshot.at >= start && snapshot.at <= end);
    const projectMap = new Map<string, { name: string; points: StatisticPoint[]; latest: number }>();
    for (const snapshot of snapshots) for (const project of snapshot.projects) {
      const credit = project[creditField];
      if (credit === null) continue;
      const value = projectMap.get(project.url) ?? { name: project.name, points: [], latest: credit };
      value.points.push({ at: snapshot.at, value: credit });
      value.latest = credit;
      projectMap.set(project.url, value);
    }
    const series = [...projectMap.entries()].map(([key, item]) => ({ key, name: item.name, color: projectColor(key), points: item.points })).sort((a, b) => (projectMap.get(b.key)?.latest ?? 0) - (projectMap.get(a.key)?.latest ?? 0)).slice(0, 6);
    return { series, dates: [start, ...series.flatMap((item) => item.points.map((point) => point.at)), end] };
  }

  const events = history.completions;
  const projectMap = new Map<string, { name: string; events: number[] }>();
  for (const event of events) {
    const item = projectMap.get(event.projectUrl) ?? { name: event.projectName, events: [] };
    const completionAt = Date.parse(event.completedAt ?? event.observedAt);
    item.events.push(completionAt);
    projectMap.set(event.projectUrl, item);
  }
  const dates = [...new Set([start, ...events.map((event) => Date.parse(event.completedAt ?? event.observedAt)).filter((at) => at >= start && at <= end), end])].sort((a, b) => a - b);
  const series = [...projectMap.entries()].map(([key, item]) => ({
    key,
    name: item.name,
    color: projectColor(key),
    points: dates.map((at) => ({ at, value: item.events.filter((eventAt) => eventAt <= at).length })),
  })).sort((a, b) => (b.points.at(-1)?.value ?? 0) - (a.points.at(-1)?.value ?? 0)).slice(0, 6);
  return { series, dates };
}

function ContributionChart({ series, dates }: { series: StatisticSeries[]; dates: number[] }) {
  const width = 900;
  const height = 300;
  const left = 65;
  const right = 22;
  const top = 24;
  const bottom = 43;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const allPoints = series.flatMap((item) => item.points);
  let low = Math.min(...allPoints.map((point) => point.value));
  let high = Math.max(...allPoints.map((point) => point.value));
  if (low === high) { const pad = Math.max(Math.abs(high) * 0.04, 1); low = Math.max(0, low - pad); high += pad; }
  const range = Math.max(1, high - low);
  const minDate = Math.min(...dates);
  const maxDate = Math.max(...dates);
  const x = (at: number) => left + ((at - minDate) / Math.max(1, maxDate - minDate)) * plotWidth;
  const y = (value: number) => top + ((high - value) / range) * plotHeight;
  const gridValues = [high, low + range / 2, low];
  const dateLabel = (at: number) => new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
  return <div className="chart-scroll"><svg className="contribution-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Line chart comparing ${series.map((item) => item.name).join(", ")}`}>
    <title>Contribution history by project</title>
    <desc>Line chart of recorded project values over time. Each line uses the measure selected above.</desc>
    {gridValues.map((value, index) => <g key={index}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} className="chart-gridline" /><text x={left - 10} y={y(value) + 4} textAnchor="end" className="chart-axis-label">{formatAxisValue(value)}</text></g>)}
    <text x={left} y={height - 11} className="chart-axis-label">{dateLabel(minDate)}</text><text x={width - right} y={height - 11} textAnchor="end" className="chart-axis-label">{dateLabel(maxDate)}</text>
    {series.map((item) => {
      const d = item.points.map((point, index) => `${index ? "L" : "M"} ${x(point.at).toFixed(2)} ${y(point.value).toFixed(2)}`).join(" ");
      return <g key={item.key}><path d={d} pathLength={1} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />{item.points.map((point) => <circle key={`${point.at}-${point.value}`} cx={x(point.at)} cy={y(point.value)} r="3.4" fill={item.color}><title>{item.name}: {point.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} · {dateLabel(point.at)}</title></circle>)}</g>;
    })}
  </svg></div>;
}

function calculateProjection(history: ContributionHistory, measure: ContributionMeasure): { value: number; days: number } | null {
  if (history.snapshots.length < 2 || !history.trackingStartedAt) return null;
  const ordered = [...history.snapshots].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const first = ordered[0];
  const last = ordered.at(-1)!;
  const days = (Date.parse(last.capturedAt) - Date.parse(first.capturedAt)) / 86_400_000;
  if (days < 7) return null;
  if (measure === "units") {
    const startAt = Date.parse(first.capturedAt);
    const endAt = Date.parse(last.capturedAt);
    const observedEvents = history.completions.filter((event) => {
      const at = Date.parse(event.completedAt ?? event.observedAt);
      return at >= startAt && at <= endAt;
    }).length;
    const value = observedEvents * 30 / days;
    return value > 0 ? { value, days: Math.round(days) } : null;
  }
  const creditField = measure === "hostCredit" ? "hostTotalCredit" : "userTotalCredit";
  const firstCredits = new Map(first.projects.filter((project) => project[creditField] !== null).map((project) => [project.url, project[creditField] as number]));
  const increase = last.projects.reduce((sum, project) => {
    const startingCredit = firstCredits.get(project.url);
    const endingCredit = project[creditField];
    return startingCredit === undefined || endingCredit === null ? sum : sum + endingCredit - startingCredit;
  }, 0);
  const value = increase * 30 / days;
  return value > 0 ? { value, days: Math.round(days) } : null;
}

function measureLabel(measure: ContributionMeasure) {
  return measure === "hostCredit" ? "BOINC host credit" : measure === "accountCredit" ? "BOINC account credit" : "Completed task results";
}

function storedChoice(key: string, choices: readonly string[], fallback: string): string {
  const stored = localStorage.getItem(key);
  return stored && choices.includes(stored) ? stored : fallback;
}

function formatCredit(value: number) {
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function formatAxisValue(value: number) {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(0)}k`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function playMilestoneSound() {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 680;
    gain.gain.value = 0.035;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.12);
    window.setTimeout(() => void context.close(), 250);
  } catch { /* Audio is optional; visual status remains available. */ }
}

function shorten(value: string, length: number) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function OrbitIcon() {
  return <svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="5" fill="currentColor" /><ellipse cx="24" cy="24" rx="19" ry="8.5" stroke="currentColor" strokeWidth="1.4" transform="rotate(-35 24 24)" /><ellipse cx="24" cy="24" rx="19" ry="8.5" stroke="currentColor" strokeWidth="1.4" transform="rotate(38 24 24)" /><circle cx="37.4" cy="14.5" r="2.7" fill="#9CEBDE" /></svg>;
}

function NavIcon({ index }: { index: number }) {
  const paths = [
    <><rect x="3.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.4" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.4" /></>,
    <><path d="M4 17.5V6.5m0 11h16" /><path d="m7 14 4-4 3 2 6-7" /><circle cx="20" cy="5" r="2" /></>,
    <><path d="M4 19V5m0 14h16" /><path d="m7 15 4-4 3 2 5-7" /></>,
    <><path d="M12 3.5 14.5 9l6 1-4.3 4.2 1 6-5.2-2.8-5.2 2.8 1-6L3.5 10l6-1L12 3.5Z" /></>,
    <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5M10.5 7v7m-3.5-3.5h7" /></>,
    <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 8h8v8H8zM8 1.8v2.4m8-2.4v2.4m-8 15.6v2.4m8-2.4v2.4M1.8 8h2.4m15.6 0h2.4M1.8 16h2.4m15.6 0h2.4" /></>,
    <><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2.5 19v-2a5.5 5.5 0 0 1 11 0v2m0 0v-2a5.5 5.5 0 0 1 8 0v2" /></>,
    <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.6-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.9L6.7 12l1.4-2.4 1.7.6a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.6 1.4 2.4-1.4 1.1a8 8 0 0 1 0 1.9Z" transform="translate(-1.5 -1.5) scale(.9)" /></>,
  ];
  return <svg viewBox="0 0 24 24" className="nav-icon" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[index]}</svg>;
}

function MetricIcon({ type }: { type: string }) {
  if (type === "projects") return <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7.5" /><path d="M3 12h18M12 4.5c2.2 2 3.2 4.5 3.2 7.5s-1 5.5-3.2 7.5c-2.2-2-3.2-4.5-3.2-7.5s1-5.5 3.2-7.5Z" /></svg>;
  if (type === "running") return <svg viewBox="0 0 24 24" fill="none"><path d="m8 5 11 7-11 7V5Z" /></svg>;
  if (type === "waiting") return <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></svg>;
  return <svg viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="12" rx="2" /><path d="M9 20h6m-3-3v3M8 9h8m-8 4h5" /></svg>;
}

function isMcmTask(task: Pick<BoincTask, "name" | "application" | "projectName" | "projectUrl">) {
  return /^MCM1_/i.test(task.name) || /mapping cancer markers/i.test(task.application ?? "");
}

function ProjectIcon({ projectUrl, projectName, workUnitName, application, running = false }: {
  projectUrl: string; projectName: string; workUnitName?: string; application?: string | null; running?: boolean;
}) {
  if (isMcmTask({ name: workUnitName ?? "", application: application ?? null, projectName, projectUrl })) {
    return <img className="mcm-protein-icon" src="/science/mcm-protein.jpg" alt="" title="Molecular-structure illustration; not specific to this work unit" />;
  }
  return <TaskGlyph running={running} />;
}

function TaskGlyph({ running }: { running: boolean }) {
  return <svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="12.5" stroke="currentColor" strokeWidth="1" opacity=".32" /><circle cx="20" cy="20" r="7.5" stroke="currentColor" strokeWidth="1" opacity=".52" /><circle cx="20" cy="20" r="2.8" fill="currentColor" /><ellipse cx="20" cy="20" rx="17" ry="6" stroke="currentColor" strokeWidth="1" transform="rotate(-34 20 20)" opacity={running ? ".8" : ".35"} /><circle cx="32.5" cy="12.7" r="2" fill="currentColor" /></svg>;
}

function RefreshIcon({ spinning = false }: { spinning?: boolean }) {
  return <svg className={`refresh-icon ${spinning ? "spinning" : ""}`} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.8-3L3 11m0-5v5h5m-4 2a8 8 0 0 0 14.8 3L21 13m0 5v-5h-5" /></svg>;
}

function LockIcon() {
  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" /></svg>;
}

export default App;
