import type { TestContext } from "node:test";
import { buildFactsMaps } from "../../../fact-graph/builder/build.ts";
import { libCards } from "../../../fact-graph/libraries/cards.ts";
import { buildRepoIndex } from "../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { fixtureRepos, outsidePackage } from "./resolve-fixture.ts";

export function selectedFixture(test: TestContext, extension: string) {
  const apps = ["first", "second"];

  const directories = fixtureRepos(test, {
    lib: {
      "package.json": '{"name":"@x/lib"}',
      [`index.${extension}`]:
        "export function make() { return { exact() {} }; }",
    },
    ...Object.fromEntries(
      apps.map((name) => [
        name,
        {
          ...outsidePackage(),
          [`entry.${extension}`]:
            'import { make } from "@x/lib";\nmake().exact();',
          [`stable.${extension}`]:
            'import { external } from "outside";\nexternal(1);',
        },
      ]),
    ),
  });

  const roots = Object.entries(directories).map(([name, root]) => ({
    name,
    path: root,
  }));

  const initial = buildRepoIndex(roots, createJavascriptPack);
  const seedFacts = buildFactsMaps(initial.snapshots);
  const seedBefore = structuredClone(seedFacts);

  const seedCards = Object.fromEntries(
    Object.entries(seedFacts).map(([name, facts]) => [name, libCards(facts)]),
  );

  return { apps, directories, roots, seedFacts, seedBefore, seedCards };
}
