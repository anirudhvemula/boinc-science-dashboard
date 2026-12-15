import type { TaskStatus } from "../types";

export function isActiveStatus(status: TaskStatus) {
  return ["Running", "Active", "Finishing", "Wrapping up", "Stopping"].includes(status);
}

const errors = new Set<TaskStatus>(["Computation error", "Upload failed", "Could not start", "Aborted", "Reported with error"]);
export function isErrorStatus(status: TaskStatus) {
  return errors.has(status);
}
