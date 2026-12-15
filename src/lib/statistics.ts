import type { ContributionHistory } from "../types";
import { projectColor } from "../science";

export type ContributionMeasure = "hostCredit" | "accountCredit" | "units";
export type StatisticPoint = { at: number; value: number };
export type StatisticSeries = { key: string; name: string; color: string; points: StatisticPoint[] };

const maxPlottedPoints = 300;

export function makeStatisticsSeries(history: ContributionHistory, range: "week" | "month" | "all", measure: ContributionMeasure): { series: StatisticSeries[]; dates: number[] } {
  const now = Date.now();
  const windowMs = range === "week" ? 7 * 86_400_000 : range === "month" ? 30 * 86_400_000 : Number.POSITIVE_INFINITY;
  const origin = history.trackingStartedAt ? Date.parse(history.trackingStartedAt)
    : history.completions.reduce((min, event) => Math.min(min, Date.parse(event.completedAt ?? event.observedAt)),
        history.snapshots.length ? Date.parse(history.snapshots[0].capturedAt) : now);
  const start = Math.max(now - windowMs, origin);
  const end = now;
  if (measure !== "units") {
    const creditField = measure === "hostCredit" ? "hostTotalCredit" : "userTotalCredit";
    const snapshots = history.snapshots.map((snapshot) => ({ at: Date.parse(snapshot.capturedAt), projects: snapshot.projects })).filter((snapshot) => snapshot.at >= start && snapshot.at <= end);
    const projectMap = new Map<string, { name: string; points: StatisticPoint[]; latest: number }>();
    for (const snapshot of snapshots) for (const project of snapshot.projects) {
      const credit = project[creditField];
      if (credit === null) continue;
      const value = projectMap.get(project.url) ?? { name: project.name, points: [], latest: credit };
      value.points.push({ at: snapshot.at, value: credit });
      value.latest = credit;
      projectMap.set(project.url, value);
    }
    const series = [...projectMap.entries()]
      .map(([key, item]) => ({ key, name: item.name, color: projectColor(key), points: downsample(item.points, maxPlottedPoints) }))
      .sort((a, b) => (projectMap.get(b.key)?.latest ?? 0) - (projectMap.get(a.key)?.latest ?? 0));
    return { series, dates: [start, ...series.flatMap((item) => item.points.map((point) => point.at)), end] };
  }

  const projectMap = new Map<string, { name: string; events: number[] }>();
  for (const event of history.completions) {
    const completionAt = Date.parse(event.completedAt ?? event.observedAt);
    if (!Number.isFinite(completionAt)) continue;
    const item = projectMap.get(event.projectUrl) ?? { name: event.projectName, events: [] };
    item.events.push(completionAt);
    projectMap.set(event.projectUrl, item);
  }
  for (const item of projectMap.values()) item.events.sort((a, b) => a - b);
  const dates = downsample([...new Set([
    start,
    ...[...projectMap.values()].flatMap((item) => item.events.filter((at) => at >= start && at <= end)),
    end,
  ])].sort((a, b) => a - b), maxPlottedPoints);
  const series = [...projectMap.entries()]
    .map(([key, item]) => {
      let cursor = 0;
      let count = 0;
      const points = dates.map((at) => {
        while (cursor < item.events.length && item.events[cursor] <= at) {
          count++;
          cursor++;
        }
        return { at, value: count };
      });
      return { key, name: item.name, color: projectColor(key), points };
    })
    .sort((a, b) => (b.points.at(-1)?.value ?? 0) - (a.points.at(-1)?.value ?? 0));
  return { series, dates };
}

export function calculateProjection(history: ContributionHistory, measure: ContributionMeasure): { value: number; days: number } | null {
  if (history.snapshots.length < 2) return null;
  const last = history.snapshots.at(-1)!;
  const cutoff = Date.parse(last.capturedAt) - 30 * 86_400_000;
  const ordered = history.snapshots.filter(s => Date.parse(s.capturedAt) >= cutoff);
  const first = ordered[0];
  const days = (Date.parse(last.capturedAt) - Date.parse(first.capturedAt)) / 86_400_000;
  if (days < 7) return null;
  if (measure === "units") {
    const startAt = Date.parse(first.capturedAt);
    const endAt = Date.parse(last.capturedAt);
    let observedEvents = 0;
    for (const event of history.completions) {
      const at = Date.parse(event.completedAt ?? event.observedAt);
      if (at >= startAt && at <= endAt) observedEvents++;
    }
    const value = observedEvents * 30 / days;
    return value > 0 ? { value, days: Math.round(days) } : null;
  }
  const creditField = measure === "hostCredit" ? "hostTotalCredit" : "userTotalCredit";
  let increase = 0;
  let previous = new Map<string, number>();
  for (const snapshot of ordered) {
    const current = new Map<string, number>();
    for (const project of snapshot.projects) {
      const value = project[creditField];
      if (value === null) continue;
      const key = JSON.stringify([snapshot.endpoint, project.url]);
      const before = previous.get(key);
      if (before !== undefined) increase += Math.max(0, value - before);
      current.set(key, value);
    }
    previous = current;
  }
  const value = increase * 30 / days;
  return value > 0 ? { value, days: Math.round(days) } : null;
}

function downsample<T>(values: T[], limit: number): T[] {
  if (values.length <= limit) return values;
  const sampled: T[] = [];
  const lastIndex = values.length - 1;
  for (let index = 0; index < limit; index++) sampled.push(values[Math.round(index * lastIndex / (limit - 1))]);
  return sampled;
}
