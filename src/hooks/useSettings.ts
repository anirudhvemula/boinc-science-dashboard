import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import { useCallback, useEffect, useRef, useState } from "react";
import { fontScales, motionModes } from "../lib/settings";

export function useSettings() {
  const [port, setPort] = useState(() => localStorage.getItem("boinc-port") || "");
  const [portDraft, setPortDraft] = useState(() => localStorage.getItem("boinc-port") || "");
  const [connectionInputError, setConnectionInputError] = useState<string | null>(null);
  const [fontScale, setFontScale] = useState(() => storedChoice("boinc-font-scale", fontScales, "auto"));
  const [motionMode, setMotionMode] = useState(() => storedChoice("boinc-motion", motionModes, "system"));
  const [milestoneSound, setMilestoneSound] = useState(() => localStorage.getItem("boinc-milestone-sound") === "true");
  const [desktopNotifications, setDesktopNotifications] = useState(() => localStorage.getItem("boinc-desktop-notifications") === "true");
  const [closeToTray, setCloseToTray] = useState(true);
  const [closeBehaviorError, setCloseBehaviorError] = useState<string | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [autostartError, setAutostartError] = useState<string | null>(null);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const milestoneSoundRef = useRef(milestoneSound);

  useEffect(() => {
    localStorage.setItem("boinc-port", port);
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
  }, []);

  useEffect(() => { localStorage.setItem("boinc-font-scale", fontScale); }, [fontScale]);
  useEffect(() => {
    let resizeTimer = 0;
    let previousZoom: number | null = null;
    const applyZoom = () => {
      const zoomByChoice: Record<string, number> = { compact: .9, standard: 1, large: 1.1, larger: 1.2, xlarge: 1.3, xxlarge: 1.4, maximum: 1.5 };
      const zoom = fontScale === "auto" ? window.innerWidth <= 1000 ? .96 : window.innerWidth >= 1600 ? 1.12 : 1.08 : zoomByChoice[fontScale] ?? 1;
      if (zoom === previousZoom) return;
      previousZoom = zoom;
      try { void getCurrentWebview().setZoom(zoom).catch(() => undefined); } catch { /* Browser preview has no native zoom API. */ }
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(applyZoom, 120);
    };
    applyZoom();
    window.addEventListener("resize", onResize);
    return () => { window.clearTimeout(resizeTimer); window.removeEventListener("resize", onResize); };
  }, [fontScale]);

  useEffect(() => {
    localStorage.setItem("boinc-motion", motionMode);
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const applyMotion = () => { document.documentElement.dataset.motion = motionMode === "reduced" || (motionMode === "system" && media.matches) ? "reduced" : "full"; };
    applyMotion();
    if (motionMode !== "system") return;
    media.addEventListener("change", applyMotion);
    return () => media.removeEventListener("change", applyMotion);
  }, [motionMode]);

  useEffect(() => {
    milestoneSoundRef.current = milestoneSound;
    localStorage.setItem("boinc-milestone-sound", String(milestoneSound));
  }, [milestoneSound]);
  useEffect(() => { localStorage.setItem("boinc-desktop-notifications", String(desktopNotifications)); }, [desktopNotifications]);

  useEffect(() => { void invoke<boolean>("get_close_to_tray").then(setCloseToTray).catch(() => undefined); }, []);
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
  }, []);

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
  };
}

function storedChoice(key: string, choices: readonly string[], fallback: string): string {
  const stored = localStorage.getItem(key);
  return stored && choices.includes(stored) ? stored : fallback;
}
