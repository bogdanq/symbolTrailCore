export { buildFactsMap, buildFactsMaps } from "./builder/build.ts";
export type { BuildFactsOptions, PreparsedFile } from "./builder/build.ts";
export { exportDeclaration } from "./resolution/export-declaration.ts";

export {
  exportName,
  headerLine,
  libCards,
  optionalLibs,
  packageName,
  takeLib,
} from "./libraries/cards.ts";

export {
  declAtPosition,
  hasNameOverrides,
  hasOriginHoles,
  identOffset,
  indexRootOf,
  lineStarts,
  needsOrigin,
  normPath,
  stampHit,
} from "./resolution/origin.ts";

export type { OriginHit } from "./resolution/origin.ts";

export { localOriginsFromBindings, stampOrigin } from "./local/stamp.ts";

export type { ImportOrigin } from "./local/stamp.ts";
export { stampOriginScip } from "./scip/stamp.ts";
export { fileIdOfAbs, openTscSession } from "./semantic/session.ts";
export type { TscSession } from "./semantic/session.ts";

export {
  stampLikelyAny,
  stampOriginTsc,
  stampOverridesTsc,
} from "./typescript/stamp.ts";

export type {
  Fact,
  FactRole,
  CallBinding,
  FactsMap,
  LibCard,
  OriginSource,
  OriginTarget,
  TargetCandidate,
} from "./model/types.ts";

export {
  libCardKey,
  libTargetKey,
  matchLibCard,
} from "./libraries/references.ts";

export { bindLibCards } from "./libraries/cards.ts";
