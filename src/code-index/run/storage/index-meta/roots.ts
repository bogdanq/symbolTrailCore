import * as path from "node:path";
import type { IssueTemplate } from "../../../git/git-types.ts";
import { isExposes } from "../../../file-graph/exposes.ts";
import { normalizeIndexExclusions } from "../../../file-graph/index-path.ts";
import { inFieldOrder, type DurableRoot } from "./model.ts";

export function parseIssue(raw: unknown): IssueTemplate | undefined {
  if (!raw || typeof raw !== "object") return undefined;

  const rec = raw as { re?: unknown; url?: unknown };

  if (typeof rec.re !== "string" || !rec.re) return undefined;

  if (typeof rec.url !== "string") return undefined;

  return inFieldOrder(raw, { re: rec.re, url: rec.url });
}

function parseExposes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("index-roots: exposes must be an object of module paths");
  }

  if (!isExposes(raw)) {
    throw new Error("index-roots: exposes must contain non-empty module paths");
  }

  return Object.fromEntries(Object.entries(raw));
}

export function memberFrom(raw: unknown): DurableRoot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const rec = raw as {
    name?: unknown;
    path?: unknown;
    exclude?: unknown;
    alias?: unknown;
    sourceRoot?: unknown;
    exposes?: unknown;
    federationName?: unknown;
    issue?: unknown;
  };

  if (typeof rec.path !== "string" || rec.path.trim().length === 0) return null;

  const next: DurableRoot = { path: rec.path };

  if (rec.exclude !== undefined)
    next.exclude = normalizeIndexExclusions(rec.exclude);

  if (typeof rec.name === "string" && rec.name.trim())
    next.name = rec.name.trim();

  if (typeof rec.alias === "string" && rec.alias.trim())
    next.alias = rec.alias.trim();

  if (typeof rec.sourceRoot === "string" && rec.sourceRoot.trim())
    next.sourceRoot = rec.sourceRoot.trim();

  if (rec.exposes !== undefined) next.exposes = parseExposes(rec.exposes);

  if (rec.federationName !== undefined) {
    if (typeof rec.federationName !== "string" || !rec.federationName.trim()) {
      throw new Error("index-roots: federationName must be a non-empty name");
    }

    next.federationName = rec.federationName.trim();
  }

  const issue = parseIssue(rec.issue);

  if (issue) next.issue = issue;

  return inFieldOrder(raw, next);
}

export function mergeRootOptions(
  prev: DurableRoot[],
  roots: DurableRoot[],
): DurableRoot[] {
  const byPath = new Map<string, DurableRoot>();

  for (const root of prev) {
    const key = path.resolve(root.path);

    if (!byPath.has(key)) byPath.set(key, root);
  }

  return roots.map((root) => {
    const match = byPath.get(path.resolve(root.path));
    const issue = root.issue ?? match?.issue;
    const alias = root.alias ?? match?.alias;
    const sourceRoot = root.sourceRoot ?? match?.sourceRoot;
    const exposes = root.exposes ?? match?.exposes;
    const federationName = root.federationName ?? match?.federationName;
    const next: DurableRoot = { ...root };

    if (root.exclude !== undefined)
      next.exclude = normalizeIndexExclusions(root.exclude);

    if (alias) next.alias = alias;

    if (sourceRoot) next.sourceRoot = sourceRoot;

    if (exposes !== undefined) next.exposes = exposes;

    if (federationName) next.federationName = federationName;

    if (issue) next.issue = inFieldOrder(match?.issue, issue);

    return inFieldOrder(match, next);
  });
}
