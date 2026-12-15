export type { ProjectData as ProjectSummary } from "../src-tauri/bindings/ProjectData";
export type { Task as BoincTask } from "../src-tauri/bindings/Task";
export type { TaskStatus } from "../src-tauri/bindings/TaskStatus";
export type { ResourceKind } from "../src-tauri/bindings/ResourceKind";
export type { ClientStatus } from "../src-tauri/bindings/ClientStatus";
export type { DashboardSnapshot } from "../src-tauri/bindings/DashboardSnapshot";
export type { HostInfo } from "../src-tauri/bindings/HostInfo";
export type { CoprocessorInfo } from "../src-tauri/bindings/CoprocessorInfo";

export type Section = "Health Center" | "Dashboard" | "Experiments" | "Statistics" | "My Impact" | "Explore Science" | "Hardware" | "Community" | "Settings";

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
  resourceKind?: "cpu" | "gpu" | null;
};

export type ContributionHistory = {
  version: 1;
  trackingStartedAt: string | null;
  snapshots: HistorySnapshot[];
  completions: CompletionEvent[];
  taskStates: Record<string, boolean>;
};
