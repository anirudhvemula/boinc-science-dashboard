import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Section } from "./types";
import { formatFlops, formatPercent, runModeLabel, suspendReasonLabel, totalPeakFlops } from "./lib/format";
import { fontScaleOptions } from "./lib/settings";
import { useBoincSnapshot } from "./hooks/useBoincSnapshot";
import { useSettings } from "./hooks/useSettings";
import { useHistory } from "./hooks/useHistory";
import { SettingsProvider } from "./context/SettingsContext";
import { SettingsPage } from "./pages/SettingsPage";
import { CommunityPage, DashboardPage, ExperimentsPage, HardwarePage, ImpactPage, SciencePage, StatisticsPage } from "./pages/Pages";
import { NavIcon, OrbitIcon, RefreshIcon } from "./components/Shared";
import { taskGroup } from "./components/TaskComponents";

const navigation: Array<{ section: Section; icon: ReactNode }> = [
  { section: "Dashboard", icon: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.4" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.4" /></> },
  { section: "Experiments", icon: <><path d="M4 17.5V6.5m0 11h16" /><path d="m7 14 4-4 3 2 6-7" /><circle cx="20" cy="5" r="2" /></> },
  { section: "Statistics", icon: <><path d="M4 19V5m0 14h16" /><path d="m7 15 4-4 3 2 5-7" /></> },
  { section: "My Impact", icon: <path d="M12 3.5 14.5 9l6 1-4.3 4.2 1 6-5.2-2.8-5.2 2.8 1-6L3.5 10l6-1L12 3.5Z" /> },
  { section: "Explore Science", icon: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5M10.5 7v7m-3.5-3.5h7" /></> },
  { section: "Hardware", icon: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 8h8v8H8zM8 1.8v2.4m8-2.4v2.4m-8 15.6v2.4m8-2.4v2.4M1.8 8h2.4m15.6 0h2.4M1.8 16h2.4m15.6 0h2.4" /></> },
  { section: "Community", icon: <><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2.5 19v-2a5.5 5.5 0 0 1 11 0v2m0 0v-2a5.5 5.5 0 0 1 8 0v2" /></> },
  { section: "Settings", icon: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.6-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.9L6.7 12l1.4-2.4 1.7.6a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.6 1.4 2.4-1.4 1.1a8 8 0 0 1 0 1.9Z" transform="translate(-1.5 -1.5) scale(.9)" /></> },
];
function App() {
  const [section, setSection] = useState<Section>("Dashboard");
  const [projectFilter, setProjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("unreported");
  const [sortBy, setSortBy] = useState("progress");
  const settings = useSettings();
  const {
    port, portDraft, setPortDraft, connectionInputError, commitPort,
    fontScale, setFontScale, motionMode, setMotionMode,
    milestoneSound, setMilestoneSound, milestoneSoundRef,
    desktopNotifications, updateDesktopNotifications, notificationError,
    closeToTray, updateCloseToTray, closeBehaviorError,
    autostart, updateAutostart, autostartError,
  } = settings;
  const appVisibleRef = useRef(!document.hidden);
  const { history, message: historyMessage, milestoneMessage, dismissMilestone, exportHistory, importHistory } = useHistory({ appVisibleRef, milestoneSoundRef });
  const { snapshot, error, loading, lastUpdated, appVersion, refresh } = useBoincSnapshot(port);

  useEffect(() => {
    let cancelled = false;
    const applyVisibility = (visible: boolean) => { appVisibleRef.current = visible; document.documentElement.dataset.visible = String(visible); };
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

  const tasks = useMemo(() => snapshot?.tasks ?? [], [snapshot]);
  const runningCount = tasks.filter((task) => task.status === "Running").length;
  const readyCount = tasks.filter((task) => taskGroup(task) === "ready").length;
  const runningTasks = tasks.filter((task) => taskGroup(task) === "running");
  const cpuTaskCount = runningTasks.filter((task) => task.resourceKind === "cpu").length;
  const gpuTaskCount = runningTasks.filter((task) => task.resourceKind === "gpu").length;

  const filteredTasks = useMemo(() => {
    const visible = tasks.filter((task) => {
      const matchesProject = projectFilter === "all" || task.projectUrl === projectFilter;
      const group = taskGroup(task);
      const matchesStatus = statusFilter === "all" || (statusFilter === "unreported" ? group !== "reported" : statusFilter === group);
      return matchesProject && matchesStatus;
    });
    return visible.sort((a, b) => {
      const groupOrder = { running: 0, ready: 1, reported: 2 };
      if (groupOrder[taskGroup(a)] !== groupOrder[taskGroup(b)]) return groupOrder[taskGroup(a)] - groupOrder[taskGroup(b)];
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
          {navigation.map(({ section: item, icon }) => (
            <button className={`nav-item ${section === item ? "active" : ""}`} key={item} onClick={() => setSection(item)} aria-label={item} aria-current={section === item ? "page" : undefined} title={item}>
              <NavIcon>{icon}</NavIcon>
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
          <span className="app-version">DASHBOARD · {appVersion}</span>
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

        {milestoneMessage && <div className="milestone-toast" role="status"><span>✦</span> Milestone recorded · {milestoneMessage}<button onClick={dismissMilestone} aria-label="Dismiss milestone">×</button></div>}

        {section === "Dashboard" && <DashboardPage
          snapshot={snapshot}
          error={error}
          loading={loading}
          lastUpdated={lastUpdated}
          tasks={filteredTasks}
          runningCount={runningCount}
          readyCount={readyCount}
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
        {section === "Hardware" && <HardwarePage snapshot={snapshot} />}
        {section === "Community" && <CommunityPage />}
        {section === "Settings" && <SettingsProvider value={{
          port: portDraft,
          error: connectionInputError ?? error,
          fontScale,
          motionMode,
          milestoneSound,
          desktopNotifications,
          closeToTray,
          closeBehaviorError,
          notificationError,
          autostart,
          autostartError,
          onPort: setPortDraft,
          onCommitPort: () => commitPort(portDraft),
          onRefresh: () => { if (commitPort(portDraft)) void refresh(false, portDraft); },
          onFontScale: setFontScale,
          onMotionMode: setMotionMode,
          onMilestoneSound: setMilestoneSound,
          onDesktopNotifications: updateDesktopNotifications,
          onCloseToTray: updateCloseToTray,
          onAutostart: updateAutostart,
        }}><SettingsPage /></SettingsProvider>}
        <footer className={`telemetry-dock ${snapshot ? "connected" : "disconnected"}`} role="group" aria-label="Live BOINC status and resource task allocations">
          <span className="telemetry-client"><i />{snapshot ? error ? "BOINC STALE" : "BOINC ACTIVE" : "BOINC OFFLINE"}</span>
          <span className="telemetry-divider" aria-hidden="true" />
          <strong>{snapshot ? `${runningCount} ${runningCount === 1 ? "TASK" : "TASKS"} RUNNING` : "Waiting for local client"}</strong>
          {snapshot && <><span className="telemetry-divider" aria-hidden="true" /><span className="telemetry-resource">CPU tasks <b>{cpuTaskCount}</b></span><span className="telemetry-resource">GPU tasks <b>{gpuTaskCount}</b></span>{snapshot.clientStatus?.taskSuspendReason ? <span className="telemetry-resource" title={`BOINC suspend reason ${snapshot.clientStatus.taskSuspendReason}`}>Computation paused <b>{suspendReasonLabel(snapshot.clientStatus.taskSuspendReason)}</b></span> : null}<span className="telemetry-resource">CPU mode <b>{runModeLabel(snapshot.clientStatus?.taskMode)}</b></span><span className="telemetry-resource">GPU mode <b>{runModeLabel(snapshot.clientStatus?.gpuMode)}</b></span><span className="telemetry-divider" aria-hidden="true" /><span className="telemetry-resource" title="Locally measured system CPU utilization.">CPU load <b>{formatPercent(snapshot.hardwareTelemetry.cpuUsagePercent)}</b></span><span className="telemetry-resource" title="Average NVIDIA GPU utilization from NVML. Unavailable without a supported NVIDIA driver.">NVIDIA load <b>{formatPercent(snapshot.hardwareTelemetry.nvidiaGpuUsagePercent)}</b></span><span className="telemetry-resource" title="BOINC reported peak hardware capability; this is not measured live throughput.">Peak <b>{formatFlops(totalPeakFlops(snapshot.hostInfo))}</b></span></>}
          <span className="telemetry-limit">Local CPU · optional NVIDIA reading · BOINC peak capability</span>
        </footer>
      </main>
    </div>
  );
}

export default App;

