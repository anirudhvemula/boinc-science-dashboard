import { describe, expect, it } from "vitest";
import { emptyHistory } from "../history";
import { calculateProjection, makeStatisticsSeries } from "./statistics";

describe("statistics", () => {
  it("sweeps completion events and caps chart points", () => {
    const now = Date.now();
    const history = emptyHistory();
    history.trackingStartedAt = new Date(now - 1_500 * 60_000).toISOString();
    history.completions = Array.from({ length: 1_500 }, (_, index) => {
      const observedAt = new Date(now - (1_500 - index) * 60_000).toISOString();
      return {
        id: `task-${index}`,
        taskId: `task-${index}`,
        taskName: `task-${index}`,
        projectName: "Test project",
        projectUrl: "https://example.test/",
        observedAt,
        completedAt: null,
      };
    });

    const result = makeStatisticsSeries(history, "all", "units");
    expect(result.series[0].points.length).toBeLessThanOrEqual(300);
    expect(result.series[0].points.at(-1)?.value).toBe(1_500);
  });

  it("requires seven days before projecting a task completion rate", () => {
    const history = emptyHistory();
    history.trackingStartedAt = "2026-12-01T00:00:00Z";
    history.snapshots = [
      { capturedAt: "2026-12-01T00:00:00Z", endpoint: "local", projects: [], knownTasks: 0, activeTasks: 0 },
      { capturedAt: "2026-12-08T00:00:00Z", endpoint: "local", projects: [], knownTasks: 0, activeTasks: 0 },
    ];
    history.completions = [{
      id: "task-1", taskId: "task-1", taskName: "task-1", projectName: "Test project",
      projectUrl: "https://example.test/", observedAt: "2026-12-08T00:00:00Z", completedAt: null,
    }];

    expect(calculateProjection(history, "units")).toEqual({ value: 30 / 7, days: 7 });
  });
});

it("projects only recent continuous credit changes and handles attachments and resets", () => {
  const h = emptyHistory();
  h.snapshots = [[0,0],[40,1000],[45,1005,200],[50,1007,205],[60,0],[65,2,900],[70,3,901]].map(([day,...values]) => ({
    capturedAt: new Date(Date.UTC(2025,0,day+1)).toISOString(), endpoint:"local", knownTasks:0,activeTasks:0,
    projects:values.map((value,i) => ({name:String(i),url:String(i),hostTotalCredit:value,
      userTotalCredit:value,hostAverageCredit:null,userAverageCredit:null}))
  }));
  expect(calculateProjection(h,"hostCredit")).toEqual({days:30,value:16});
  expect(makeStatisticsSeries(h,"all","hostCredit").dates[0]).toBe(Date.UTC(2025,0,1));
});

it("keeps every project in the series", () => {
  const h = emptyHistory();
  h.snapshots = [{capturedAt: new Date().toISOString(), endpoint:"local", knownTasks:0, activeTasks:0,
    projects:Array.from({length:7},(_,i)=>({name:String(i),url:String(i),hostTotalCredit:1,
      userTotalCredit:null,hostAverageCredit:null,userAverageCredit:null}))}];
  expect(makeStatisticsSeries(h,"all","hostCredit").series).toHaveLength(7);
});
