import { usePersistentState } from "./usePersistentState";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { useCallback, useEffect, useRef, useState } from "react";
import { fontScales, motionModes, numberFormats } from "../lib/settings";
import type { DashboardSnapshot } from "../types";

export function useSettings() {
  const [port, setPort] = usePersistentState<string>("boinc-port", "");
  const [portDraft, setPortDraft] = useState(port);
  const [connectionInputError, setConnectionInputError] = useState<string | null>(null);
  const [fontScale, setFontScale] = usePersistentState<typeof fontScales[number]>("boinc-font-scale", "auto", fontScales);
  const [motionMode, setMotionMode] = usePersistentState<typeof motionModes[number]>("boinc-motion", "system", motionModes);
  const [milestoneSound, setMilestoneSound] = usePersistentState<boolean>("boinc-milestone-sound", false);
  const [desktopNotifications, setDesktopNotifications] = usePersistentState<boolean>("boinc-desktop-notifications", false);
  const [closeToTray, setCloseToTray] = useState(true);
  const [closeBehaviorError, setCloseBehaviorError] = useState<string | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [numberFormat, setNumberFormat] = usePersistentState<typeof numberFormats[number]>("boinc-number-format", "system", numberFormats);
  const [ambientSound, setAmbientSound] = usePersistentState<boolean>("boinc-ambient-sound", false);
  const [remoteGeneration, setRemoteGeneration] = useState<number | null>(null);
  const remoteTelemetry = remoteGeneration !== null;
  const [remotePending, setRemotePending] = useState(false);
  const remoteBusy = useRef(false);
  const sessionRef = useRef<number | null>(null);
  const [remoteEndpoint, setRemoteEndpoint] = usePersistentState<string>("boinc-remote-endpoint", "");
  const [remoteToken, setRemoteToken] = useState("");
  const [remoteDestination, setRemoteDestination] = usePersistentState<string>("boinc-remote-destination", remoteEndpoint ? "https" : "github-gist", ["github-gist", "https"]);
  const [remoteGistId, setRemoteGistId] = usePersistentState<string>("boinc-remote-gist-id", "");
  const [remoteGistPublic, setRemoteGistPublic] = usePersistentState<boolean>("boinc-remote-gist-public", false);
  const [remoteIntervalMinutes, setRemoteIntervalMinutes] = usePersistentState<string>("boinc-remote-interval", "5", ["5", "10"]);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remotePreview, setRemotePreview] = useState<string | null>(null);
  const milestoneSoundRef = useRef(milestoneSound);

  useEffect(() => {
    if (!isTauri()) return;
    const parsedPort = port.trim() ? Number(port) : null;
    if (parsedPort !== null && (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)) return;
    void invoke("set_monitor_target", { host: "127.0.0.1", port: parsedPort }).catch(() => undefined);
  }, [port]);

  const commitPort = useCallback((value: string): boolean => {
    const trimmed = value.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535)) {
      setConnectionInputError("Enter a port from 1 to 65535, or leave the field blank for automatic detection.");
      return false;
    }
    const next = parsed === null ? "" : String(parsed);
    setPort(next);
    setPortDraft(next);
    setConnectionInputError(null);
    return true;
  }, [setPort]);

  const appliedZoom = useRef(1);
  const zoomQueue = useRef(Promise.resolve());
  useEffect(() => {
    if (!isTauri()) return;
    let resizeTimer = 0;
    let cancelled = false;
    const applyZoom = () => {
      zoomQueue.current = zoomQueue.current.then(async () => {
        if (cancelled) return;
        const zoomByChoice: Record<string, number> = { compact: .9, standard: 1, large: 1.1, larger: 1.2, xlarge: 1.3, xxlarge: 1.4, maximum: 1.5 };
        // WebView resize reports CSS pixels after zoom. Use the unscaled width
        // so crossing a breakpoint does not repeatedly undo the last zoom.
        const width = Math.round(window.innerWidth * appliedZoom.current);
        const zoom = fontScale === "auto" ? width <= 1000 ? .96 : width >= 1600 ? 1.12 : 1.08 : zoomByChoice[fontScale] ?? 1;
        if (zoom === appliedZoom.current) return;
        await getCurrentWebview().setZoom(zoom);
        appliedZoom.current = zoom;
      }).catch(() => undefined);
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(applyZoom, 120);
    };
    applyZoom();
    window.addEventListener("resize", onResize);
    return () => { cancelled = true; window.clearTimeout(resizeTimer); window.removeEventListener("resize", onResize); };
  }, [fontScale]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyMotion = () => { document.documentElement.dataset.motion = motionMode === "reduced" || (motionMode === "system" && media.matches) ? "reduced" : "full"; };
    applyMotion();
    if (motionMode !== "system") return;
    media.addEventListener("change", applyMotion);
    return () => media.removeEventListener("change", applyMotion);
  }, [motionMode]);

  useEffect(() => {
    milestoneSoundRef.current = milestoneSound;
  }, [milestoneSound]);

  const updateRemoteTelemetry = useCallback(async (enabled: boolean) => {
    if (remoteBusy.current) return;
    const gistId = remoteGistId.trim();
    if (enabled) {
      if (!isTauri()) { setRemoteError("Remote telemetry requires the desktop app."); return; }
      if (remoteDestination === "https") {
        let endpoint: URL;
        try { endpoint = new URL(remoteEndpoint.trim()); } catch { setRemoteError("Enter your HTTPS ingest endpoint before enabling remote telemetry."); return; }
        if (endpoint.protocol !== "https:") { setRemoteError("Remote telemetry requires an HTTPS endpoint."); return; }
        if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) { setRemoteError("Keep credentials out of the URL; use the bearer token field instead."); return; }
      }
      if (remoteDestination === "github-gist" && gistId && !/^[a-f0-9]{20,64}$/i.test(gistId)) {
        setRemoteError("Enter only the hexadecimal Gist ID (20–64 characters), or leave it blank to create a Gist.");
        return;
      }
      if (!remoteToken.trim()) { setRemoteError("Enter a bearer token. The token stays in memory and is cleared when the app closes."); return; }
    }
    setRemoteError(null);
    remoteBusy.current = true;
    setRemotePending(true);
    try {
      const generation = await invoke<number>("configure_remote_telemetry", { settings: {
        enabled, destination: remoteDestination, endpoint: remoteEndpoint,
        token: enabled ? remoteToken : "", gistId: gistId || null,
        publicGist: remoteGistPublic, intervalMinutes: Number(remoteIntervalMinutes),
      } });
      sessionRef.current = enabled ? generation : null;
      setRemoteGeneration(sessionRef.current);
    } catch (reason) {
      setRemoteError(`Remote telemetry setup failed: ${String(reason)}`);
    } finally {
      remoteBusy.current = false;
      setRemotePending(false);
    }
  }, [remoteDestination, remoteEndpoint, remoteToken, remoteGistId, remoteGistPublic, remoteIntervalMinutes]);

  const createRemotePreview = useCallback(async (snapshot: DashboardSnapshot | null) => {
    setRemotePreview(null);
    if (!isTauri()) { setRemoteError("Remote telemetry preview is available in the desktop app."); return; }
    if (!snapshot) { setRemoteError("Connect to BOINC before previewing the outgoing snapshot."); return; }
    try {
      const sanitized = await invoke<Record<string, unknown>>("build_remote_snapshot", { snapshot });
      setRemotePreview(JSON.stringify(sanitized, null, 2));
      setRemoteError(null);
    } catch (error) {
      setRemoteError(`Could not create the outgoing preview: ${String(error)}`);
    }
  }, []);

  useEffect(() => { if (isTauri()) void invoke<boolean>("get_close_to_tray").then(setCloseToTray).catch(() => undefined); }, []);
  const updateCloseToTray = useCallback(async (enabled: boolean) => {
    try {
      await invoke("set_close_to_tray", { enabled });
      setCloseToTray(enabled);
      setCloseBehaviorError(null);
    } catch {
      setCloseBehaviorError("Could not save the window close preference.");
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void isEnabled().then(setAutostart).catch(() => setAutostartError("Could not read the start-at-login setting."));
  }, []);
  const updateAutostart = useCallback(async (enabled: boolean) => {
    try {
      if (enabled) await enable(); else await disable();
      setAutostart(enabled);
      setAutostartError(null);
    } catch {
      setAutostartError("Could not update the start-at-login setting.");
    }
  }, []);

  const updateDesktopNotifications = useCallback(async (enabled: boolean) => {
    if (enabled && isTauri()) {
      let granted = await isPermissionGranted().catch(() => false);
      if (!granted) granted = (await requestPermission().catch(() => "denied")) === "granted";
      if (!granted) {
        setNotificationError("Desktop notification permission was not granted.");
        return;
      }
    }
    setNotificationError(null);
    setDesktopNotifications(enabled);
  }, [setDesktopNotifications]);

  return {
    port,
    portDraft,
    setPortDraft,
    connectionInputError,
    commitPort,
    fontScale,
    setFontScale,
    motionMode,
    setMotionMode,
    milestoneSound,
    setMilestoneSound,
    milestoneSoundRef,
    desktopNotifications,
    updateDesktopNotifications,
    notificationError,
    closeToTray,
    updateCloseToTray,
    closeBehaviorError,
    autostart,
    updateAutostart,
    autostartError,
    numberFormat,
    setNumberFormat,
    ambientSound,
    setAmbientSound,
    remoteTelemetry, remoteGeneration, remotePending, sessionRef,
    updateRemoteTelemetry,
    remoteEndpoint,
    setRemoteEndpoint,
    remoteToken,
    setRemoteToken,
    remoteDestination,
    setRemoteDestination,
    remoteGistId,
    setRemoteGistId,
    remoteGistPublic,
    setRemoteGistPublic,
    remoteIntervalMinutes,
    setRemoteIntervalMinutes,
    remoteError,
    remotePreview,
    createRemotePreview,
  };
}

