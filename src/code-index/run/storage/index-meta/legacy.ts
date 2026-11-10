import * as path from "node:path";
import {
  assertWorldName,
  sanitizeWorldName,
} from "../../../../sqlite/store.ts";
import type { IssueTemplate } from "../../../git/git-types.ts";
import type { DurableRoot, IndexCatalog } from "./model.ts";
import { memberFrom, parseIssue } from "./roots.ts";

function legacyList(raw: unknown): DurableRoot[] | null {
  let list: unknown[] | null = null;

  if (Array.isArray(raw)) list = raw;

  else if (
    raw &&
    typeof raw === "object" &&
    Array.isArray((raw as { roots?: unknown }).roots)
  ) {
    list = (raw as { roots: unknown[] }).roots;
  }

  if (!list) return null;

  const roots: DurableRoot[] = [];

  for (const item of list) {
    const member = memberFrom(item);

    if (member) roots.push(member);
  }

  return roots.length >= 1 ? roots : null;
}

function topPath(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const root = (raw as { root?: unknown }).root;

  return typeof root === "string" && root.trim() ? root.trim() : null;
}

function legacyFromPath(
  rootPath: string,
  issue: IssueTemplate | undefined,
): IndexCatalog {
  const name = sanitizeWorldName(path.basename(path.resolve(rootPath)));

  assertWorldName(name);

  const member: DurableRoot = { name, path: rootPath };

  if (issue) member.issue = issue;

  return { active: name, db: [{ root: name, roots: [member] }] };
}

function legacyFromMembers(
  roots: DurableRoot[],
  topRoot: string | null,
  topIssue: IssueTemplate | undefined,
): IndexCatalog {
  let centerAt = 0;

  if (topRoot) {
    const abs = path.resolve(topRoot);

    const found = roots.findIndex((item) => path.resolve(item.path) === abs);

    if (found >= 0) centerAt = found;
  }

  const center = roots[centerAt];

  if (!center) throw new Error("index-roots: empty roots");

  const name = sanitizeWorldName(
    center.name ?? path.basename(path.resolve(center.path)),
  );

  assertWorldName(name);

  const next = roots.map((item, index) => {
    if (index !== centerAt) return { ...item };

    const member: DurableRoot = { ...item, name };

    if (!member.issue && topIssue) member.issue = topIssue;

    return member;
  });

  return { active: name, db: [{ root: name, roots: next }] };
}

export function parseLegacyCatalog(raw: object): IndexCatalog | null {
  const list = legacyList(raw);

  if (Array.isArray(raw)) {
    if (!list) return null;

    return legacyFromMembers(
      list,
      null,
      undefined,
    );
  }

  const issue = parseIssue((raw as { issue?: unknown }).issue);
  const top = topPath(raw);

  if (list)
    return legacyFromMembers(
      list,
      top,
      issue,
    );

  if (top) return legacyFromPath(top, issue);

  return null;
}
