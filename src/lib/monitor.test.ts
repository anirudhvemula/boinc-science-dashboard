import { demoSnapshot } from "./demo";
import { expect, it } from "vitest";
import { deadlines, observe, summarize } from "./monitor";
import { emptyHistory } from "../history";
import type { BoincTask, DashboardSnapshot } from "../types";

it("orders deadlines and separates missing ETAs from late estimates",()=>{
  const task = { deadline: 1000, status:"Running", remainingSeconds:950 } as BoincTask;
  expect(deadlines([task,{...task,reported:true},{...task,deadline:99},
    {...task,deadline:99999,remainingSeconds:null}],100).map(r=>r.risk))
    .toEqual(["Overdue","Likely late","Unknown"]);
});

it("distinguishes a stall, suspension, and missing GPU readings from zero utilization",()=>{
  const s = {endpoint:"host",tasks:[{id:"1",progress:0,status:"Running",resource:"CUDA"}],
    hardwareTelemetry:{nvidiaGpuUsagePercent:null}} as DashboardSnapshot;
  const first = observe(new Map(),s,0);
  expect(first.alerts).toHaveLength(0);
  expect(observe(first.timers,s,60000).alerts).toHaveLength(1);
  s.hardwareTelemetry.nvidiaGpuUsagePercent = 0;
  expect(observe(first.timers,s,900000).alerts[0].message).toContain("stall");
  s.tasks[0].progress = .1;
  expect(observe(first.timers,s,900000).alerts).toHaveLength(0);
  s.tasks[0].status = "Suspended";
  const paused = observe(first.timers,s,900000);
  expect(observe(paused.timers,s,1800000).alerts[0].message).toContain("suspended");
});

it("counts parallel work once, excludes long gaps and groups Monday through Sunday",()=>{
  const h = emptyHistory();
  const date = (hour:number)=>new Date(2026,0,5,hour).toISOString();
  h.trackingStartedAt = date(0);
  h.snapshots = [0,1,25].map(hour=>({capturedAt:date(hour),endpoint:"a",activeTasks:4,knownTasks:4,
    projects:Array.from({length:7},(_,i)=>({name:String(i),url:String(i),hostTotalCredit:hour,
      hostAverageCredit:null,userTotalCredit:null,userAverageCredit:null}))}));
  h.completions = [1,25].map(hour=>({id:String(hour),taskId:"x",taskName:"x",projectName:"0",
    projectUrl:"0",observedAt:date(hour),completedAt:null}));
  expect(summarize(h,false)).toMatchObject({hours:1,count:1,credit:7});
  expect(summarize(h,false).periods).toHaveLength(2);
  expect(summarize(h,true).periods[0][1]).toBe(2);
});

it("keeps timers on 30 s samples without alerting on preferences or advancing CPU time", () => {
  const s = demoSnapshot(1);
  s.tasks = s.tasks.slice(0, 1);
  const task = s.tasks[0];
  task.progress = 0;
  let timers = new Map<string, number>();
  for (let i = 0; i <= 32; i++) {
    task.currentCpuTime = i;
    const state = observe(timers, s, i * 30000);
    expect(state.alerts).toEqual([]);
    timers = state.timers;
  }
  for (let i = 33; i <= 62; i++) {
    const state = observe(timers, s, i * 30000);
    if (i === 62) expect(state.alerts[0].message).toContain("stall");
    timers = state.timers;
  }
  for (const reason of [1, 2, 8, 10, 1024, 4, 32]) {
    s.clientStatus!.taskSuspendReason = reason;
    const start = observe(new Map(), s, 0);
    expect(observe(start.timers, s, 900000).alerts).toHaveLength([4,32].includes(reason) ? 1 : 0);
  }
});

it("keeps recent failures after BOINC drops the task and expires them at 24 hours", () => {
  const now = 1700000000000;
  const s = demoSnapshot(1, now);
  s.tasks = [s.tasks[3]];
  const state = observe(new Map(), s, now);
  expect(state.alerts).toMatchObject([{severity:"error",id:"Simulated client|failed"}]);
  s.tasks = [];
  expect(observe(state.timers,s,now + 30000).alerts).toHaveLength(1);
  expect(observe(state.timers,s,now + 86400000).alerts).toHaveLength(0);
});

it("reserves CPU slots by deadline and excludes failed tasks", () => {
  const demo = demoSnapshot(2);
  const tasks = Array.from({length:50}, (_, i) => ({
    ...demo.tasks[2], id:String(i), remainingSeconds:100, deadline:610+i,
  }));
  const rows = deadlines([...tasks.reverse(), demo.tasks[3]], 0, 8);
  expect(rows).toHaveLength(50);
  expect(rows[0].margin).toBe(510);
  expect(rows[8].margin).toBe(418);
  expect(rows.at(-1)?.risk).toBe("Likely late");
});

it("does not queue an upload behind unfinished CPU work", () => {
  const task = {deadline:1000,remainingSeconds:900} as BoincTask;
  expect(deadlines([task,{...task,deadline:1200,status:"Uploading",remainingSeconds:0}],100)[1].margin).toBe(1100);
});

it("starts a fresh credit baseline after resets and endpoint switches", () => {
  const h = emptyHistory();
  h.snapshots = [100,120,4,9,500,503].map((hostTotalCredit,i) => ({
    capturedAt:new Date(i*60000).toISOString(),endpoint:i<4?"a":"b",activeTasks:1,knownTasks:1,
    projects:[{name:"x",url:"url",hostTotalCredit,hostAverageCredit:null,userTotalCredit:null,userAverageCredit:null}]
  }));
  expect(summarize(h,false).projects[0][1].delta).toBe(3);
  h.snapshots.length=4;
  expect(summarize(h,false).projects[0][1].delta).toBe(5);
});
