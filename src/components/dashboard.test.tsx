import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContributionChart, ExternalLink, webUrl } from "./Shared";
import { TaskCard, taskGroup } from "./TaskComponents";
import { demoSnapshot } from "../lib/demo";
import { totalEstimatedFlops, formatBytes } from "../lib/format";
import { projectFor, projects } from "../projects";
import { emptyHistory } from "../history";
import { getProgression } from "../lib/achievements";

it("shows errors outside the completed group, without a success footer", () => {
  const task = demoSnapshot(1).tasks[3];
  task.reported = true;
  task.progress = 1;
  expect(taskGroup(task)).toBe("error");
  const markup = renderToStaticMarkup(<TaskCard task={task} index={0} />);
  expect(markup).toContain("task-status error");
  expect(markup).not.toContain("Ready to report");
  expect(markup).not.toContain(">100%");
});

it("rejects non-web URLs and opens browser links separately", () => {
  for (const url of ["file:///x","javascript:alert(1)","mailto:a@example.com","//example.org","bad"])
    expect(webUrl(url)).toBeNull();
  for (const url of ["https://example.org","http://example.org"]) {
    expect(webUrl(url)).toBe(url + "/");
    expect(renderToStaticMarkup(<ExternalLink href={url}>test</ExternalLink>)).toContain('target="_blank"');
  }
});

it("renders an empty chart without invalid coordinates", () => {
  expect(renderToStaticMarkup(<ContributionChart dates={[]} series={[]} />)).toContain("No recorded points");
});

it("counts Rosetta and groups active days by local midnight", () => {
  expect(projects).toHaveLength(8);
  expect(projectFor("https://boinc.bakerlab.org/rosetta/")?.appearance.icon).toBe("molecule");
  const h = emptyHistory();
  h.snapshots = [23,24].map(hour => ({capturedAt:new Date(2025,6,3,hour).toISOString(),projects:[],
    knownTasks:1,activeTasks:1,endpoint:"local"}));
  h.completions = [{id:"a",taskId:"a",taskName:"a",projectName:"Rosetta@home",projectUrl:"",observedAt:h.snapshots[0].capturedAt,completedAt:null}];
  expect(getProgression(h)).toMatchObject({activeDays:2,disciplineCount:1});
});

it("scales CPU and GPU capability by device counts", () => {
  const host = demoSnapshot(1).hostInfo!;
  host.coprocessors = [{kind:"GPU",name:"GPU",count:2,peakFlops:1e12}];
  expect(totalEstimatedFlops(host)).toBe(2.04e12);
  expect(formatBytes(2**30)).toBe("1 GiB");
});

it("keeps the deadline badge on a running task past its deadline", () => {
  const task = {...demoSnapshot(1).tasks[0], status:"Running" as const, deadline:Date.now()/1000-1, reported:false, gotServerAck:false};
  expect(renderToStaticMarkup(<TaskCard task={task} index={0} />)).toContain("OVERDUE");
});
