import {
  assertWorld,
  inFieldOrder,
  type DurableRoot,
  type IndexCatalog,
  type IndexWorld,
} from "./model.ts";
import { parseLegacyCatalog } from "./legacy.ts";
import { memberFrom } from "./roots.ts";

function requireMembers(raw: unknown): DurableRoot[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("index-roots: empty roots");
  }

  const roots: DurableRoot[] = [];

  for (const item of raw) {
    const member = memberFrom(item);

    if (!member) throw new Error("index-roots: member has no path");

    roots.push(member);
  }

  return roots;
}

function parseWorld(raw: unknown): IndexWorld {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("index-roots: world is not a record");
  }

  const rec = raw as { root?: unknown; roots?: unknown };

  if (typeof rec.root !== "string" || !rec.root.trim()) {
    throw new Error("index-roots: world has no name");
  }

  const root = rec.root.trim();
  const roots = requireMembers(rec.roots);

  assertWorld(root, roots);

  return inFieldOrder(raw, { root, roots });
}

function parseDb(raw: object): IndexCatalog {
  const dbRaw = (raw as { db?: unknown }).db;

  if (!Array.isArray(dbRaw)) throw new Error("index-roots: db is not a list");

  if (dbRaw.length === 0) throw new Error("index-roots: db is empty");

  const seen = new Set<string>();
  const db: IndexWorld[] = [];

  for (const item of dbRaw) {
    const world = parseWorld(item);

    if (seen.has(world.root)) {
      throw new Error(`index-roots: duplicate world ${world.root}`);
    }

    seen.add(world.root);
    db.push(world);
  }

  const activeRaw = (raw as { active?: unknown }).active;
  const active = typeof activeRaw === "string" ? activeRaw.trim() : "";

  return inFieldOrder(raw, { active, db });
}

/** `db` — каталог. Без `db` — один индекс: центр по верхнему `root` (путь), иначе первый член. */
export function parseCatalog(raw: unknown): IndexCatalog | null {
  if (!raw || typeof raw !== "object") return null;

  if (!Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, "db")) {
    return parseDb(raw);
  }

  return parseLegacyCatalog(raw);
}
