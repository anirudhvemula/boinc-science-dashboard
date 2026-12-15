import type { ContributionHistory, HistorySnapshot } from "./types";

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
    return [{
      ...event,
      completedAt: isDate(event.completedAt) ? event.completedAt : null,
      resourceKind: event.resourceKind === "cpu" || event.resourceKind === "gpu" ? event.resourceKind : null,
    }];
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

export function mergeHistory(current: ContributionHistory, imported: ContributionHistory): ContributionHistory {
  const trackingStartedAt = [current.trackingStartedAt, imported.trackingStartedAt].filter((item): item is string => !!item).sort((a,b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  return {
    version: 1,
    trackingStartedAt,
    snapshots: dedupeSnapshots([...imported.snapshots, ...current.snapshots]),
    completions: dedupeCompletions([...current.completions, ...imported.completions]),
    taskStates: { ...imported.taskStates, ...current.taskStates },
  };
}



function dedupeSnapshots(snapshots: HistorySnapshot[]): HistorySnapshot[] {
  const byTime = new Map<string, HistorySnapshot>();
  for (const snapshot of snapshots) {
    byTime.set(snapshot.capturedAt, snapshot);
  }
  return [...byTime.values()].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
}

function dedupeCompletions(events: ContributionHistory["completions"]): ContributionHistory["completions"] {
  const byId = new Map<string, ContributionHistory["completions"][number]>();
  for (const event of events) if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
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
