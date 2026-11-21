export type SemanticObservation = {
  failSemantic: boolean;
  forks: number;
  semanticForks: number;
  active: number;
  maximumActive: number;
  sharedInitializations: number;
  fileJobs: number;
  shutdownAcks: number;
  inlineSessions: number;
  inlinePrograms: number[];
};

export function createObservation(): SemanticObservation {
  return {
    failSemantic: false,
    forks: 0,
    semanticForks: 0,
    active: 0,
    maximumActive: 0,
    sharedInitializations: 0,
    fileJobs: 0,
    shutdownAcks: 0,
    inlineSessions: 0,
    inlinePrograms: [],
  };
}
