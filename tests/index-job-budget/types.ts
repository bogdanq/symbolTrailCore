import type Piscina from "piscina";
import type {
  WorkerJob,
  WorkerResult,
} from "../../src/code-index/run/parse/worker-protocol.ts";

export type ParsePool = Piscina<WorkerJob, WorkerResult>;

export type Scenario = {
  jobs: number;
  roots: number;
  emptyFirst: boolean;
  files: number;
  semanticWorkers: number;
  schedule?: string;
  filesPerSession?: number;
};

export type BudgetInput = {
  directory: string;
  roots: { name: string; path: string }[];
  expectedFiles: number;
  filesPerRoot: number;
  scenario: Scenario;
};

export type Observation = {
  pools: Set<ParsePool>;
  parsed: WorkerJob[];
  assigned: Map<number, { name: string; fileId: string }[]>;
  progress: string[];
  opened: Map<string, number>;
  profiles: { workerCount: number; jobCount: number; sessions: number }[];
  parseExecutors: number;
  semanticExecutors: number;
  maximumExecutors: number;
  forks: number;
};

export function createObservation(): Observation {
  return {
    pools: new Set(),
    parsed: [],
    assigned: new Map(),
    progress: [],
    opened: new Map(),
    profiles: [],
    parseExecutors: 0,
    semanticExecutors: 0,
    maximumExecutors: 0,
    forks: 0,
  };
}

export const SCENARIOS: Scenario[] = [
  { jobs: 1, roots: 3, emptyFirst: false, files: 8, semanticWorkers: 1 },
  { jobs: 3, roots: 1, emptyFirst: false, files: 8, semanticWorkers: 1 },
  { jobs: 2, roots: 3, emptyFirst: true, files: 8, semanticWorkers: 2 },
  { jobs: 3, roots: 1, emptyFirst: false, files: 768, semanticWorkers: 1 },
  { jobs: 3, roots: 1, emptyFirst: false, files: 1536, semanticWorkers: 1 },
  {
    jobs: 3,
    roots: 1,
    emptyFirst: false,
    files: 1536,
    semanticWorkers: 2,
    schedule: "affinity",
  },
  {
    jobs: 3,
    roots: 1,
    emptyFirst: false,
    files: 768,
    semanticWorkers: 2,
    filesPerSession: 512,
    schedule: "affinity",
  },
  {
    jobs: 3,
    roots: 1,
    emptyFirst: false,
    files: 1536,
    semanticWorkers: 3,
    filesPerSession: 512,
    schedule: "affinity",
  },
  {
    jobs: 3,
    roots: 1,
    emptyFirst: false,
    files: 8,
    semanticWorkers: 3,
    schedule: "files",
  },
];
