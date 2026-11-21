import type { Project } from "../semantic/project.ts";

export type ProgramMemoryStatistics = {
  liveProgramCount: number;
  sourceFileCount: number;
  sourceBytes: number;
  configuredRootCount: number;
};

export function programMemory(
  projects: readonly Project[],
): ProgramMemoryStatistics {
  const sources = new Set(
    projects.flatMap((project) => [...project.program.raw.getSourceFiles()]),
  );

  return {
    liveProgramCount: projects.length,
    sourceFileCount: sources.size,
    sourceBytes: [...sources].reduce(
      (sum, source) => sum + Buffer.byteLength(source.text),
      0,
    ),
    configuredRootCount: projects.reduce(
      (sum, project) => sum + project.program.raw.getRootFileNames().length,
      0,
    ),
  };
}
