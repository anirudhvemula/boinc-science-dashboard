import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardSnapshot } from "../types";

const refreshEveryMs = 15_000;

export function useBoincSnapshot(port: string) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [appVersion, setAppVersion] = useState("Checking…");
  const refreshInFlightRef = useRef(false);
  const snapshotSequenceRef = useRef(0);

  useEffect(() => {
    if (isTauri()) void getVersion().then(setAppVersion).catch(() => setAppVersion("Unknown"));
    else setAppVersion("Web preview");
  }, []);

  const refresh = useCallback(async (quiet = false, portOverride = port) => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (!quiet) setLoading(true);
    try {
      const parsedPort = portOverride.trim() ? Number(portOverride) : null;
      const result = await invoke<DashboardSnapshot>("refresh_dashboard", { host: "127.0.0.1", port: parsedPort });
      if (result.sequence >= snapshotSequenceRef.current) {
        snapshotSequenceRef.current = result.sequence;
        setSnapshot(result);
      }
      setError(null);
      setLastUpdated(new Date());
    } catch (reason) {
      setError(typeof reason === "string" ? reason : "Could not read the BOINC client.");
    } finally {
      refreshInFlightRef.current = false;
      setLoading(false);
    }
  }, [port]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const subscriptions = Promise.all([
      listen<DashboardSnapshot>("dashboard-updated", (event) => {
        if (event.payload.sequence < snapshotSequenceRef.current) return;
        snapshotSequenceRef.current = event.payload.sequence;
        setSnapshot(event.payload);
        setError(null);
        setLoading(false);
        setLastUpdated(new Date());
      }),
      listen<string>("dashboard-error", (event) => setError(event.payload)),
    ]);
    let unlisten: Array<() => void> = [];
    void subscriptions.then((stops) => {
      if (cancelled) stops.forEach((stop) => stop());
      else unlisten = stops;
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten.forEach((stop) => stop());
    };
  }, []);

  useEffect(() => {
    void refresh();
    if (isTauri()) return;
    const timer = window.setInterval(() => void refresh(true), refreshEveryMs);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return { snapshot, error, loading, lastUpdated, appVersion, refresh };
}
