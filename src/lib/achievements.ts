import { localDay } from "./format";
import type { ContributionHistory } from "../types";
import { getProjectDiscipline } from "../science";

export type Achievement = {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unlockedAt: string | null;
};

const completionBadges = [
  { id: "first-result", title: "First result", target: 1 },
  { id: "ten-results", title: "Ten results", target: 10 },
  { id: "fifty-results", title: "Fifty results", target: 50 },
  { id: "hundred-results", title: "A hundred results", target: 100 },
  { id: "five-hundred-results", title: "Five hundred results", target: 500 },
  { id: "thousand-results", title: "A thousand results", target: 1_000 },
];

const projectBadges = [
  { id: "two-projects", title: "Across projects", target: 2 },
  { id: "five-projects", title: "Research explorer", target: 5 },
];

export function getAchievements(history: ContributionHistory): Achievement[] {
  const timestamp = (event: ContributionHistory["completions"][number]) => event.completedAt ?? event.observedAt;
  const results = [...history.completions].sort((a,b) => Date.parse(timestamp(a)) - Date.parse(timestamp(b)));
  const projects = new Map<string, string>();
  for (const event of results) {
    const url = event.projectUrl.trim();
    if (url && !projects.has(url)) projects.set(url, timestamp(event));
  }
  const projectDates = [...projects.values()];
  return [
    ...completionBadges.map((badge) => ({
      id: badge.id,
      title: badge.title,
      description: `${badge.target.toLocaleString()} locally observed completed task results`,
      progress: Math.min(results.length, badge.target),
      target: badge.target,
      unlockedAt: results.length >= badge.target ? (results[badge.target - 1].completedAt ?? results[badge.target - 1].observedAt) : null,
    })),
    ...projectBadges.map((badge) => ({
      id: badge.id,
      title: badge.title,
      description: `Complete work from ${badge.target} different BOINC projects`,
      progress: Math.min(projects.size, badge.target),
      target: badge.target,
      unlockedAt: projects.size >= badge.target ? projectDates[badge.target - 1] : null,
    })),
  ];
}

const ranks = [
  { name: "Curious Beginner", threshold: 0 },
  { name: "Science Explorer", threshold: 4 },
  { name: "Research Contributor", threshold: 10 },
  { name: "Scientific Pioneer", threshold: 20 },
  { name: "Citizen Scientist", threshold: 35 },
  { name: "Science Champion", threshold: 55 },
];

export function getProgression(history: ContributionHistory) {
  const disciplines = new Set(history.completions.map((event) => getProjectDiscipline(event.projectUrl, event.projectName, event.taskName)).filter((value): value is string => value !== null));
  const activeDays = new Set(history.snapshots.filter((snapshot) => snapshot.activeTasks > 0).map((snapshot) => localDay(snapshot.capturedAt))).size;
  const score = disciplines.size * 3 + activeDays;
  const rankIndex = ranks.reduce((found, rank, index) => score >= rank.threshold ? index : found, 0);
  const rank = ranks[rankIndex];
  const nextRank = ranks[rankIndex + 1] ?? null;
  const progress = nextRank ? Math.min(100, Math.round((score - rank.threshold) / (nextRank.threshold - rank.threshold) * 100)) : 100;

  const badges = [
    { id: "astrophysics-listener", title: "Astrophysics Listener", discipline: "Astrophysics", description: "Complete a result for Einstein@Home or MilkyWay@home." },
    { id: "genomics-ally", title: "Genomics Ally", discipline: "Genomics", description: "Complete a Mapping Cancer Markers result." },
    { id: "number-theorist", title: "Number Theorist", discipline: "Number theory", description: "Complete an NFS@Home result." },
  ].map((badge) => ({ ...badge, unlocked: disciplines.has(badge.discipline) }));

  const disciplinesByDay = new Map<string, Set<string>>();
  for (const event of history.completions) {
    const discipline = getProjectDiscipline(event.projectUrl, event.projectName, event.taskName);
    if (!discipline) continue;
    const day = localDay(event.completedAt ?? event.observedAt);
    const dayDisciplines = disciplinesByDay.get(day) ?? new Set<string>();
    dayDisciplines.add(discipline);
    disciplinesByDay.set(day, dayDisciplines);
  }
  const broadestDay = [...disciplinesByDay.entries()].sort((left, right) => right[1].size - left[1].size)[0] ?? null;
  const firstGpuResult = history.completions.filter((event) => event.resourceKind === "gpu").sort((left, right) => (left.completedAt ?? left.observedAt).localeCompare(right.completedAt ?? right.observedAt))[0] ?? null;

  return {
    rank: rank.name,
    nextRank: nextRank?.name ?? null,
    score,
    progress,
    disciplines: [...disciplines].sort(),
    disciplineCount: disciplines.size,
    activeDays,
    badges,
    broadestDay: broadestDay ? { date: broadestDay[0], count: broadestDay[1].size, disciplines: [...broadestDay[1]].sort() } : null,
    firstGpuResult,
  };
}
