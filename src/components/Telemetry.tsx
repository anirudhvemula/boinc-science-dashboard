import type { CSSProperties } from "react";
import type { BoincTask } from "../types";
import { isActiveStatus } from "../lib/status";

import { useId } from "react";
import { projects } from "../projects";

const routes = projects.flatMap(p => p.route ? [{...p.route, match: p.matches, color: p.appearance.accent}] : []);

export function InstitutionGlobe({ tasks }: { tasks: BoincTask[] }) {
  const runningProjects = tasks.filter((task) => isActiveStatus(task.status));
  const activeRoutes = routes.filter((route) => runningProjects.some((task) => route.match.test(`${task.projectUrl} ${task.projectName}`)));
  const host = { x: 130, y: 76 };
  const id = useId();
  return <section className="institution-globe-panel" aria-label="Illustrative connections to research institutions">
    <div className="control-panel-heading"><span>INSTITUTION LINKS</span><span className="globe-live-key"><i /> RUNNING PROJECT</span></div>
    <svg className="institution-globe" viewBox="0 0 260 150" role="img" aria-label="Illustrative routes from this local computer to research institution locations">
      <defs><pattern id={id + "-dots"} width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#70b6af" fillOpacity=".25" /></pattern><radialGradient id={id + "-fill"}><stop offset="0" stopColor="#173940" stopOpacity=".38" /><stop offset="1" stopColor="#0a1720" stopOpacity=".1" /></radialGradient></defs>
      <circle cx="130" cy="76" r="66" fill={`url(#${id}-fill)`} stroke="#4e827f" strokeOpacity=".4" />
      <circle cx="130" cy="76" r="63" fill={`url(#${id}-dots)`} />
      <ellipse cx="130" cy="76" rx="31" ry="66" fill="none" stroke="#5b8d89" strokeOpacity=".24" />
      <ellipse cx="130" cy="76" rx="57" ry="24" fill="none" stroke="#5b8d89" strokeOpacity=".24" />
      <path d="M65 76h130M79 44h102M79 108h102" stroke="#5b8d89" strokeOpacity=".14" />
      {activeRoutes.map((route) => <g key={route.id} className="institution-route-active" style={{ "--route-color": route.color } as CSSProperties & { "--route-color": string }}>
        <path d={`M ${host.x} ${host.y} Q ${(host.x + route.x) / 2} ${Math.min(host.y, route.y) - 29} ${route.x} ${route.y}`} />
        <circle cx={route.x} cy={route.y} r="3" />
      </g>)}
      <circle className="local-host-node" cx={host.x} cy={host.y} r="4" />
      <text x="130" y="93" textAnchor="middle">LOCAL HOST*</text>
      {activeRoutes.map((route) => <text key={`${route.id}-label`} x={route.x} y={route.y - 7} textAnchor="middle" fill={route.color}>{route.city}</text>)}
    </svg>
    <div className="globe-routes-list">{activeRoutes.length ? activeRoutes.map((route) => <span key={route.id}><i style={{ background: route.color }} />{route.institution} · {route.city}</span>) : <span>No supported mapped project is running right now.</span>}</div>
    <small className="globe-provenance">* Host marker is schematic; BOINC does not provide host location or global volunteer pings.</small>
  </section>;
}

