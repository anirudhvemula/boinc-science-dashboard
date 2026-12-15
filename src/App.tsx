import { HealthCenter } from "./pages/Monitoring";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Section } from "./types";
import { formatFlops, formatPercent, runModeLabel, suspendReasonLabel, totalEstimatedFlops } from "./lib/format";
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
  { section: "Health Center", icon: <path d="M2 12h5l3-8 4 16 3-8h5" /> },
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
  const [sortBy, setSortBy] = useState("deadline");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wallboard, setWallboard] = useState(false);
  const [ambientPlaying, setAmbientPlaying] = useState(false);
  const [displayError, setDisplayError] = useState<string | null>(null);
  const settings = useSettings();
  const {
    port, portDraft, setPortDraft, connectionInputError, commitPort,
    fontScale, setFontScale, motionMode, setMotionMode,
    milestoneSound, setMilestoneSound, milestoneSoundRef,
    desktopNotifications, updateDesktopNotifications, notificationError,
    closeToTray, updateCloseToTray, closeBehaviorError,
    autostart, updateAutostart, autostartError,
    numberFormat, setNumberFormat, ambientSound, setAmbientSound,
    remoteTelemetry, remoteGeneration, remotePending, sessionRef, updateRemoteTelemetry, remoteEndpoint, setRemoteEndpoint,
    remoteToken, setRemoteToken, remoteError, remotePreview, createRemotePreview,
    remoteDestination, setRemoteDestination, remoteGistId, setRemoteGistId,
    remoteGistPublic, setRemoteGistPublic, remoteIntervalMinutes, setRemoteIntervalMinutes,
  } = settings;
  const appVisibleRef = useRef(!document.hidden);
  const { history, message: historyMessage, milestoneMessage, dismissMilestone, exportHistory, importHistory } = useHistory({ desktopNotifications, appVisibleRef, milestoneSoundRef });
  const { snapshot, error, loading, lastUpdated, refresh, telemetrySeries, alerts, rows, dismiss } = useBoincSnapshot(port, desktopNotifications);
  const sleeping = useRef(false);
  const displayPower = useCallback((awake: boolean) => {
    sleeping.current = !awake;
    setDisplayError(null);
    void invoke("set_display_power", { awake }).catch(reason => {
      sleeping.current = false;
      setDisplayError(String(reason));
    });
  }, []);
  useEffect(() => {
    const wake = () => {
      if (sleeping.current) displayPower(true);
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "focus"];
    events.forEach(name => window.addEventListener(name, wake, true));
    return () => events.forEach(name => window.removeEventListener(name, wake, true));
  }, [displayPower]);
  const [lastPush, setLastPush] = useState<{ generation: number; message: string } | null>(null);
  const remoteStatus = !remoteTelemetry ? null : lastPush?.generation === remoteGeneration
    ? lastPush.message : `Enabled · Rust will update every ${remoteIntervalMinutes} minutes.`;
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    if (!isTauri()) return;
    void listen<{ generation: number; ok: boolean; waiting?: boolean; destination?: string; gistId?: string; htmlUrl?: string; error?: string }>("remote-telemetry-status", (event) => {
      const status = event.payload;
      if (cancelled || status.generation !== sessionRef.current) return;
      const setRemoteStatus = (message: string) => setLastPush({ generation: status.generation, message });
      if (status.waiting) { setRemoteStatus(status.error ?? "Waiting for BOINC."); return; }
      if (!status.ok) { setRemoteStatus(`Remote update failed: ${status.error ?? "Unknown error"}`); return; }
      if (status.gistId) setRemoteGistId(status.gistId);
      setRemoteStatus(status.htmlUrl
        ? `Gist updated · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${status.htmlUrl}`
        : `Snapshot sent · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`);
    }).then((stop) => { if (cancelled) stop(); else unlisten = stop; }).catch(() => undefined);
    return () => { cancelled = true; unlisten?.(); };
  }, [setRemoteGistId, sessionRef]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (isTauri()) {
        const currentWindow = getCurrentWindow();
        const next = !await currentWindow.isFullscreen();
        await currentWindow.setFullscreen(next);
        setIsFullscreen(next);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch { setDisplayError("Fullscreen is unavailable in this window."); }
  }, []);
  const leaveFullscreen = useCallback(async () => {
    try {
      if (isTauri()) await getCurrentWindow().setFullscreen(false);
      else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { setDisplayError("Unable to exit fullscreen."); return; }
    setIsFullscreen(false);
  }, []);
  const toggleWallboard = useCallback(async () => {
    const next = !wallboard;
    setWallboard(next);
    if (next && !isFullscreen) await toggleFullscreen();
    if (!next && isFullscreen) await leaveFullscreen();
  }, [wallboard, isFullscreen, toggleFullscreen, leaveFullscreen]);

  useEffect(() => {
    let cancelled = false;
    const syncFullscreen = async () => {
      if (isTauri()) {
        try { setIsFullscreen(await getCurrentWindow().isFullscreen()); } catch { /* Window may close while state is syncing. */ }
      } else setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onFullscreenChange = () => { if (!isTauri()) { setIsFullscreen(Boolean(document.fullscreenElement)); if (!document.fullscreenElement) setWallboard(false); } };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F11") { event.preventDefault(); void toggleFullscreen(); }
      if (event.key === "Escape") {
        if (wallboard) setWallboard(false);
        void leaveFullscreen();
      }
    };
    let resizeTimer: number | undefined;
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      const currentWindow = getCurrentWindow();
      void currentWindow.isFullscreen().then((value) => { if (!cancelled) setIsFullscreen(value); }).catch(() => undefined);
      void currentWindow.onResized(() => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => void syncFullscreen(), 120); }).then((stop) => { if (cancelled) stop(); else unlisten = stop; }).catch(() => undefined);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("keydown", onKeyDown);
    return () => { cancelled = true; window.clearTimeout(resizeTimer); unlisten?.(); document.removeEventListener("fullscreenchange", onFullscreenChange); window.removeEventListener("keydown", onKeyDown); };
  }, [wallboard, toggleFullscreen, leaveFullscreen]);


  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => {
    const player = audio.current;
    audio.current = null;
    player?.pause();
  }, []);

  const resumeOnRestore = useRef(false);
  const playAmbient = useCallback((enabled: boolean) => {
    resumeOnRestore.current = false;
    if (!enabled) {
      audio.current?.pause();
      setAmbientPlaying(false);
      return;
    }
    // Vite emits the original MP3 into dist, which Tauri embeds in the executable.
    if (!audio.current) {
      const player = new Audio(new URL("../velariomusic-technology-ambient-613800.mp3", import.meta.url).href);
      player.loop = true;
      player.volume = 0.20;
      player.onplaying = () => {
        if (audio.current === player && !player.paused) setAmbientPlaying(true);
      };
      player.onpause = () => {
        if (audio.current === player && player.paused) setAmbientPlaying(false);
      };
      player.onerror = () => {
        if (audio.current !== player) return;
        audio.current = null;
        setAmbientPlaying(false);
        setDisplayError("Could not load Technology Ambient. Press the speaker to retry.");
      };
      audio.current = player;
    }
    const player = audio.current;
    void player.play().catch(reason => {
      if (audio.current !== player || reason?.name === "AbortError") return;
      setAmbientPlaying(false);
      setDisplayError("Music could not start. Press the speaker to retry.");
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const applyVisibility = (visible: boolean) => {
      if (cancelled) return;
      appVisibleRef.current = visible;
      document.documentElement.dataset.visible = String(visible);
      const player = audio.current;
      if (!visible && player && !player.paused) {
        resumeOnRestore.current = true;
        player.pause();
        setAmbientPlaying(false);
      } else if (visible && resumeOnRestore.current && player) {
        playAmbient(true);
      }
    };
    const onVisibilityChange = () => applyVisibility(!document.hidden);
    applyVisibility(!document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);
    let unlisten: (() => void) | undefined;
    if (isTauri()) void listen<boolean>("app-window-visibility", (event) => applyVisibility(event.payload)).then((stop) => {
      if (cancelled) stop(); else unlisten = stop;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlisten?.();
    };
  }, [playAmbient]);

  const tasks = useMemo(() => snapshot?.tasks ?? [], [snapshot]);
  const runningTasks = tasks.filter((task) => taskGroup(task) === "running");
  const runningCount = runningTasks.length;
  const readyCount = tasks.filter((task) => taskGroup(task) === "ready").length;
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
      const groupOrder = { error: -1, running: 0, ready: 1, reported: 2 };
      if (groupOrder[taskGroup(a)] !== groupOrder[taskGroup(b)]) return groupOrder[taskGroup(a)] - groupOrder[taskGroup(b)];
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "deadline") return (a.deadline ?? Number.POSITIVE_INFINITY) - (b.deadline ?? Number.POSITIVE_INFINITY);
      if (sortBy === "remaining") return (a.remainingSeconds ?? Number.POSITIVE_INFINITY) - (b.remainingSeconds ?? Number.POSITIVE_INFINITY);
      return (b.progress ?? -1) - (a.progress ?? -1);
    });
  }, [tasks, projectFilter, statusFilter, sortBy]);

  return (
    <div className={`app-shell ${wallboard ? "wallboard-mode" : ""} ${isFullscreen ? "fullscreen-mode" : ""}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><OrbitIcon /></div>
          <div>
            <div className="brand-title">BOINC <span>SCIENCE</span></div>
            <div className="brand-subtitle">VOLUNTEER COMPUTING</div>
          </div>
        </div>

        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(({ section: item, icon }) => (
            <button className={`nav-item ${section === item ? "active" : ""}`} key={item} onClick={() => setSection(item)} aria-label={item === "Health Center" && alerts.length ? item + ", " + alerts.length + " alerts" : item} aria-current={section === item ? "page" : undefined} title={item}>
              <NavIcon>{icon}</NavIcon>
              <span>{item}{item === "Health Center" && alerts.length > 0 ? " (" + alerts.length + ")" : ""}</span>
              {item === "Dashboard" && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className={`connection-card ${snapshot && !error ? "connected" : "disconnected"}`}>
          <div className="connection-card-top">
            <span className="connection-light" />
            <span>{snapshot && !error ? "Client connected" : loading && !snapshot ? "Connecting" : "BOINC Disconnected"}</span>
          </div>
          <p>{snapshot ? snapshot.endpoint : "Waiting for local BOINC"}</p>
          <button className="connection-settings" onClick={() => setSection("Settings")}>Connection settings <span>↗</span></button>
        </div>

      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>BOINC SCIENCE</span><span className="breadcrumb-slash">/</span><strong>{section.toUpperCase()}</strong></div>
          <div className="topbar-actions">
            <label className="topbar-scale-control"><span aria-hidden="true">Aa</span><select aria-label="Text size" title="Change text size" value={fontScale} onChange={(event) => setFontScale(event.target.value as typeof fontScale)}>{fontScaleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <div className={`live-status ${snapshot && !error ? "online" : "offline"}`}>
              <span className="status-pulse" />
              {snapshot && !error ? !isTauri() ? "Simulated BOINC data" : runningCount ? "BOINC Running ~ Live Data" : "BOINC Connected" : loading && !snapshot ? "Connecting to BOINC" : "BOINC Disconnected"}
            </div>
            <button className="icon-button refresh-button" onClick={() => void refresh()} aria-label="Refresh BOINC data" title="Refresh now" disabled={loading}>
              <RefreshIcon spinning={loading} />
            </button>
            <button className={`icon-button wallboard-button ${wallboard ? "active-mode" : ""}`} onClick={() => void toggleWallboard()} aria-label={wallboard ? "Exit wallboard mode" : "Enter wallboard mode"} title={wallboard ? "Exit Wallboard / Zen" : "Wallboard / Zen"}><ToolIcon path="M5 3v8m0 4v6M12 3v3m0 4v11M19 3v11m0 4v3M2 13h6M9 8h6M16 16h6" /></button>
            <button className="icon-button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"} title={isFullscreen ? "Exit fullscreen (F11 / Esc)" : "Fullscreen (F11)"}><ToolIcon path={isFullscreen ? "M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6" : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"} /></button>
            {ambientSound && <button className={`icon-button ${ambientPlaying ? "active-mode" : ""}`} onClick={() => playAmbient(!ambientPlaying)} aria-label={ambientPlaying ? "Pause ambient music" : "Play ambient music"} title={ambientPlaying ? "Pause ambient music" : "Play ambient music"}><ToolIcon path={ambientPlaying ? "M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12" : "M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5"} /></button>}
            {isTauri() && /Windows/i.test(navigator.userAgent) && <button className="icon-button display-off-button" onClick={event => { event.currentTarget.blur(); displayPower(false); }} aria-label="Turn off display" title="Turn off the monitor"><ToolIcon path="M3 4h18v13H3zM12 17v3m-5 0h10" /></button>}
          </div>
        </header>
        {loading && <div className="refresh-progress" role="progressbar" aria-label="Loading BOINC data" aria-valuetext="Loading"><span /></div>}

        {milestoneMessage && <div className="milestone-toast" role="status"><span>✦</span> Milestone recorded · {milestoneMessage}<button onClick={dismissMilestone} aria-label="Dismiss milestone">×</button></div>}
        {displayError && <div className="milestone-toast" role="status"><span>!</span> {displayError}<button onClick={() => setDisplayError(null)} aria-label="Dismiss display error">×</button></div>}

        {section === "Dashboard" && <DashboardPage
          snapshot={snapshot}
          history={history}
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
        {section === "Health Center" && <HealthCenter rows={rows} dismiss={dismiss} snapshot={snapshot} alerts={alerts} error={error} />}
        {section === "Statistics" && <StatisticsPage history={history} />}
        {section === "My Impact" && <ImpactPage snapshot={snapshot} history={history} message={historyMessage} numberFormat={numberFormat} onExport={exportHistory} onImport={importHistory} onStatistics={() => setSection("Statistics")} />}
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
          numberFormat,
          ambientSound,
          remoteTelemetry, remotePending,
          remoteEndpoint,
          remoteToken,
          remoteDestination,
          remoteGistId,
          remoteGistPublic,
          remoteIntervalMinutes,
          remoteError,
          remotePreview,
          remoteStatus,
          onPort: setPortDraft,
          onCommitPort: () => commitPort(portDraft),
          onRefresh: () => { if (commitPort(portDraft)) void refresh(false, portDraft); },
          onFontScale: setFontScale,
          onMotionMode: setMotionMode,
          onMilestoneSound: setMilestoneSound,
          onDesktopNotifications: updateDesktopNotifications,
          onCloseToTray: updateCloseToTray,
          onAutostart: updateAutostart,
          onNumberFormat: setNumberFormat,
          onAmbientSound: (enabled) => { setAmbientSound(enabled); playAmbient(enabled); },
          onRemoteTelemetry: updateRemoteTelemetry,
          onRemoteEndpoint: setRemoteEndpoint,
          onRemoteToken: setRemoteToken,
          onRemoteDestination: setRemoteDestination,
          onRemoteGistId: setRemoteGistId,
          onRemoteGistPublic: setRemoteGistPublic,
          onRemoteIntervalMinutes: setRemoteIntervalMinutes,
          onRemotePreview: () => { void createRemotePreview(snapshot); },
        }}><SettingsPage /></SettingsProvider>}
        <footer className={`telemetry-dock ${snapshot && !error ? "connected" : "disconnected"}`} role="group" aria-label="Live BOINC status and resource task allocations">
          <span className="telemetry-client"><i />{snapshot && !error ? !isTauri() ? "DEMO" : runningCount ? "BOINC ACTIVE" : "BOINC CONNECTED" : loading && !snapshot ? "CONNECTING" : "BOINC DISCONNECTED"}</span>
          <span className="telemetry-divider" aria-hidden="true" />
          <strong>{snapshot ? `${runningCount} ${runningCount === 1 ? "TASK" : "TASKS"} RUNNING` : "Waiting for local client"}</strong>
          {snapshot && <><span className="telemetry-divider" aria-hidden="true" /><span className="telemetry-resource">CPU tasks <b>{cpuTaskCount}</b></span><span className="telemetry-resource">GPU tasks <b>{gpuTaskCount}</b></span>{snapshot.clientStatus?.taskSuspendReason ? <span className="telemetry-resource secondary-telemetry" title={`BOINC suspend reason ${snapshot.clientStatus.taskSuspendReason}`}>Paused <b>{suspendReasonLabel(snapshot.clientStatus.taskSuspendReason)}</b></span> : null}<span className="telemetry-resource secondary-telemetry">CPU mode <b>{runModeLabel(snapshot.clientStatus?.taskMode)}</b></span><span className="telemetry-resource secondary-telemetry">GPU mode <b>{runModeLabel(snapshot.clientStatus?.gpuMode)}</b></span><span className="telemetry-divider secondary-telemetry" aria-hidden="true" /><span className="telemetry-resource" title="Locally measured system CPU utilization.">CPU <b>{formatPercent(snapshot.hardwareTelemetry.cpuUsagePercent)}</b><Sparkline values={telemetrySeries.cpu} tone="cpu" /></span><span className="telemetry-resource" title="Average NVIDIA GPU utilization from NVML. Unavailable without a supported NVIDIA driver.">GPU <b>{formatPercent(snapshot.hardwareTelemetry.nvidiaGpuUsagePercent)}</b><Sparkline values={telemetrySeries.gpu} tone="gpu" /></span><span className="telemetry-resource secondary-telemetry" title="CPU benchmark plus GPU estimates across devices. Actual throughput varies.">Est. <b>{formatFlops(totalEstimatedFlops(snapshot.hostInfo))}</b></span></>}
          <span className="telemetry-limit">Local CPU · optional NVIDIA reading · BOINC capability estimate</span>
        </footer>
      </main>
    </div>
  );
}

function Sparkline({ values, tone }: { values: number[]; tone: "cpu" | "gpu" }) {
  if (!values.length) return <svg className={`telemetry-sparkline ${tone}`} viewBox="0 0 48 14" aria-hidden="true"><path d="M1 12H47" /></svg>;
  const points = values.map((value, index) => `${values.length === 1 ? 24 : 1 + index * 46 / (values.length - 1)},${13 - Math.max(0, Math.min(100, value)) * 0.11}`).join(" ");
  return <svg className={`telemetry-sparkline ${tone}`} viewBox="0 0 48 14" aria-hidden="true"><polyline points={points} /></svg>;
}

export default App;


function ToolIcon({path}: {path: string}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>;
}
