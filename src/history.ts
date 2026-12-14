import type { ContributionHistory, DashboardSnapshot, HistorySnapshot } from "./types";

export const historyStorageKey = "boinc-contribution-history-v1";

export function emptyHistory(): ContributionHistory {
  return { version: 1, trackingStartedAt: null, snapshots: [], completions: [], taskStates: {} };
}

export function readHistory(): ContributionHistory {
  try {
    const stored = localStorage.getItem(historyStorageKey);
    return stored ? parseHistory(JSON.parse(stored)) : emptyHistory();
  } catch {
    return emptyHistory();
  }
}

export function parseHistory(value: unknown): ContributionHistory {
  if (!value || typeof value !== "object") throw new Error("This file is not a contribution history file.");
  const raw = value as Partial<ContributionHistory>;
  if (raw.version !== 1 || !Array.isArray(raw.snapshots) || !Array.isArray(raw.completions)) {
    throw new Error("This contribution history version is not supported.");
  }

  const snapshots: HistorySnapshot[] = raw.snapshots.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const item = candidate as HistorySnapshot;
    if (!isDate(item.capturedAt) || !Array.isArray(item.projects)) return [];
    return [{
      capturedAt: item.capturedAt,
      endpoint: typeof item.endpoint === "string" ? item.endpoint : "Imported history",
      knownTasks: finiteCount(item.knownTasks),
      activeTasks: finiteCount(item.activeTasks),
      projects: item.projects.flatMap((project) => {
        if (!project || typeof project.name !== "string" || typeof project.url !== "string") return [];
        const legacyProject = project as typeof project & { totalCredit?: unknown; averageCredit?: unknown };
        return [{
          name: project.name,
          url: project.url,
          hostTotalCredit: finiteOrNull(project.hostTotalCredit),
          hostAverageCredit: finiteOrNull(project.hostAverageCredit),
          userTotalCredit: finiteOrNull(project.userTotalCredit ?? legacyProject.totalCredit),
          userAverageCredit: finiteOrNull(project.userAverageCredit ?? legacyProject.averageCredit),
        }];
      }),
    }];
  });

  const completions = raw.completions.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const event = candidate as ContributionHistory["completions"][number];
    if (![event.id, event.taskId, event.taskName, event.projectName, event.projectUrl].every((part) => typeof part === "string") || !isDate(event.observedAt)) return [];
    return [{ ...event, completedAt: isDate(event.completedAt) ? event.completedAt : null }];
  });

  const states = raw.taskStates && typeof raw.taskStates === "object" ? raw.taskStates : {};
  const taskStates = Object.fromEntries(Object.entries(states).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  return {
    version: 1,
    trackingStartedAt: isDate(raw.trackingStartedAt) ? raw.trackingStartedAt : null,
    snapshots: dedupeSnapshots(snapshots),
    completions: dedupeCompletions(completions),
    taskStates,
  };
}

export function recordSnapshot(history: ContributionHistory, snapshot: DashboardSnapshot, capturedAt = new Date()): ContributionHistory {
  const isoTime = capturedAt.toISOString();
  const trackingStartedAt = history.trackingStartedAt ?? isoTime;
  let changed = trackingStartedAt !== history.trackingStartedAt;
  const taskStates = { ...history.taskStates };
  const completions = [...history.completions];
  const completionIds = new Set(completions.map((event) => event.id));

  for (const task of snapshot.tasks) {
    const completionDate = task.completedAt !== null && task.completedAt > 0 ? new Date(task.completedAt * 1000) : null;
    const completedAt = completionDate && Number.isFinite(completionDate.getTime()) ? completionDate.toISOString() : null;
    const reportedDuringTracking = task.reported && completedAt !== null && Date.parse(completedAt) >= Date.parse(trackingStartedAt);
    const observedTransition = task.completed && taskStates[task.id] === false;
    if ((reportedDuringTracking || observedTransition) && !completionIds.has(task.id)) {
      completions.push({
        id: task.id,
        taskId: task.id,
        taskName: task.name,
        projectName: task.projectName,
        projectUrl: task.projectUrl,
        observedAt: isoTime,
        completedAt,
      });
      completionIds.add(task.id);
      changed = true;
    }
    if (taskStates[task.id] !== task.completed) changed = true;
    taskStates[task.id] = task.completed;
  }

  const dailySnapshot: HistorySnapshot = {
    capturedAt: isoTime,
    endpoint: snapshot.endpoint,
    projects: snapshot.projects.map((project) => ({ ...project })),
    knownTasks: snapshot.tasks.length,
    activeTasks: snapshot.tasks.filter((task) => isActiveStatus(task.status)).length,
  };

  const previousForDay = history.snapshots.find((item) => item.capturedAt.slice(0, 10) === isoTime.slice(0, 10));
  const sameDailyValues = previousForDay !== undefined
    && previousForDay.endpoint === dailySnapshot.endpoint
    && previousForDay.knownTasks === dailySnapshot.knownTasks
    && previousForDay.activeTasks === dailySnapshot.activeTasks
    && JSON.stringify(previousForDay.projects) === JSON.stringify(dailySnapshot.projects);
  if (!sameDailyValues) changed = true;
  if (!changed) return history;

  return {
    version: 1,
    trackingStartedAt,
    snapshots: dedupeSnapshots([...history.snapshots.filter((item) => item !== previousForDay), dailySnapshot]),
    completions: dedupeCompletions(completions),
    // Keep storage bounded while retaining state for currently observed results.
    taskStates: Object.fromEntries(Object.entries(taskStates).slice(-20_000)),
  };
}

export function mergeHistory(current: ContributionHistory, imported: ContributionHistory): ContributionHistory {
  const trackingStartedAt = [current.trackingStartedAt, imported.trackingStartedAt].filter((item): item is string => !!item).sort()[0] ?? null;
  return {
    version: 1,
    trackingStartedAt,
    snapshots: dedupeSnapshots([...current.snapshots, ...imported.snapshots]),
    completions: dedupeCompletions([...current.completions, ...imported.completions]),
    taskStates: { ...imported.taskStates, ...current.taskStates },
  };
}

export function isActiveStatus(status: string): boolean {
  return ["Running", "Active", "Finishing", "Wrapping up", "Stopping", "Suspended"].includes(status);
}

function dedupeSnapshots(snapshots: HistorySnapshot[]): HistorySnapshot[] {
  const byDay = new Map<string, HistorySnapshot>();
  for (const snapshot of snapshots) {
    const key = snapshot.capturedAt.slice(0, 10);
    const existing = byDay.get(key);
    if (!existing || snapshot.capturedAt > existing.capturedAt) byDay.set(key, snapshot);
  }
  return [...byDay.values()].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

function dedupeCompletions(events: ContributionHistory["completions"]): ContributionHistory["completions"] {
  const byId = new Map<string, ContributionHistory["completions"][number]>();
  for (const event of events) if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function finiteCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}
