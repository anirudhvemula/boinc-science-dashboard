import type { BoincTask, ContributionHistory, DashboardSnapshot } from "../types";
import { isErrorStatus } from "./status";

export type HealthAlert = {
  id: string;
  severity: "error" | "warning";
  message: string;
};

export function deadlines(tasks: BoincTask[], now: number, cores = 1, devices = 1) {
  // Earliest deadline first. Reserve whole slots for parallel jobs so a single
  // long task cannot appear to finish faster just because more cores exist.
  const slots = (count: number) => Array<number>(Math.min(tasks.length + 1, Math.max(1, Math.floor(count)))).fill(0);
  const cpu = slots(cores);
  const gpu = slots(devices);
  return tasks.filter(t => t.deadline && t.deadline > 0 && !t.reported && !t.gotServerAck &&
      !isErrorStatus(t.status) && !["Reported", "Reported recently"].includes(t.status))
    .sort((a, b) => a.deadline! - b.deadline!)
    .map(task => {
      const left = task.deadline! - now;
      let margin: number | null = null;
      if (task.completed || task.readyToReport || task.remainingSeconds === 0) margin = left;
      else if (task.remainingSeconds != null && task.remainingSeconds > 0) {
        const lanes = task.resourceKind === "gpu" ? gpu : cpu;
        const width = lanes === gpu ? 1 : Math.min(lanes.length, Math.max(1, Math.ceil(task.cpuCount ?? 1)));
        lanes.sort((a,b) => a-b);
        const finish = lanes[width-1] + task.remainingSeconds;
        lanes.fill(finish, 0, width);
        margin = left - finish;
      }
      const risk = left <= 0 ? "Overdue" : margin !== null && margin <= 0 ? "Likely late" :
        margin !== null && margin < 3600 ? "Tight" : left <= 86400 ? "Due soon" :
        margin === null ? "Unknown" : task.status === "Running" ? "On track" : "Pending";
      return { task, left, margin, risk };
    });
}

export function queue(snapshot: DashboardSnapshot, now: number) {
  const host = snapshot.hostInfo;
  const devices = host?.coprocessors.reduce((n, d) => n + (d.count ?? 1), 0);
  return deadlines(snapshot.tasks, now, host?.cpuCount ?? 1, devices);
}

export function observe(previous: Map<string, number>, snapshot: DashboardSnapshot, now: number) {
  const timers = new Map<string, number>();
  const alerts: HealthAlert[] = [];
  const prefix = snapshot.endpoint + "|";
  const add = (id: string, message: string, severity: HealthAlert["severity"] = "warning") =>
    alerts.push({id: prefix + id, severity, message});

  function watch(key: string, message: string, minutes = 15) {
    const since = previous.get(prefix + key) ?? now;
    timers.set(prefix + key, since);
    if (now - since >= minutes * 60000) add(key, message);
  }

  const status = snapshot.clientStatus;
  const reason = status?.taskSuspendReason ?? 0;
  const paused = status?.taskMode === 3 || !!reason;
  const preferences = 1 | 2 | 8 | 16 | 64 | 128 | 256 | 512 | 1024;
  if (status?.taskMode === 3 || (reason & ~preferences) !== 0)
    watch("host", "Computing suspended for at least 15 minutes.");
  if (status?.gpuMode === 3) watch("gpu", "GPU computing suspended for at least 15 minutes.");
  const nvidia = snapshot.hostInfo?.coprocessors.some(g => /nvidia|cuda/i.test(g.kind + g.name))
    || snapshot.tasks.some(t => /nvidia|cuda/i.test(t.resource ?? ""));
  if (nvidia && snapshot.hardwareTelemetry.nvidiaGpuUsagePercent == null)
    watch("nvml", "NVIDIA utilization unavailable for a minute. Check driver and NVML availability.", 1);

  const failures = new Set<string>();
  for (const [key, at] of previous) {
    if (key.startsWith(prefix + "failure:") && now - at < 86400000) {
      timers.set(key, at);
      failures.add(key);
    }
  }
  let undated = 0;
  for (const t of snapshot.tasks) {
    if (isErrorStatus(t.status)) {
      const key = prefix + "failure:" + t.id;
      if (!t.completedAt) undated++;
      else if (now - t.completedAt * 1000 < 86400000 && t.completedAt * 1000 <= now) {
        timers.set(key, t.completedAt * 1000);
        failures.add(key);
      }
      continue;
    }
    if (t.completed || t.reported) continue;
    const name = t.projectName + " · " + t.name;
    if (t.coprocMissing) add("missing:" + t.id, name + " · required accelerator missing", "error");
    if (paused || (t.resourceKind === "gpu" && status?.gpuMode === 3)) continue;
    if (t.suspendedViaGui || t.status === "Suspended") watch("pause:" + t.id, name + " · suspended for 15+ min");
    else if (t.status === "Running" && (t.progress ?? 0) < 1) {
      const activity = t.currentCpuTime ?? t.elapsedTime;
      if (t.progress != null || activity != null)
        watch(JSON.stringify(["run", t.id, t.progress, activity]), name + " · possible stall, no progress or CPU activity for 15+ min");
    }
  }
  if (failures.size) add("failed", failures.size + (failures.size === 1 ? " task" : " tasks") + " failed or aborted in the last 24 h.", "error");
  if (undated) add("undated", undated + " failed or aborted " + (undated === 1 ? "task" : "tasks") + " without a completion time.", "error");
  const rows = queue(snapshot, now / 1000);
  for (const {task, risk} of rows) {
    if (risk === "Likely late" || risk === "Overdue")
      add("late:" + task.id, task.projectName + " · " + task.name + " · " + risk, "error");
  }
  alerts.sort((a,b) => a.severity.localeCompare(b.severity));
  return { timers, alerts, rows };
}

