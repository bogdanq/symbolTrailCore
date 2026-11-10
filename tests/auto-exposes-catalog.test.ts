import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  parseCatalog,
  type DurableRoot,
} from "../src/code-index/run/storage/index.ts";
import { openIndexRead, readFactsMap } from "../src/sqlite/store.ts";

const project = path.resolve(".");
const loader = path.join(project, "node_modules/tsx/dist/loader.mjs");

function fixture(
  rootCount = 2,
  extension: "js" | "ts" = "js",
  remoteName = "core",
) {
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "auto-exposes-catalog-"),
  );

  const host = path.join(temporary, "host");
  const catalog = path.join(host, ".SymbolTrail/index-roots.json");
  const dbPath = path.join(host, `.SymbolTrail/db/${remoteName}/index.sqlite`);

  const roots: DurableRoot[] = Array.from(
    { length: rootCount },
    (_, index) => ({
      name: index === 0 ? remoteName : "app",
      path: path.join(temporary, index === 0 ? "core" : "app"),
    }),
  );

  const remote = roots[0]!;
  const consumer = roots[rootCount - 1]!;
  const exposes = { "./component": "./src/index" };

  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name, value]) => !name.startsWith("FILEGRAPH_") && value !== undefined,
    ),
  ) as Record<string, string>;

  env.FILEGRAPH_JOBS = "1";

  fs.cpSync(
    path.join(project, "src"),
    path.join(host, "src"),
    {
      recursive: true,
      filter: (source) => !/\.(test|spec)\.[cm]?[jt]sx?$/.test(source),
    },
  );

  fs.symlinkSync(
    path.join(project, "node_modules"),
    path.join(host, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.writeFileSync(path.join(host, "package.json"), '{"type":"module"}');

  function write(root: DurableRoot, file: string, text: string) {
    const target = path.join(root.path, file);

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }

  function configure(selected = roots) {
    fs.mkdirSync(path.dirname(catalog), { recursive: true });

    fs.writeFileSync(
      catalog,
      JSON.stringify({
        active: remoteName,
        db: [{ root: remoteName, roots: selected }],
      }),
    );
  }

  function federation(target = "./src/index") {
    write(
      remote,
      `rspack.dev.${extension}`,
      `new ModuleFederationPlugin({ name: "core", exposes: { component: "${target}" } });`,
    );
  }

  function source(value = 1) {
    write(
      consumer,
      `main.${extension}`,
      `import { foo } from "core/component"; export const value = foo(${value});`,
    );
  }

  function run(succeeds = true, selectedPaths: string[] = []) {
    const result = spawnSync(
      process.execPath,
      ["--import", loader, "src/index.ts", ...selectedPaths],
      {
        cwd: host,
        env,
        encoding: "utf8",
        timeout: 30_000,
      },
    );

    assert.ifError(result.error);

    if (succeeds) {
      assert.equal(
        result.status,
        0,
        result.stdout + result.stderr,
      );
    }

    else assert.notEqual(result.status, 0);
  }

  function members() {
    const parsed = parseCatalog(JSON.parse(fs.readFileSync(catalog, "utf8")));

    assert.ok(parsed);

    return parsed.db[0]!.roots;
  }

  function callOrigins() {
    const db = openIndexRead(dbPath);

    try {
      return readFactsMap(db, consumer.name!)
        [`main.${extension}`]!.facts.filter((fact) => fact.role === "call")
        .map((fact) => fact.origin);
    }

    finally {
      db.close();
    }
  }

  for (const root of roots) fs.mkdirSync(root.path, { recursive: true });

  write(
    remote,
    `src/index.${extension}`,
    "export function foo(value = 0) { return value + 1; }",
  );

  write(
    remote,
    `src/other.${extension}`,
    "export function foo(value = 0) { return value + 2; }",
  );

  configure();
  federation();
  source();

  return {
    host,
    catalog,
    roots,
    remote,
    consumer,
    env,
    exposes,
    configure,
    write,
    federation,
    source,
    run,
    members,
    callOrigins,
    callOrigin: () => callOrigins()[0],
    dispose: () => fs.rmSync(temporary, { recursive: true, force: true }),
  };
}

it("preserves federation, snapshot and package prefixes after saving automatic exposes", () => {
  const f = fixture(
    2,
    "js",
    "remote",
  );

  function sources(value: number) {
    f.write(
      f.consumer,
      "main.js",
      `import { foo } from "core/component"; import { foo as b } from "remote/component"; import { foo as c } from "@pkg/remote/component"; foo(${value}); b(${value}); c(${value});`,
    );
  }

  try {
    f.write(
      f.remote,
      "package.json",
      '{"name":"@pkg/remote"}',
    );

    sources(1);
    f.run();
    assert.deepEqual(f.members()[0]!.exposes, f.exposes);
    assert.equal(f.members()[0]!.federationName, "core");
    assert.equal(f.members()[0]!.alias, undefined);

    const origins = f.callOrigins();

    assert.equal(origins.length, 3);

    for (const origin of origins) {
      assert.equal(origin?.file, "src/index.js");
      assert.equal(origin?.repo, "remote");
    }

    f.federation("./src/other");
    sources(2);
    f.run();
    assert.equal(f.members()[0]!.federationName, "core");

    for (const origin of f.callOrigins()) {
      assert.equal(origin?.file, "src/index.js");
      assert.equal(origin?.repo, "remote");
    }
  }

  finally {
    f.dispose();
  }
});

for (const rootCount of [1, 2]) {
  for (const extension of ["js", "ts"] as const) {
    it(`saves automatic exposes and reuses catalog paths (${rootCount} roots, ${extension})`, () => {
      const f = fixture(rootCount, extension);

      try {
        f.run();

        assert.equal(f.callOrigin()?.file, `src/index.${extension}`);
        assert.deepEqual(f.members()[0]!.exposes, f.exposes);

        if (rootCount > 1) {
          assert.equal(f.members()[1]!.exposes, undefined);
        }

        f.federation("./src/other");
        f.source(2);
        f.run();
        assert.deepEqual(f.members()[0]!.exposes, f.exposes);
        assert.equal(f.callOrigin()?.file, `src/index.${extension}`);
      }

      finally {
        f.dispose();
      }
    });
  }
}

for (const exposes of [{ component: "./src/other" }, {}]) {
  it(`preserves a manual exposes override (${Object.keys(exposes).length} entries)`, () => {
    const f = fixture();

    try {
      f.configure([{ ...f.remote, exposes }, f.roots[1]!]);
      f.run();
      assert.deepEqual(f.members()[0]!.exposes, exposes);

      assert.equal(
        f.callOrigin()?.file,
        Object.keys(exposes).length ? "src/other.js" : undefined,
      );
    }

    finally {
      f.dispose();
    }
  });
}

it("reuses saved exposes when roots are selected by CLI paths", () => {
  const f = fixture();

  try {
    f.run();
    f.federation("./src/other");
    f.source(2);

    f.run(
      true,
      f.roots.map((root) => root.path),
    );

    assert.deepEqual(f.members()[0]!.exposes, f.exposes);
    assert.equal(f.callOrigin()?.file, "src/index.js");
  }

  finally {
    f.dispose();
  }
});

it("omits exposes when no federation config was discovered", () => {
  const f = fixture();

  try {
    fs.rmSync(path.join(f.remote.path, "rspack.dev.js"));
    f.run();
    assert.ok(f.members().every((root) => root.exposes === undefined));
    assert.equal(f.callOrigin(), undefined);
  }

  finally {
    f.dispose();
  }
});

it("does not publish automatic exposes when a later root fails to build", () => {
  const f = fixture();

  try {
    fs.mkdirSync(path.join(f.roots[1]!.path, "rspack.dev.js"));
    const before = fs.readFileSync(f.catalog, "utf8");
    f.run(false);
    assert.equal(fs.readFileSync(f.catalog, "utf8"), before);
  }

  finally {
    f.dispose();
  }
});

it(
  "watch saves automatic exposes, reuses them and ignores its own catalog write",
  { timeout: 40_000 },
  async () => {
    const f = fixture();
    let output = "";

    const watcher = spawn(
      process.execPath,
      ["--import", loader, "src/cli/watch.ts"],
      {
        cwd: f.host,
        env: f.env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    const closed = once(watcher, "close");

    watcher.stdout.on("data", (data: Buffer) => {
      output += data.toString();
    });

    watcher.stderr.on("data", (data: Buffer) => {
      output += data.toString();
    });

    const count = (marker: string) => output.split(marker).length - 1;

    async function until(check: () => boolean) {
      const deadline = Date.now() + 15_000;

      while (!check()) {
        assert.equal(
          watcher.exitCode,
          null,
          output.slice(-8000),
        );

        assert.ok(Date.now() < deadline, output.slice(-8000));
        await delay(30);
      }
    }

    try {
      await until(() => count("[watch] ready") >= 1);
      assert.deepEqual(f.members()[0]!.exposes, f.exposes);
      assert.equal(f.callOrigin()?.file, "src/index.js");
      await delay(700);

      assert.equal(
        count("[watch] build"),
        1,
        output,
      );

      f.federation("./src/other");
      f.source(2);
      await until(() => count("[watch] ready") >= 2);
      assert.deepEqual(f.members()[0]!.exposes, f.exposes);
      assert.equal(f.callOrigin()?.file, "src/index.js");
      await delay(700);

      assert.equal(
        count("[watch] build"),
        2,
        output,
      );
    }

    finally {
      watcher.kill("SIGTERM");
      await closed;
      f.dispose();
    }
  },
);
