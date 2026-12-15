import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { observe, type HealthAlert } from "../lib/monitor";
import type { DashboardSnapshot } from "../types";

export function useHealth(failures: number, notify: boolean) {
  const [state, setState] = useState({
    timers: new Map<string,number>(), alerts: [] as HealthAlert[], at: 0,
    rows: [] as ReturnType<typeof observe>["rows"], dismissed: new Set<string>()
  });
  const late = useRef(new Set<string>());
  const record = useCallback((snapshot: DashboardSnapshot) => {
    const at = Date.now();
    setState(old => {
      const timers = at - old.at > 90000
        ? new Map([...old.timers].filter(([key]) => key.includes("|failure:")))
        : old.timers;
      const next = observe(timers, snapshot, at);
      const dismissed = new Set(next.alerts.filter(a => old.dismissed.has(a.id)).map(a => a.id));
      return { ...next, at, dismissed };
    });
  }, []);

  useEffect(() => {
    const current = state.alerts.filter(a => a.id.includes("|late:"));
    const fresh = current.filter(a => !late.current.has(a.id));
    late.current = new Set(current.map(a => a.id));
    if (notify && isTauri() && fresh.length) {
      try {
        sendNotification({ title: "BOINC deadline risk", body: fresh.length === 1 ? fresh[0].message : fresh.length + " tasks at risk" });
      } catch { /* Notification permission may have changed. */ }
    }
  }, [state.alerts, notify]);

  const alerts = state.alerts.filter(a => !state.dismissed.has(a.id));
  if (failures) alerts.unshift({
    id: "rpc", severity: state.at ? "error" : "warning",
    message: !state.at ? "Waiting for BOINC to start or connect." : failures >= 3 ? failures + " consecutive BOINC RPC failures. Check the client and port." : "BOINC connection interrupted."
  });
  const dismiss = (id: string) => setState(old => ({...old, dismissed: new Set(old.dismissed).add(id)}));
  return {alerts, rows: state.rows, dismiss, record};
}
