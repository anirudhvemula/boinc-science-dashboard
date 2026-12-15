import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { memo, useState, type ReactNode } from "react";
import type { StatisticSeries } from "../lib/statistics";
import { formatAxisValue } from "../lib/format";
import { getProjectAppearance, isHighlightedTask } from "../science";

export function PageIntro({ eyebrow, title }: { eyebrow: string; title: string }) {
  return <section className="page-intro"><div className="eyebrow"><span className="eyebrow-line" /> {eyebrow}</div><h1>{title}</h1></section>;
}

export function MetricCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: "projects" | "running" | "waiting" | "client"; tone: "cyan" | "green" | "violet" | "muted" }) {
  return <article className="metric-card"><div className="metric-card-top"><span>{label}</span><span className={`metric-icon ${tone}`}><MetricIcon type={icon} /></span></div><div className={`metric-value ${tone === "muted" ? "muted-value" : ""}`}>{value}</div><div className="metric-detail">{detail}</div><div className={`metric-accent ${tone}`} /></article>;
}

export function ProjectIcon({ projectUrl, projectName, taskName = "", application = null, running = false }: {
  projectUrl: string; projectName: string; taskName?: string; application?: string | null; running?: boolean;
}) {
  const appearance = getProjectAppearance(projectUrl, projectName);
  if (appearance.icon === "molecule" || isHighlightedTask({ name: taskName, application, projectName, projectUrl })) return <MoleculeGlyph />;
  return <TaskGlyph running={running} />;
}

export function webUrl(href: string) {
  try {
    const url = new URL(href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = webUrl(href);
  if (!url) return <span>{children} (invalid web link)</span>;
  return <><a className={className} href={url} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (!isTauri()) return;
    event.preventDefault();
    setFailed(null);
    void openUrl(url).catch(() => setFailed(url));
  }}>{children} ↗</a>{failed === url && <span role="alert"> Couldn’t open link. Copy the address and open it in your browser.</span>}</>;
}

export const ContributionChart = memo(function ContributionChart({ series, dates }: { series: StatisticSeries[]; dates: number[] }) {
  const width = 900;
  const height = 300;
  const left = 145;
  const right = 22;
  const top = 24;
  const bottom = 43;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const allPoints = series.flatMap((item) => item.points);
  if (!allPoints.length || !dates.length) return <p>No recorded points yet.</p>;
  let low = allPoints.reduce((value, point) => Math.min(value, point.value), Number.POSITIVE_INFINITY);
  let high = allPoints.reduce((value, point) => Math.max(value, point.value), Number.NEGATIVE_INFINITY);
  if (low === high) { const pad = Math.max(Math.abs(high) * 0.04, 1); low = Math.max(0, low - pad); high += pad; }
  const range = high - low;
  const minDate = dates.reduce((value, at) => Math.min(value, at), Number.POSITIVE_INFINITY);
  const maxDate = dates.reduce((value, at) => Math.max(value, at), Number.NEGATIVE_INFINITY);
  const x = (at: number) => left + ((at - minDate) / Math.max(1, maxDate - minDate)) * plotWidth;
  const y = (value: number) => top + ((high - value) / range) * plotHeight;
  const gridValues = [high, low + range / 2, low];
  const dateLabel = (at: number) => new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
  return <div className="chart-scroll"><svg className="contribution-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Line chart comparing ${series.map((item) => item.name).join(", ")}`}>
    <title>Contribution history by project</title>
    <desc>Line chart of recorded project values over time. Each line uses the measure selected above.</desc>
    {gridValues.map((value, index) => <g key={index}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} className="chart-gridline" /><text x={left - 10} y={y(value) + 4} textAnchor="end" className="chart-axis-label">{range < high / 10 || range < 1000 ? value.toLocaleString(undefined, { maximumFractionDigits: 3 }) : formatAxisValue(value)}</text></g>)}
    <text x={left} y={height - 11} className="chart-axis-label">{dateLabel(minDate)}</text><text x={width - right} y={height - 11} textAnchor="end" className="chart-axis-label">{dateLabel(maxDate)}</text>
    {series.map((item) => {
      const d = item.points.map((point, index) => `${index ? "L" : "M"} ${x(point.at).toFixed(2)} ${y(point.value).toFixed(2)}`).join(" ");
      return <g key={item.key}><path d={d} pathLength={1} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />{item.points.slice(-1).map((point) => <circle key={`${point.at}-${point.value}`} cx={x(point.at)} cy={y(point.value)} r="3.4" fill={item.color}><title>{item.name}: {point.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} · {dateLabel(point.at)}</title></circle>)}</g>;
    })}
  </svg></div>;
});

export function OrbitIcon() {
  return <svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="5" fill="currentColor" /><ellipse cx="24" cy="24" rx="19" ry="8.5" stroke="currentColor" strokeWidth="1.4" transform="rotate(-35 24 24)" /><ellipse cx="24" cy="24" rx="19" ry="8.5" stroke="currentColor" strokeWidth="1.4" transform="rotate(38 24 24)" /><circle cx="37.4" cy="14.5" r="2.7" fill="#9CEBDE" /></svg>;
}

export function NavIcon({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 24 24" className="nav-icon" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

export function RefreshIcon({ spinning = false }: { spinning?: boolean }) {
  return <svg className={`refresh-icon ${spinning ? "spinning" : ""}`} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.8-3L3 11m0-5v5h5m-4 2a8 8 0 0 0 14.8 3L21 13m0 5v-5h-5" /></svg>;
}

export function LockIcon() {
  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" /></svg>;
}

function MetricIcon({ type }: { type: string }) {
  if (type === "projects") return <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7.5" /><path d="M3 12h18M12 4.5c2.2 2 3.2 4.5 3.2 7.5s-1 5.5-3.2 7.5c-2.2-2-3.2-4.5-3.2-7.5s1-5.5 3.2-7.5Z" /></svg>;
  if (type === "running") return <svg viewBox="0 0 24 24" fill="none"><path d="m8 5 11 7-11 7V5Z" /></svg>;
  if (type === "waiting") return <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></svg>;
  return <svg viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="12" rx="2" /><path d="M9 20h6m-3-3v3M8 9h8m-8 4h5" /></svg>;
}

function MoleculeGlyph() {
  return <svg className="project-icon-molecule" viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="m10 12 9 5m2 1 8 5m-10-3-5 8m9-10 5-9" stroke="currentColor" strokeWidth="1.5" /><circle cx="9" cy="11" r="4" fill="currentColor" /><circle cx="22" cy="19" r="4.5" fill="currentColor" /><circle cx="31" cy="25" r="4" fill="currentColor" /><circle cx="14" cy="30" r="3.5" fill="currentColor" /><circle cx="29" cy="8" r="3" fill="currentColor" /></svg>;
}

function TaskGlyph({ running }: { running: boolean }) {
  return <svg viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="12.5" stroke="currentColor" strokeWidth="1" opacity=".32" /><circle cx="20" cy="20" r="7.5" stroke="currentColor" strokeWidth="1" opacity=".52" /><circle cx="20" cy="20" r="2.8" fill="currentColor" /><ellipse cx="20" cy="20" rx="17" ry="6" stroke="currentColor" strokeWidth="1" transform="rotate(-34 20 20)" opacity={running ? ".8" : ".35"} /><circle cx="32.5" cy="12.7" r="2" fill="currentColor" /></svg>;
}
