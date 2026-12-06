import { assertWorldName } from "../../../../sqlite/store.ts";
import type { IssueTemplate } from "../../../git/git-types.ts";

export type DurableRoot = {
  name?: string;
  path: string;
  exclude?: readonly string[];
  alias?: string;
  sourceRoot?: string;
  exposes?: Record<string, string>;
  federationName?: string;
  issue?: IssueTemplate;
};

export type IndexWorld = { root: string; roots: DurableRoot[] };

export type IndexCatalog = { active: string; db: IndexWorld[] };

export const INDEX_ROOTS_FILE = ".SymbolTrail/index-roots.json";

export function inFieldOrder<T extends object>(previous: unknown, next: T): T {
  if (!previous || typeof previous !== "object" || Array.isArray(previous)) {
    return next;
  }

  const fields = new Map<string, unknown>();

  for (const key of Object.keys(previous)) {
    if (Object.prototype.hasOwnProperty.call(next, key)) {
      fields.set(key, Reflect.get(next, key));
    }
  }

  for (const [key, value] of Object.entries(next)) {
    fields.set(key, value);
  }

  return Object.fromEntries(fields) as T;
}

export function assertWorld(root: string, roots: DurableRoot[]): void {
  assertWorldName(root);

  if (!roots.some((item) => item.name === root)) {
    throw new Error(`index-roots: root ${root} is not a roots name`);
  }
}
