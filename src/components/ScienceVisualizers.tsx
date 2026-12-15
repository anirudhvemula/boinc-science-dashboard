import { visualizerFor } from "../projects";
import type { ReactNode } from "react";

export function ScienceVisualizer({ projectUrl, projectName, applications }: { projectUrl: string; projectName: string; applications: string[] }) {
  const visual = visualizerFor(projectUrl, projectName, applications);
  if (visual === "markers") return <Illustration label="ILLUSTRATIVE GENE LOCUS · NOT WORK-UNIT DATA"><svg viewBox="0 0 260 88" role="img" aria-label="Illustrative chromosome locus with one highlighted segment"><path className="chromosome-backbone" d="M18 43H242" /><path className="chromosome-highlight" d="M133 43h24" /><g className="gene-markers">{[30, 58, 89, 111, 133, 157, 184, 215, 234].map((x, index) => <g key={x}><path d={`M${x} 27v32`} /><circle cx={x} cy={index === 4 ? 43 : index % 2 ? 31 : 55} r={index === 4 ? 4 : 2} /></g>)}</g><text x="145" y="18" textAnchor="middle">MARKER</text><text x="18" y="77">CHROMOSOME · SCHEMATIC</text></svg></Illustration>;
  if (visual === "pulsar") return <Illustration label="ILLUSTRATIVE PULSAR BEAM · NO TASK SIGNAL DATA"><svg viewBox="0 0 260 88" role="img" aria-label="Illustrative rotating pulsar beam and radio signal"><path className="spectrogram-line" d="M12 68h236M12 19h236" /><g className="pulsar-beams"><path d="M130 45 37 24 44 18 130 40Z" /><path d="M130 45 222 67 215 73 130 50Z" /></g><circle className="pulsar-star" cx="130" cy="45" r="8" /><circle className="pulsar-core" cx="130" cy="45" r="3" /><path className="pulsar-signal" d="M16 57h17l5-12 7 24 8-28 8 16h20l5-8 6 19 6-28 7 17h20l5-10 7 19 7-25 7 14h26l6-8 7 17 8-25 7 17h22" /><text x="14" y="14">RADIO SIGNAL · SCHEMATIC</text></svg></Illustration>;
  if (visual === "stream") return <Illustration label="ILLUSTRATIVE STELLAR STREAM · NOT WORK-UNIT COORDINATES"><svg viewBox="0 0 260 88" role="img" aria-label="Illustrative galaxy halo and stellar stream"><ellipse className="galaxy-disk" cx="126" cy="45" rx="42" ry="12" /><ellipse className="galaxy-halo" cx="126" cy="45" rx="68" ry="27" /><path className="stellar-stream stream-a" d="M20 68Q76 60 108 43T238 22" /><path className="stellar-stream stream-b" d="M27 25Q83 31 123 50T233 72" />{Array.from({ length: 18 }, (_, index) => <circle key={index} className="halo-star" cx={18 + (index * 37 % 224)} cy={13 + (index * 23 % 58)} r={index % 4 === 0 ? 1.4 : .8} />)}<circle className="galaxy-core" cx="126" cy="45" r="4" /><text x="13" y="82">MILKY WAY HALO · SCHEMATIC</text></svg></Illustration>;
  return null;
}

function Illustration({ children, label }: { children: ReactNode; label: string }) {
  return <div className="project-visualizer">{children}<span>{label}</span></div>;
}

