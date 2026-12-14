export type ProjectSummary = {
  name: string;
  url: string;
  hostTotalCredit: number | null;
  hostAverageCredit: number | null;
  userTotalCredit: number | null;
  userAverageCredit: number | null;
};

export type BoincTask = {
  id: string;
  name: string;
  projectName: string;
  projectUrl: string;
  application: string | null;
  status: string;
  schedulerState: number | null;
  progress: number | null;
  progressRate: number | null;
  remainingSeconds: number | null;
  deadline: number | null;
  resource: string | null;
  resourceKind: "cpu" | "gpu";
  cpuCount: number | null;
  finalCpuTime: number | null;
  finalElapsedTime: number | null;
  currentCpuTime: number | null;
  elapsedTime: number | null;
  receivedTime: number | null;
  workingSetSizeSmoothed: number | null;
  slot: number | null;
  schedulerWait: boolean;
  schedulerWaitReason: string | null;
  networkWait: boolean;
  suspendedViaGui: boolean;
  coprocMissing: boolean;
  readyToReport: boolean;
  gotServerAck: boolean;
  completed: boolean;
  reported: boolean;
  completedAt: number | null;
};

export type ClientStatus = {
  taskSuspendReason: number | null;
  networkSuspendReason: number | null;
  taskMode: number | null;
  networkMode: number | null;
  gpuMode: number | null;
};

export type DashboardSnapshot = {
  endpoint: string;
  clientVersion: string | null;
  projects: ProjectSummary[];
  tasks: BoincTask[];
  clientStatus: ClientStatus | null;
};

export type Section = "Dashboard" | "Experiments" | "Statistics" | "My Impact" | "Explore Science" | "Hardware" | "Community" | "Settings";

export type HistoryProject = {
  name: string;
  url: string;
  hostTotalCredit: number | null;
  hostAverageCredit: number | null;
  userTotalCredit: number | null;
  userAverageCredit: number | null;
};

export type HistorySnapshot = {
  capturedAt: string;
  endpoint: string;
  projects: HistoryProject[];
  knownTasks: number;
  activeTasks: number;
};

export type CompletionEvent = {
  id: string;
  taskId: string;
  taskName: string;
  projectName: string;
  projectUrl: string;
  observedAt: string;
  completedAt: string | null;
};

export type ContributionHistory = {
  version: 1;
  trackingStartedAt: string | null;
  snapshots: HistorySnapshot[];
  completions: CompletionEvent[];
  taskStates: Record<string, boolean>;
};
