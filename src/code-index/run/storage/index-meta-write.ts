/** Каталог `.SymbolTrail/index-roots.json`: запись и поиск индексов. */
import * as path from "node:path";
import type { IssueTemplate } from "../../git/git-types.ts";
import {
  assertWorld,
  inFieldOrder,
  type IndexCatalog,
  type IndexWorld,
} from "./index-meta/model.ts";
import { parseCatalog } from "./index-meta/parse.ts";
import { mergeRootOptions } from "./index-meta/roots.ts";

export { INDEX_ROOTS_FILE } from "./index-meta/model.ts";

export type {
  DurableRoot,
  IndexCatalog,
  IndexWorld,
} from "./index-meta/model.ts";

export { parseCatalog } from "./index-meta/parse.ts";

/** Заменяет индекс с тем же `root` или дописывает его. Остальные `db` не трогает. `active` меняется, только если его нет или индекс исчез. */
export function writeWorld(prev: unknown, world: IndexWorld): IndexCatalog {
  if (world.roots.length === 0) throw new Error("index-roots: empty roots");

  assertWorld(world.root, world.roots);

  const catalog = parseCatalog(prev) ?? { active: "", db: [] };

  const index = catalog.db.findIndex((item) => item.root === world.root);

  const previous = catalog.db[index];
  const merged = mergeRootOptions(previous?.roots ?? [], world.roots);
  const db = catalog.db.slice();

  const stored = inFieldOrder(previous, { root: world.root, roots: merged });

  if (index >= 0) db[index] = stored;

  else db.push(stored);

  const alive = db.some((item) => item.root === catalog.active);

  const active = catalog.active && alive ? catalog.active : world.root;

  return inFieldOrder(catalog, { active, db });
}

/** Индекс с этим `db[].root`. Имя члена сюда не подходит. */
export function resolveWorld(catalog: IndexCatalog, name: string): IndexWorld {
  const world = catalog.db.find((item) => item.root === name);

  if (!world) throw new Error(`index-roots: world ${name} is missing`);

  return world;
}

/** Индекс, у которого `root` или `roots[].name` равен этому имени. Нет в каталоге — ошибка. */
export function worldByRepoName(
  catalog: IndexCatalog,
  name: string,
): IndexWorld {
  const byRoot = catalog.db.find((item) => item.root === name);

  if (byRoot) return byRoot;

  const byMember = catalog.db.find((item) =>
    item.roots.some((root) => root.name === name),
  );

  if (!byMember) throw new Error(`index-roots: repo ${name} is missing`);

  return byMember;
}

/** `issue` члена с этим path. В старом файле верхний шаблон уже на центре. */
export function issueTemplateFor(
  durable: unknown,
  rootPath: string,
): IssueTemplate | undefined {
  const catalog = parseCatalog(durable);

  if (!catalog) return undefined;

  const abs = path.resolve(rootPath);

  for (const world of catalog.db) {
    for (const item of world.roots) {
      if (path.resolve(item.path) !== abs) continue;

      if (item.issue) return item.issue;
    }
  }

  return undefined;
}
