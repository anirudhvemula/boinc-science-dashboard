import type { HostInfo } from "../types";

export function suspendReasonLabel(reason: number): string {
  const specialReasons: Record<number, string> = {
    4097: "not connected to Wi-Fi", 4098: "battery charge is low", 4099: "battery thermal protection", 4100: "BOINC GUI is not active",
  };
  if (specialReasons[reason]) return specialReasons[reason];
  const reasons: Array<[number, string]> = [
    [1, "on battery"], [2, "computer in use"], [4, "paused by user"], [8, "time of day"],
    [16, "CPU benchmarks"], [32, "disk space"], [64, "CPU throttling"], [128, "waiting for user inactivity"],
    [256, "startup delay"], [512, "exclusive app running"], [1024, "CPU busy"], [2048, "network quota"], [4096, "operating system"],
  ];
  const labels = reasons.filter(([bit]) => (reason & bit) === bit).map(([, label]) => label);
  return labels.join(", ") || `reason ${reason}`;
}

export function runModeLabel(mode: number | null | undefined): string {
  if (mode === 1) return "Always run";
  if (mode === 2) return "Run based on preferences";
  if (mode === 3) return "Suspended in BOINC Manager";
  return "Not reported";
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatDate(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000);
  return Number.isNaN(date.getTime()) ? "Not provided" : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

export function formatCredit(value: number, format = "system"): string {
  if (format === "compact") return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
  return value.toLocaleString(format === "international" ? "en-US" : undefined, { maximumFractionDigits: 1 });
}

export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "—";
  return `${(value / 1_073_741_824).toLocaleString(undefined, { maximumFractionDigits: 1 })} GiB`;
}

export function formatFlops(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1e12) return `${(value / 1e12).toFixed(1)} TFLOPS`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)} GFLOPS`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)} MFLOPS`;
  return `${value.toLocaleString(undefined, { maximumFractionDigits: 0 })} FLOPS`;
}

export function formatPercent(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "—" : `${Math.round(value)}%`;
}

export function cpuBenchmark(host?: HostInfo | null) {
  return host?.cpuPeakFlops ? host.cpuPeakFlops * (host.cpuCount ?? 1) : null;
}

export function gpuEstimate(host?: HostInfo | null) {
  return host?.coprocessors.reduce((sum, d) => sum + (d.peakFlops ?? 0) * (d.count ?? 1), 0) || null;
}

export function totalEstimatedFlops(host: HostInfo | null) {
  return ((cpuBenchmark(host) ?? 0) + (gpuEstimate(host) ?? 0)) || null;
}

export function localDay(input: string | Date) {
  const d = new Date(input);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}

export function formatAxisValue(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(0)}k`;
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
