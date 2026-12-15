import { describe, expect, it } from "vitest";
import { isActiveStatus } from "./lib/status";
import { emptyHistory, mergeHistory, parseHistory } from "./history";

describe("contribution history", () => {
  it("keeps distinct samples from the same UTC day", () => {
    const history = parseHistory({
      version: 1,
      trackingStartedAt: "2026-12-01T00:00:00Z",
      snapshots: [
        { capturedAt: "2026-12-01T01:00:00Z", endpoint: "local", projects: [], knownTasks: 0, activeTasks: 0 },
        { capturedAt: "2026-12-01T02:00:00Z", endpoint: "local", projects: [], knownTasks: 0, activeTasks: 0 },
      ],
      completions: [],
      taskStates: {},
    });

    expect(history.snapshots).toHaveLength(2);
  });

  it("preserves the current task state when merging an imported file", () => {
    const current = { ...emptyHistory(), taskStates: { "project::task": false } };
    const imported = { ...emptyHistory(), taskStates: { "project::task": true, "project::other": true } };

    expect(mergeHistory(current, imported).taskStates).toEqual({ "project::task": false, "project::other": true });
  });

  it("does not count BOINC-suspended results as active", () => {
    expect(isActiveStatus("Running")).toBe(true);
    expect(isActiveStatus("Suspended")).toBe(false);
  });
});
