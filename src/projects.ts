export type ProjectScience = {
  summary: string;
  applicationSummary: (application: string | null) => string | null;
  scienceSourceName: string;
  scienceSourceUrl: string;
  applicationSourceName: string;
  applicationSourceUrl: string;
};

export type ProjectAppearance = {
  accent: string;
  icon: "molecule" | "orbit";
  displayName: (taskName: string, application: string | null) => string;
  isHighlightedTask: (taskName: string, application: string | null) => boolean;
};

const defaultAppearance: ProjectAppearance = {
  accent: "#70d9ce",
  icon: "orbit",
  displayName: (taskName) => taskName,
  isHighlightedTask: () => false,
};

type Project = {
  matches: RegExp;
  discipline: string;
  appearance: ProjectAppearance;
  visualizer: "pulsar" | "stream" | "markers" | null;
  route: { id: string; institution: string; city: string; x: number; y: number } | null;
  details: ProjectScience;
};

export const projects: Project[] = [
  {
    matches: /milkyway\.cs|milkyway@home|milkywayathome|milky way/i,
    discipline: "Astrophysics",
    visualizer: "stream",
    route: { id: "milkyway", institution: "Rensselaer Polytechnic Institute", city: "Troy, NY", x: 174, y: 73 },
    appearance: { ...defaultAppearance, accent: "#e6ad72" },
    details: {
      summary: "Uses volunteer computing and Sloan Digital Sky Survey data to model stellar streams in the Milky Way, helping researchers study how our galaxy formed and how its halo is structured.",
      applicationSummary: (application) => application && /n.?body/i.test(application)
        ? "The project describes this N-body application as simulating dwarf galaxies in the Milky Way’s gravitational field and comparing those models with observed halo structures."
        : application ? "This application name is reported by BOINC. The project’s published overview describes the broader Milky Way modeling research, but does not document this specific application name." : null,
      scienceSourceName: "MilkyWay@home · Science",
      scienceSourceUrl: "https://milkyway.cs.rpi.edu/milkyway/science.php",
      applicationSourceName: "MilkyWay@home · Applications",
      applicationSourceUrl: "https://milkyway.cs.rpi.edu/milkyway/apps.php",
    },
  },
  {
    matches: /escatter11\.fullerton|nfs@home/i,
    discipline: "Number theory",
    visualizer: null,
    route: { id: "nfs", institution: "California State University, Fullerton", city: "Fullerton", x: 82, y: 93 },
    appearance: { ...defaultAppearance, accent: "#a49af2" },
    details: {
      summary: "NFS@Home distributes the lattice-sieving stage of the Number Field Sieve, a method used to factor very large integers. Each work unit covers an independent slice of a sieving search; later post-processing is performed separately.",
      applicationSummary: (application) => {
        if (!application) return null;
        if (/cuda.?sieve|gpu.?sieve/i.test(application)) return "This is NFS@Home’s GPU lattice-sieving application. It computes an assigned slice of the Number Field Sieve workload; BOINC progress is task progress, not a factorization result.";
        if (/sieve|lasieve/i.test(application)) return "This application performs an assigned lattice-sieving slice for the Number Field Sieve. NFS@Home documents separate later post-processing; a completed task alone is not a factorization result.";
        return "The application name is reported by BOINC. NFS@Home describes its project workload as lattice sieving for the Number Field Sieve; this name is not independently mapped to a narrower method.";
      },
      scienceSourceName: "NFS@Home · About the project",
      scienceSourceUrl: "https://escatter11.fullerton.edu/nfs/about.php",
      applicationSourceName: "NFS@Home · Applications and method",
      applicationSourceUrl: "https://escatter11.fullerton.edu/nfs/about.php",
    },
  },
  {
    matches: /worldcommunitygrid|world community grid|\bwcg\b/i,
    discipline: "Health research",
    visualizer: "markers",
    route: { id: "worldcommunitygrid", institution: "Krembil Research Institute", city: "Toronto", x: 153, y: 61 },
    appearance: {
      ...defaultAppearance,
      accent: "#88cf9a",
      icon: "molecule",
      isHighlightedTask: (taskName, application) => /^MCM1_/i.test(taskName) || /mapping cancer markers|\bmcm\b/i.test(application ?? ""),
      displayName: (taskName, application) => /^MCM1_/i.test(taskName) || /mapping cancer markers|\bmcm\b/i.test(application ?? "") ? `Mapping Cancer Markers · ${taskName}` : taskName,
    },
    details: {
      summary: "World Community Grid hosts separate volunteer-computing applications for research projects. The application reported for each task determines which project summary applies.",
      applicationSummary: (application) => {
        if (!application) return null;
        if (/mapping cancer markers|\bmcm\b/i.test(application)) return "Mapping Cancer Markers analyzes combinations of molecular markers from patient samples. A work-unit identifier does not identify a specific gene or marker, so none is inferred here.";
        if (/african rainfall|rainfall project|\barp\b/i.test(application)) return "The African Rainfall Project analyzes rainfall observations to improve understanding of precipitation patterns in Africa. The task name does not identify a particular result.";
        return "This application name is reported by BOINC. World Community Grid has hosted distinct research workloads, so the science is not inferred from an unfamiliar application name.";
      },
      scienceSourceName: "World Community Grid · Research projects",
      scienceSourceUrl: "https://www.worldcommunitygrid.org/research",
      applicationSourceName: "World Community Grid · Project research",
      applicationSourceUrl: "https://www.worldcommunitygrid.org/research",
    },
  },
  {
    matches: /climateprediction|climate prediction/i,
    discipline: "Climate science",
    visualizer: null,
    route: null,
    appearance: { ...defaultAppearance, accent: "#70d9ce" },
    details: {
      summary: "Runs climate models on volunteers’ computers to investigate current and future climate conditions and their effects on people and infrastructure.",
      applicationSummary: (application) => application ? "The project explains that BOINC tasks run climate models and return their model output. The exact experiment depends on the application and work batch." : null,
      scienceSourceName: "climateprediction.net · About",
      scienceSourceUrl: "https://climateprediction.net/",
      applicationSourceName: "climateprediction.net · How it works",
      applicationSourceUrl: "https://climateprediction.net/volunteer-your-computer/how-it-works",
    },
  },
  {
    matches: /lhcathome|lhc@home/i,
    discipline: "Particle physics",
    visualizer: null,
    route: null,
    appearance: { ...defaultAppearance, accent: "#e884a6" },
    details: {
      summary: "CERN’s volunteer-computing platform supports physics studies connected with the Large Hadron Collider, including accelerator and experiment simulations.",
      applicationSummary: (application) => {
        if (!application) return null;
        if (/sixtrack/i.test(application)) return "SixTrack simulates particles as they travel around the LHC ring. The results help CERN evaluate long-term beam stability and operating conditions.";
        if (/atlas/i.test(application)) return "ATLAS@home runs simulation work for the ATLAS experiment at CERN, supporting research into the fundamental forces and particles of the Universe.";
        if (/cms/i.test(application)) return "CMS@home supports CMS searches for physics beyond the Standard Model, including possible extra dimensions and dark matter candidates.";
        if (/test.?4.?theory|theory/i.test(application)) return "Test4Theory simulates high-energy particle collisions that researchers can compare with real collision data.";
        return "This application name is reported by BOINC. LHC@home hosts several distinct CERN workloads, so its specific role is not inferred here.";
      },
      scienceSourceName: "CERN · LHC@home",
      scienceSourceUrl: "https://lhcathome.web.cern.ch/",
      applicationSourceName: "CERN · LHC@home projects",
      applicationSourceUrl: "https://lhcathome.web.cern.ch/projects",
    },
  },
  {
    matches: /asteroidsathome|asteroids@home/i,
    discipline: "Planetary science",
    visualizer: null,
    route: null,
    appearance: { ...defaultAppearance, accent: "#ffcb77" },
    details: {
      summary: "Processes asteroid brightness observations with lightcurve inversion to derive asteroid shape models, spin directions, and rotation periods.",
      applicationSummary: (application) => application ? "The project describes its BOINC computation as lightcurve inversion: comparing measured brightness changes with candidate rotating-shape models." : null,
      scienceSourceName: "Asteroids@home · Project",
      scienceSourceUrl: "https://asteroidsathome.net/boinc/",
      applicationSourceName: "Asteroids@home · Project method",
      applicationSourceUrl: "https://asteroidsathome.net/",
    },
  },
  {
    matches: /boinc\.bakerlab\.org|rosetta@home/i,
    discipline: "Structural biology",
    visualizer: null,
    route: null,
    appearance: { ...defaultAppearance, accent: "#e09cea", icon: "molecule" },
    details: {
      summary: "Uses volunteer computing to predict three-dimensional protein structures and explore protein design, research that can inform biological and medical studies.",
      applicationSummary: (application) => application ? "The project describes its application as evaluating possible protein structures and related protein-design problems. The specific calculation depends on the work unit." : null,
      scienceSourceName: "Rosetta@home · About",
      scienceSourceUrl: "https://boinc.bakerlab.org/rosetta/rah/rah_about.php",
      applicationSourceName: "Rosetta@home · About",
      applicationSourceUrl: "https://boinc.bakerlab.org/rosetta/rah/rah_about.php",
    },
  },
  {
    matches: /einstein\.phys|einstein@home|einsteinathome/i,
    discipline: "Astrophysics",
    visualizer: "pulsar",
    route: { id: "einstein", institution: "Max Planck Institute for Gravitational Physics", city: "Hannover", x: 193, y: 42 },
    appearance: { ...defaultAppearance, accent: "#6fb9e7" },
    details: {
      summary: "Searches telescope data for signals from spinning neutron stars, including pulsars, using volunteer computing to sift through large astrophysical datasets.",
      applicationSummary: (application) => {
        if (!application) return null;
        if (/binary.*radio.*pulsar.*meer.?kat|meer.?kat.*binary.*radio.*pulsar/i.test(application)) return "Searches MeerKAT radio-telescope data for very short-period binary pulsars: rapidly rotating neutron stars in compact orbiting systems. The search uses volunteer computing; BOINC progress does not indicate a candidate or discovery.";
        return "The application name is reported by BOINC. Einstein@Home runs different searches over radio, gamma-ray, and gravitational-wave data, so the dataset is not inferred from an unfamiliar name.";
      },
      scienceSourceName: "Max Planck Institute · Einstein@Home",
      scienceSourceUrl: "https://www.aei.mpg.de/43575/einstein-home",
      applicationSourceName: "Max Planck Institute · Radio pulsars",
      applicationSourceUrl: "https://www.aei.mpg.de/pulsars",
    },
  },
];

