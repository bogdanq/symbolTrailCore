/** Контракт .d.ts переживает SQLite и смену кэша, а удаление снимает старую цель. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import type { FactsMap } from "../src/code-index/fact-graph/index.ts";
import { buildAndWrite } from "../src/code-index/run/pipeline/index.ts";
import {
  openIndex,
  readFactsMap,
  readParsedFiles,
  readRepo,
  writeRepo,
  type IndexDb,
} from "../src/sqlite/store.ts";

const LEGACY_DECLARATION_CACHE_VERSION = 34;
const PROVIDER_FILE = "shared/ReactFeatureFlags.js";
const CONTRACT_FILE = "src/ReactFeatureFlags.d.ts";
const RENAMED_CONTRACT_FILE = "src/RenamedFeatureFlags.d.ts";
const FLAG_NAME = "eprh_enableExhaustiveEffectDependenciesCompilerLint";
const IMPORT_NAME = "compilerLint";

function setup(test: TestContext, jobs: number, extension: string) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "declaration-contract-cache-"),
  );

  const root = path.join(directory, "source");
  const previousDirectory = process.cwd();

  const variables = [
    "FILEGRAPH_JOBS",
    "FILEGRAPH_TSC_JOBS",
    "FILEGRAPH_TSC_SCHEDULE",
  ];

  const previous = new Map(variables.map((name) => [name, process.env[name]]));
  const consumerFile = `src/consumer.${extension}`;

  const consumer = `import { ${FLAG_NAME} as ${IMPORT_NAME} } from 'shared/ReactFeatureFlags';
export const enabled = ${IMPORT_NAME} !== 'off';`;

  const files = {
    [PROVIDER_FILE]: `export const ${FLAG_NAME}:
  | 'off'
  | 'all' = 'off';`,
    [CONTRACT_FILE]: `declare module 'shared/ReactFeatureFlags' {
  export const ${FLAG_NAME}: 'off' | 'all';
}`,
    [consumerFile]: consumer,
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        allowJs: true,
        noLib: true,
        types: [],
        baseUrl: ".",
        paths: { "shared/*": ["shared/*"] },
      },
    }),
  };

  for (const [file, source] of Object.entries(files)) {
    const destination = path.join(root, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, source);
  }

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  test.after(() => {
    process.chdir(previousDirectory);

    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    fs.rmSync(directory, { recursive: true, force: true });
  });

  test.mock.method(
    console,
    "log",
    () => {},
  );

  test.mock.method(
    process.stderr,
    "write",
    () => true,
  );

  process.chdir(directory);
  process.env.FILEGRAPH_JOBS = String(jobs);
  process.env.FILEGRAPH_TSC_JOBS = String(jobs);
  process.env.FILEGRAPH_TSC_SCHEDULE = "files";

  const world = "declaration-contract-cache";

  return {
    root,
    consumerFile,
    consumer,
    database: (name = world) =>
      path.join(directory, `.SymbolTrail/db/${name}/index.sqlite`),
    build: (name = world) =>
      buildAndWrite(
        [{ name: "app", path: root }],
        name,
        { writeCatalog: false, blame: false },
      ),
  };
}

function factsFromDatabase(database: string): FactsMap {
  const db = openIndex(database);

  try {
    return readFactsMap(db, "app");
  }

  finally {
    db.close();
  }
}

function assertContract(
  facts: FactsMap,
  consumerFile: string,
  contractFile: string,
): void {
  const declaration = facts[contractFile]?.facts.find(
    (fact) => fact.role === "decl" && fact.name === FLAG_NAME,
  );

  const imported = facts[consumerFile]?.facts.find(
    (fact) => fact.role === "decl" && fact.name === IMPORT_NAME,
  );

  const reference = facts[consumerFile]?.facts.find(
    (fact) => fact.role === "ref" && fact.name === IMPORT_NAME,
  );

  assert.ok(declaration?.symbol);
  assert.ok(imported?.symbol);
  assert.ok(reference);

  assert.deepEqual(reference.origin, {
    file: contractFile,
    symbol: declaration.symbol,
  });

  assert.deepEqual(reference.originResolution, {
    source: "typescript",
    target: "contract",
  });

  assert.deepEqual(reference.binding, {
    file: consumerFile,
    symbol: imported.symbol,
  });

  assert.deepEqual(imported.origin, reference.origin);
  assert.equal(imported.originResolution?.target, "contract");
}

function seedLegacyCache(db: IndexDb): void {
  const snapshot = readRepo(db, "app");
  const parsed = readParsedFiles(db, "app");
  const declaration = parsed.get(CONTRACT_FILE);

  assert.ok(snapshot);
  assert.ok(declaration);
  declaration.facts = [];

  const factsMap: FactsMap = Object.fromEntries(
    Object.entries(snapshot.factsMap).map(([file, group]) => [
      file,
      {
        facts:
          file === CONTRACT_FILE
            ? []
            : group.facts.map((fact) =>
                fact.origin?.file === CONTRACT_FILE
                  ? {
                      ...fact,
                      origin: { file: PROVIDER_FILE },
                      originResolution: {
                        source: "import" as const,
                        target: "unresolved" as const,
                      },
                    }
                  : fact,
              ),
      },
    ]),
  );

  writeRepo(
    db,
    "app",
    { ...snapshot, factsMap, syntax: Object.fromEntries(parsed) },
    snapshot.meta,
  );

  db.prepare("UPDATE file_parse SET version = ? WHERE repo = ?").run(
    LEGACY_DECLARATION_CACHE_VERSION,
    "app",
  );
}

for (const jobs of [1, 2]) {
  for (const extension of ["js", "ts"]) {
    it(`refreshes cached declaration contracts and removes stale SQLite targets (${extension}, ${jobs} workers)`, async (test) => {
      const fixture = setup(
        test,
        jobs,
        extension,
      );

      await fixture.build();

      assertContract(
        factsFromDatabase(fixture.database()),
        fixture.consumerFile,
        CONTRACT_FILE,
      );

      const db = openIndex(fixture.database());

      try {
        seedLegacyCache(db);

        assert.equal(readFactsMap(db, "app")[CONTRACT_FILE], undefined);
      }

      finally {
        db.close();
      }

      await fixture.build();

      assertContract(
        factsFromDatabase(fixture.database()),
        fixture.consumerFile,
        CONTRACT_FILE,
      );

      const updated = openIndex(fixture.database());

      try {
        const versions = updated
          .prepare("SELECT version FROM file_parse WHERE repo = ?")
          .all("app") as { version: number }[];

        assert.equal(versions.length, 3);

        assert.ok(
          versions.every(
            (row) => row.version > LEGACY_DECLARATION_CACHE_VERSION,
          ),
        );
      }

      finally {
        updated.close();
      }

      fs.renameSync(
        path.join(fixture.root, CONTRACT_FILE),
        path.join(fixture.root, RENAMED_CONTRACT_FILE),
      );

      await fixture.build();
      const renamed = factsFromDatabase(fixture.database());

      assertContract(
        renamed,
        fixture.consumerFile,
        RENAMED_CONTRACT_FILE,
      );

      assert.equal(renamed[CONTRACT_FILE], undefined);
      fs.unlinkSync(path.join(fixture.root, RENAMED_CONTRACT_FILE));
      await fixture.build();
      const removed = factsFromDatabase(fixture.database());
      assert.equal(removed[RENAMED_CONTRACT_FILE], undefined);

      for (const group of Object.values(removed)) {
        for (const fact of group.facts) {
          assert.notEqual(fact.origin?.file, CONTRACT_FILE);
          assert.notEqual(fact.origin?.file, RENAMED_CONTRACT_FILE);
        }
      }

      await fixture.build("declaration-contract-clean");

      assert.deepEqual(
        removed,
        factsFromDatabase(fixture.database("declaration-contract-clean")),
      );

      assert.equal(
        fs.readFileSync(path.join(fixture.root, fixture.consumerFile), "utf8"),
        fixture.consumer,
      );
    });
  }
}
