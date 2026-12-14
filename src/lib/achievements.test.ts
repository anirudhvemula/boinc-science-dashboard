import { describe, expect, it } from "vitest";
import { emptyHistory } from "../history";
import { getAchievements } from "./achievements";

describe("achievements", () => {
  it("unlocks result and project badges from observed history", () => {
    const history = emptyHistory();
    history.completions = [
      { id: "one", taskId: "one", taskName: "one", projectName: "Project A", projectUrl: "https://a.test/", observedAt: "2026-12-01T00:00:00Z", completedAt: null },
      { id: "two", taskId: "two", taskName: "two", projectName: "Project B", projectUrl: "https://b.test/", observedAt: "2026-12-02T00:00:00Z", completedAt: null },
    ];

    const achievements = getAchievements(history);
    expect(achievements.find((item) => item.id === "first-result")?.unlockedAt).toBe("2026-12-01T00:00:00Z");
    expect(achievements.find((item) => item.id === "two-projects")?.unlockedAt).toBe("2026-12-02T00:00:00Z");
    expect(achievements.find((item) => item.id === "five-projects")?.progress).toBe(2);
  });
});
