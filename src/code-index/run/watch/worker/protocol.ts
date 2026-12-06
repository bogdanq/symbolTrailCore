import type { IndexRun } from "../../../../cli/args.ts";
import { isExposes } from "../../../file-graph/exposes.ts";
import { normalizeIndexExclusions } from "../../../file-graph/index-path.ts";
import type { RootInput } from "../../../file-graph/repo/repo-index.ts";

export type IndexerMessage = {
  run: IndexRun;
  rebuild: boolean;
  changedPaths: string[];
};

export function parseIndexerMessage(message: unknown): IndexerMessage {
  if (!isRecord(message)) {
    throw new Error("watch: indexer message is not an object");
  }

  const { run, rebuild } = message;

  if (typeof rebuild !== "boolean" || !isIndexRun(run)) {
    throw new Error("watch: indexer message is missing run or rebuild");
  }

  const changedPaths: unknown = message.changedPaths ?? [];

  if (
    !Array.isArray(changedPaths) ||
    !changedPaths.every((file: unknown) => typeof file === "string")
  ) {
    throw new Error("watch: changedPaths must contain paths");
  }

  return { run, rebuild, changedPaths };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isIndexRun(value: unknown): value is IndexRun {
  if (!isRecord(value)) return false;

  if (typeof value.world !== "string" || !Array.isArray(value.roots)) {
    return false;
  }

  return value.roots.every((root) => isRootInput(root));
}

function isRootInput(value: unknown): value is RootInput {
  if (!isRecord(value) || typeof value.path !== "string") return false;

  if (value.name !== undefined && typeof value.name !== "string") return false;

  if (value.alias !== undefined && typeof value.alias !== "string")
    return false;

  if (value.sourceRoot !== undefined && typeof value.sourceRoot !== "string")
    return false;

  if (value.exposes !== undefined && !isExposes(value.exposes)) return false;

  if (
    value.federationName !== undefined &&
    (typeof value.federationName !== "string" || !value.federationName.trim())
  )
    return false;

  if (value.exclude !== undefined) normalizeIndexExclusions(value.exclude);

  if (value.issue === undefined) return true;

  if (!isRecord(value.issue)) return false;

  return (
    typeof value.issue.re === "string" && typeof value.issue.url === "string"
  );
}
