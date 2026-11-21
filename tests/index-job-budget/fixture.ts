import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { BudgetInput, Scenario } from "./types.ts";

export function fixture(test: TestContext, scenario: Scenario): BudgetInput {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "index-job-budget-"));
  const previousDirectory = process.cwd();

  const names = [
    "FILEGRAPH_JOBS",
    "FILEGRAPH_TSC_JOBS",
    "FILEGRAPH_TSC_EXECUTOR",
    "FILEGRAPH_TSC_SCHEDULE",
    "FILEGRAPH_TSC_FILES_PER_SESSION",
    "FILEGRAPH_PROFILE",
    "FILEGRAPH_PERSISTENT_TS",
  ];

  const previous = new Map(names.map((name) => [name, process.env[name]]));

  test.after(() => {
    process.chdir(previousDirectory);

    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  return createInput(
    directory,
    previousDirectory,
    scenario,
  );
}

function createInput(
  directory: string,
  previousDirectory: string,
  scenario: Scenario,
): BudgetInput {
  const roots = Array.from({ length: scenario.roots }, (_, index) => ({
    name: `repo${index}`,
    path: path.join(directory, `repo${index}`),
  }));

  const filesPerRoot = scenario.files;

  const expectedFiles =
    (scenario.roots - Number(scenario.emptyFirst)) * filesPerRoot;

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  writeRoots(roots, scenario);

  return { directory, roots, expectedFiles, filesPerRoot, scenario };
}

export function activateBudget(input: BudgetInput): void {
  const { scenario } = input;
  process.chdir(input.directory);
  process.env.FILEGRAPH_JOBS = String(scenario.jobs);
  process.env.FILEGRAPH_TSC_JOBS = "100";
  process.env.FILEGRAPH_TSC_EXECUTOR = "processes";
  process.env.FILEGRAPH_PROFILE = "1";
  delete process.env.FILEGRAPH_PERSISTENT_TS;

  if (scenario.schedule === undefined)
    delete process.env.FILEGRAPH_TSC_SCHEDULE;

  else process.env.FILEGRAPH_TSC_SCHEDULE = scenario.schedule;

  if (scenario.filesPerSession === undefined) {
    delete process.env.FILEGRAPH_TSC_FILES_PER_SESSION;
  }

  else {
    process.env.FILEGRAPH_TSC_FILES_PER_SESSION = String(
      scenario.filesPerSession,
    );
  }
}

function writeRoots(roots: BudgetInput["roots"], scenario: Scenario): void {
  const filesPerRoot = scenario.files;

  for (const [index, root] of roots.entries()) {
    fs.mkdirSync(root.path);

    fs.writeFileSync(
      path.join(root.path, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["*.ts"],
      }),
    );

    if (index === 0 && scenario.emptyFirst) continue;

    for (let file = 0; file < filesPerRoot; file++) {
      fs.writeFileSync(
        path.join(root.path, file === 0 ? "index.ts" : `file-${file}.ts`),
        `
export class Service${file} { execute() { return ${index}; } }
export function invoke${file}(service: Service${file}) { return service.execute(); }
export const result${file} = invoke${file}(new Service${file}());
`,
      );
    }
  }
}
