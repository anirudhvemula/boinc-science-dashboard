import type { ContributionHistory } from "../types";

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
  const results = history.completions;
  const projects = new Map<string, string>();
  for (const event of results) if (!projects.has(event.projectUrl)) projects.set(event.projectUrl, event.observedAt);
  const projectDates = [...projects.values()].sort();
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
