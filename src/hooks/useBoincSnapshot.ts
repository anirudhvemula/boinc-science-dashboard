import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardSnapshot } from "../types";

import { demoSnapshot } from "../lib/demo";
import { useHealth } from "./useHealth";

export function useBoincSnapshot(port: string, notify: boolean) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const { record, ...health } = useHealth(failures, notify);
  const [telemetrySeries, setTelemetrySeries] = useState<{cpu:number[]; gpu:number[]}>({cpu:[], gpu:[]});
  const refreshInFlightRef = useRef(false);
  const snapshotSequenceRef = useRef(0);


  const accept = useCallback((data: DashboardSnapshot) => {
    if (data.sequence < snapshotSequenceRef.current) return;
    snapshotSequenceRef.current = data.sequence;
    setSnapshot(data);
    record(data);
    const {cpuUsagePercent: cpu, nvidiaGpuUsagePercent: gpu} = data.hardwareTelemetry;
    setTelemetrySeries(series => ({
      cpu: cpu == null ? series.cpu : [...series.cpu.slice(-58), cpu],
      gpu: gpu == null ? series.gpu : [...series.gpu.slice(-58), gpu],
    }));
    setWarning(null);
    setFailures(0);
    setError(null);
    setLoading(false);
    setLastUpdated(new Date());
  }, [record]);

  const refresh = useCallback(async (quiet = false, portOverride = port) => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (!quiet) setLoading(true);
    try {
      const parsedPort = portOverride.trim() ? Number(portOverride) : null;
      const result = isTauri()
        ? await invoke<DashboardSnapshot>("refresh_dashboard", { host: "127.0.0.1", port: parsedPort })
        : demoSnapshot(snapshotSequenceRef.current + 1);
      accept(result);
    } catch (reason) {
      setFailures(n => n + 1);
      setError(typeof reason === "string" ? reason : "Could not read the BOINC client.");
    } finally {
      refreshInFlightRef.current = false;
      setLoading(false);
    }
  }, [port, accept]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    const subscriptions = Promise.all([
      listen<DashboardSnapshot>("dashboard-updated", event => accept(event.payload)),
      listen<string>("dashboard-warning", event => setWarning(event.payload)),
      listen<string>("dashboard-error", (event) => { setFailures(n => n + 1); setError(event.payload); }),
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
  }, [accept]);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const timer = isTauri() ? undefined : window.setInterval(() => accept(demoSnapshot(snapshotSequenceRef.current + 1)), 3000);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); };
  }, [refresh, accept]);

  const alerts = warning ? [...health.alerts, {id:"rpc-recent", severity:"warning" as const, message:warning}] : health.alerts;
  return { ...health, alerts, telemetrySeries, snapshot, error, loading, lastUpdated, refresh };
}