export function summarize(history: ContributionHistory, weekly: boolean) {
  const periods = new Map<number, number>();
  const projects = new Map<string, {name:string; count:number; endpoint?:string; last?:number; delta?:number}>();
  function project(key:string, name:string) {
    const row = projects.get(key) ?? {name, count:0};
    projects.set(key,row);
    return row;
  }
  function period(date:string) {
    const d = new Date(date);
    d.setHours(0,0,0,0);
    if (weekly) d.setDate(d.getDate() - (d.getDay()+6)%7);
    return d.getTime();
  }
  let hours = 0, credit = 0, measured = false;
  const intervals: [number,number][] = [];
  history.snapshots.forEach((s,i) => {
    const key = period(s.capturedAt);
    if (!periods.has(key)) periods.set(key,0);
    const prev = history.snapshots[i-1];
    const end = Date.parse(s.capturedAt);
    const start = prev && Date.parse(prev.capturedAt);
    const active = prev && prev.endpoint === s.endpoint && prev.activeTasks > 0 && end > start && end-start <= 3660000;
    if (active) {
      intervals.push([start,end]);
      hours += (end-start)/3600000;
    }
    for (const p of s.projects) {
      const row = project(p.url,p.name);
      if (row.endpoint !== s.endpoint) {
        row.endpoint = s.endpoint;
        row.last = row.delta = undefined;
      }
      if (p.hostTotalCredit == null) continue;
      if (row.last != null) {
        row.delta = p.hostTotalCredit < row.last ? undefined : (row.delta ?? 0) + (p.hostTotalCredit - row.last);
      }
      row.last = p.hostTotalCredit;
      const prior = active ? prev.projects.find(q => q.url === p.url)?.hostTotalCredit : null;
      if (prior != null && p.hostTotalCredit >= prior) {
        measured = true;
        credit += p.hostTotalCredit - prior;
      }
    }
  });
  let count = 0, cursor = 0;
  const times = history.completions.map(e => {
    project(e.projectUrl,e.projectName).count++;
    const at = e.completedAt ?? e.observedAt;
    const key = period(at);
    periods.set(key,(periods.get(key) ?? 0)+1);
    return Date.parse(at);
  }).sort((a,b)=>a-b);
  for (const time of times) {
    while (cursor < intervals.length && intervals[cursor][1] < time) cursor++;
    if (intervals[cursor] && time > intervals[cursor][0]) count++;
  }
  return {hours, count, credit: measured ? credit : null, periods:[...periods].sort(([a],[b])=>b-a), projects:[...projects]};
}