export function projectFor(url: string, name = "") {
  return projects.find(project => project.matches.test(url + " " + name));
}

export function getProjectScience(url: string, name: string) {
  return projectFor(url, name)?.details ?? null;
}

const marker = /mapping cancer markers|\bMCM\b|\bMCM1_/i;
export function getProjectDiscipline(url: string, name: string, taskName = ""): string | null {
  const project = projectFor(url, name);
  if (project?.visualizer === "markers" && marker.test(taskName)) return "Genomics";
  return project?.discipline ?? null;
}

export function visualizerFor(url: string, name: string, applications: string[]) {
  const id = projectFor(url, name)?.visualizer;
  return id === "markers" && !applications.some(app => marker.test(app)) ? null : id;
}

export function getProjectAppearance(url: string, name: string): ProjectAppearance {
  const identity = `${url} ${name}`;
  const appearance = projectFor(identity)?.appearance;
  return appearance ?? { ...defaultAppearance, accent: fallbackProjectColor(identity) };
}

export function isHighlightedTask(task: { name: string; application: string | null; projectName: string; projectUrl: string }): boolean {
  return getProjectAppearance(task.projectUrl, task.projectName).isHighlightedTask(task.name, task.application);
}

export function taskDisplayName(task: { name: string; application: string | null; projectName: string; projectUrl: string }): string {
  return getProjectAppearance(task.projectUrl, task.projectName).displayName(task.name, task.application);
}

export function projectColor(identity: string, name = ""): string {
  const appearance = projectFor(identity, name);
  if (appearance) return appearance.appearance.accent;
  return fallbackProjectColor(identity);
}

function fallbackProjectColor(identity: string): string {
  const projectColors = ["#70d9ce", "#e6ad72", "#9f9af2", "#8ac78e", "#6fb9e7", "#e884a6"];
  let hash = 0;
  for (const character of identity) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return projectColors[Math.abs(hash) % projectColors.length];
}
