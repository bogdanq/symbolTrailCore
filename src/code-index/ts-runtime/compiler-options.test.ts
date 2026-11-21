import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import ts from "typescript";
import { API } from "./sync.ts";

it("preserves indexer project defaults and explicit overrides across snapshots", (test) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ts-effective-options-"));
  const file = path.join(root, "entry.ts");
  const configFile = path.join(root, "tsconfig.json");
  const api = new API({ cwd: root, configFile });
  fs.writeFileSync(file, "export const value = 1;");

  test.after(() => {
    api.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const cases = [
    [
      {},
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.ES2022,
      ts.ModuleResolutionKind.Bundler,
    ],
    [
      { target: "ESNext" },
      ts.ScriptTarget.ESNext,
      ts.ModuleKind.ESNext,
      ts.ModuleResolutionKind.Bundler,
    ],
    [
      { target: "ES2020" },
      ts.ScriptTarget.ES2020,
      ts.ModuleKind.ES2020,
      ts.ModuleResolutionKind.Bundler,
    ],
    [
      { target: "ES2015" },
      ts.ScriptTarget.ES2015,
      ts.ModuleKind.ES2015,
      ts.ModuleResolutionKind.Bundler,
    ],
    [
      { target: "ES5" },
      ts.ScriptTarget.ES5,
      ts.ModuleKind.CommonJS,
      ts.ModuleResolutionKind.Bundler,
    ],
    [
      { module: "Node16" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.Node16,
      ts.ModuleResolutionKind.Node16,
    ],
    [
      { module: "Node18" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.Node18,
      ts.ModuleResolutionKind.Node16,
    ],
    [
      { module: "Node20" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.Node20,
      ts.ModuleResolutionKind.Node16,
    ],
    [
      { module: "NodeNext" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.NodeNext,
      ts.ModuleResolutionKind.NodeNext,
    ],
    [
      { moduleResolution: "classic" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.ES2022,
      ts.ModuleResolutionKind.Classic,
    ],
    [
      { moduleResolution: "node" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.ES2022,
      ts.ModuleResolutionKind.Node10,
    ],
    [
      { moduleResolution: "node", resolveJsonModule: false },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.ES2022,
      ts.ModuleResolutionKind.Node10,
    ],
    [
      { moduleResolution: "node16" },
      ts.ScriptTarget.ES2024,
      ts.ModuleKind.ES2022,
      ts.ModuleResolutionKind.Node16,
    ],
  ] as const;

  for (const [options, target, module, moduleResolution] of cases) {
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        compilerOptions: { noLib: true, ...options },
        files: [file],
      }),
    );

    const snapshot = api.updateSnapshot({ openFiles: [file] });

    const project = snapshot.getDefaultProjectForFile(file)!;
    const settings = project.program.getCompilerOptions();

    assert.equal(settings.strict, true);
    assert.equal(settings.allowJs, true);
    assert.equal(settings.esModuleInterop, true);

    assert.equal(
      settings.resolveJsonModule,
      "resolveJsonModule" in options
        ? options.resolveJsonModule
        : moduleResolution !== ts.ModuleResolutionKind.Classic,
    );

    if (moduleResolution === ts.ModuleResolutionKind.Classic) {
      assert.equal(
        project.program.raw
          .getOptionsDiagnostics()
          .some((diagnostic) => diagnostic.code === 5070),
        false,
      );
    }

    assert.equal(settings.target, target);
    assert.equal(settings.module, module);
    assert.equal(settings.moduleResolution, moduleResolution);
    snapshot.dispose();
  }

  const explicit = {
    allowJs: false,
    strict: false,
    noImplicitThis: false,
    strictNullChecks: false,
    esModuleInterop: false,
    allowSyntheticDefaultImports: false,
    resolveJsonModule: false,
    target: "ES2015",
    module: "CommonJS",
    moduleResolution: "Node16",
  };

  fs.writeFileSync(
    configFile,
    JSON.stringify({
      compilerOptions: { noLib: true, ...explicit },
      files: [file],
    }),
  );

  const snapshot = api.updateSnapshot({ openFiles: [file] });

  const settings = snapshot
    .getDefaultProjectForFile(file)!
    .program.getCompilerOptions();

  for (const name of [
    "allowJs",
    "strict",
    "noImplicitThis",
    "strictNullChecks",
    "esModuleInterop",
    "allowSyntheticDefaultImports",
    "resolveJsonModule",
  ] as const) {
    assert.equal(
      settings[name],
      false,
      name,
    );
  }

  assert.equal(settings.target, ts.ScriptTarget.ES2015);
  assert.equal(settings.module, ts.ModuleKind.CommonJS);
  assert.equal(settings.moduleResolution, ts.ModuleResolutionKind.Node16);
});
