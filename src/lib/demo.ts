import type { BoincTask, DashboardSnapshot } from "../types";

export function demoSnapshot(sequence: number, now = Date.now()): DashboardSnapshot {
  const projects = [
    {name: "Rosetta@home", url: "https://boinc.bakerlab.org/rosetta/"},
    {name: "Einstein@Home", url: "https://einsteinathome.org/"},
  ].map((p, i) => ({...p, hostTotalCredit: 9000 + 400*i, userTotalCredit: 14000 + 500*i,
    hostAverageCredit: 810, userAverageCredit: 1200}));
  const tasks = (["Running", "Running", "Ready to start", "Computation error", "Reported"] as const)
    .map((status, i): BoincTask => {
      const project = projects[i%2];
      const elapsed = (sequence * 3 + 900 + i * 400) % 3600;
      const active = status === "Running";
      const completed = status === "Reported";
      const failed = status === "Computation error";
      return {
        id: "demo-" + i, name: "Simulated work unit " + (i+1), projectName: project.name, projectUrl: project.url,
        application: null, status, schedulerState: null, progress: active ? elapsed/3600 : completed ? 1 : null,
        progressRate: null, remainingSeconds: active ? 3600 - elapsed : 3600, deadline: now/1000 + 93000 + i*7200,
        resource: "1 CPU", resourceKind: "cpu", cpuCount: 1, finalCpuTime: null, finalElapsedTime: null,
        currentCpuTime: active ? elapsed : null, elapsedTime: active ? elapsed : null, receivedTime: null,
        workingSetSizeSmoothed: null, slot: active ? i : null, schedulerWait: false, schedulerWaitReason: null,
        networkWait: false, suspendedViaGui: false, coprocMissing: false, readyToReport: failed, gotServerAck: completed,
        completed, reported: completed, completedAt: completed || failed ? now/1000 - 600 : null,
      };
    });
  return {
    sequence, endpoint: "Simulated client", clientVersion: "Demo", projects, tasks,
    clientStatus: {taskMode: 2, gpuMode: 2, networkMode: 2, taskSuspendReason: 0, networkSuspendReason: 0},
    hardwareTelemetry: {cpuUsagePercent: 50 + Math.sin(sequence/3)*20, nvidiaGpuUsagePercent: null},
    hostInfo: {cpuModel: "Simulated CPU", cpuCount: 8, memoryBytes: 16*1024**3, cpuPeakFlops: 5e9, coprocessors: []},
  };
}
