/** Известные цели union не теряются и не превращаются в произвольный origin. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture, withRepoFixtures } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { buildRepoIndex } from "../../../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap, buildFactsMaps } from "../../../builder/build.ts";
import { libCards } from "../../../libraries/cards.ts";
import { libCardKey } from "../../../libraries/references.ts";
import type { Fact, FactsMap, TargetCandidate } from "../../../model/types.ts";

const TYPES = `export interface Base { stable: number }
export interface Left extends Base { kind: "left"; shared: number; run(): number }
export interface Right extends Base { kind: "right"; shared: number; run(): number }
export interface First { handler: () => void }
export interface Second { handler: () => void }`;

function withFacts(
  files: Record<string, string>,
  verify: (facts: FactsMap) => void,
): void {
  withFixture(
    {
      ...files,
      "tsconfig.json": JSON.stringify({
        compilerOptions: { strict: true, allowJs: true, checkJs: true },
        include: ["**/*"],
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      verify(buildFactsMap(fileMap));
    },
  );
}

function usageAt(
  facts: FactsMap,
  file: string,
  code: string,
  expression: string,
): Fact {
  const position = code.indexOf(expression) + expression.lastIndexOf(".") + 1;

  const fact = facts[file]?.facts.find(
    (candidate) =>
      candidate.role !== "decl" && candidate.name_start === position,
  );

  assert.ok(fact, expression);

  return fact;
}

function candidates(fact: Fact, count = 2, complete = true): TargetCandidate[] {
  assert.equal(fact.origin, undefined);
  assert.equal(fact.lib, undefined);
  assert.equal(fact.originResolution, undefined);
  assert.equal(fact.targetCandidates?.complete, complete);
  assert.equal(fact.targetCandidates?.targets.length, count);

  return fact.targetCandidates!.targets;
}

function annotation(extension: string, type: string, name = "value") {
  return {
    parameter: extension === "ts" ? `${name}: ${type}` : name,
    documentation:
      extension === "js" ? `/** @param {${type}} ${name} */\n` : "",
  };
}

for (const extension of ["js", "ts"]) {
  it(`records intersection candidates without selecting one declaration (${extension})`, () => {
    const type = 'import("./types").First & import("./types").Second';

    const typed = annotation(extension, type);

    const code = `${typed.documentation}export function read(${typed.parameter}) {
  return value.handler;
}`;

    withFacts({ "types.ts": TYPES, [`entry.${extension}`]: code }, (facts) => {
      const fact = usageAt(
        facts,
        `entry.${extension}`,
        code,
        "value.handler",
      );

      candidates(fact);
      assert.equal(fact.targetCandidates?.reason, "intersection");
    });
  });

  it(`retains indexed candidates and checker narrowing (${extension})`, () => {
    const type = 'import("./types").Left | import("./types").Right';

    const typed = annotation(extension, type);

    const code = `${typed.documentation}export function inspect(${typed.parameter}) {
  value.shared;
  value.run();
  value.stable;
  if (value.kind === "left") return value.shared;
}`;

    withFacts({ "types.ts": TYPES, [`entry.${extension}`]: code }, (facts) => {
      for (const expression of ["value.shared", "value.run"]) {
        const fact = usageAt(
          facts,
          `entry.${extension}`,
          code,
          expression,
        );

        const targets = candidates(fact);

        assert.equal(fact.targetCandidates?.reason, "union");

        for (const target of targets) {
          assert.equal(target.kind, "indexed");

          if (target.kind === "indexed") {
            assert.equal(target.file, "types.ts");
            assert.equal(target.target, "contract");
          }
        }

        assert.equal(
          new Set(
            targets.map((target) => target.kind === "indexed" && target.symbol),
          ).size,
          2,
        );
      }

      const stable = usageAt(
        facts,
        `entry.${extension}`,
        code,
        "value.stable",
      );

      assert.equal(stable.origin?.file, "types.ts");
      assert.equal(stable.targetCandidates, undefined);

      const narrowed = facts[`entry.${extension}`]!.facts.find(
        (fact) =>
          fact.name_start ===
          code.lastIndexOf("value.shared") + "value.".length,
      );

      assert.equal(narrowed?.origin?.file, "types.ts");
      assert.equal(narrowed?.targetCandidates, undefined);
    });
  });

  it(`preserves external identities and mixed candidates (${extension})`, () => {
    const external = 'import("outside").Left | import("outside").Right';
    const mixed = 'import("./types").Left | import("outside").Right';

    const externalType = annotation(
      extension,
      external,
      "external",
    );

    const mixedType = annotation(
      extension,
      mixed,
      "mixed",
    );

    const code = `${externalType.documentation}export function read(${externalType.parameter}) {
  external.shared;
  external.run();
  external.stable;
  if (external.kind === "left") return external.shared;
}
${mixedType.documentation}export function inspect(${mixedType.parameter}) {
  return mixed.shared;
}`;

    withFacts(
      {
        "node_modules/outside/package.json": JSON.stringify({
          name: "outside",
          version: "1.2.3",
          types: "index.d.ts",
        }),
        "node_modules/outside/index.d.ts": TYPES,
        "types.ts": TYPES,
        [`entry.${extension}`]: code,
      },
      (facts) => {
        const cards = libCards(facts);

        for (const expression of ["external.shared", "external.run"]) {
          const targets = candidates(
            usageAt(
              facts,
              `entry.${extension}`,
              code,
              expression,
            ),
          );

          const identities = targets.map((target) => {
            assert.equal(target.kind, "library");

            if (target.kind !== "library") assert.fail("External candidate");

            const card = cards[target.lib.i!];

            assert.equal(card?.pkg, "outside");
            assert.equal(card?.version, "1.2.3");

            return card?.symbol;
          });

          assert.equal(new Set(identities).size, 2);
          assert.ok(identities.some((identity) => identity?.includes("Left#")));

          assert.ok(
            identities.some((identity) => identity?.includes("Right#")),
          );
        }

        const stable = usageAt(
          facts,
          `entry.${extension}`,
          code,
          "external.stable",
        );

        assert.equal(stable.lib?.pkg, "outside");
        assert.equal(stable.targetCandidates, undefined);

        const targets = candidates(
          usageAt(
            facts,
            `entry.${extension}`,
            code,
            "mixed.shared",
          ),
        );

        assert.deepEqual(targets.map((target) => target.kind).sort(), [
          "indexed",
          "library",
        ]);

        const narrowed = facts[`entry.${extension}`]!.facts.find(
          (fact) =>
            fact.name_start ===
            code.lastIndexOf("external.shared") + "external.".length,
        );

        assert.equal(narrowed?.lib?.pkg, "outside");
        assert.equal(narrowed?.targetCandidates, undefined);
      },
    );
  });

  it(`keeps a partial singleton separate from an exact origin (${extension})`, () => {
    const type = 'import("./types").Left | import("missing").Right';

    const typed = annotation(extension, type);

    const code = `${typed.documentation}export function read(${typed.parameter}) {
  return value.shared;
}`;

    withFacts(
      {
        "types.ts": TYPES,
        "node_modules/missing/package.json": '{"types":"index.d.ts"}',
        "node_modules/missing/index.d.ts": TYPES,
        [`entry.${extension}`]: code,
      },
      (facts) => {
        const targets = candidates(
          usageAt(
            facts,
            `entry.${extension}`,
            code,
            "value.shared",
          ),
          1,
          false,
        );

        assert.equal(targets[0]?.kind, "indexed");
      },
    );
  });

  it(`retains contextual property-key candidates (${extension})`, () => {
    const type = 'import("./types").First | import("./types").Second';

    const typed = annotation(
      extension,
      type,
      "options",
    );

    const code = `${typed.documentation}function consume(${typed.parameter}) {}
const callback = () => {};
consume({ handler: callback });`;

    withFacts({ "types.ts": TYPES, [`entry.${extension}`]: code }, (facts) => {
      const key = facts[`entry.${extension}`]!.facts.find(
        (fact) =>
          fact.referenceKind === "property-key" && fact.name === "handler",
      );

      assert.ok(key);

      assert.equal(
        candidates(key).every((target) => target.kind === "indexed"),
        true,
      );
    });
  });
}

for (const extension of ["js", "ts"]) {
  for (const [label, member, signature, overloaded] of [
    ["method", "run(): void", "run(): void", false],
    ["function property", "run: () => void", "() => void", false],
    ["shared callable", "run: Callable", "(): void", false],
    ["overloaded callable", "run: Callable", "(value: string): string", true],
  ] as const) {
    it(`matches ${label} union candidates to direct call and reference cards (${extension})`, () => {
      const mixed = annotation(
        extension,
        'import("outside").Left | import("outside").Right',
      );

      const direct = annotation(
        extension,
        'import("outside").Left',
        "left",
      );

      const code = `${mixed.documentation}export function mixed(${mixed.parameter}) {
  const method = value.run;
  value.run(${overloaded ? '\"text\"' : ""});
}
${direct.documentation}export function direct(${direct.parameter}) {
  const method = left.run;
  left.run(${overloaded ? '\"text\"' : ""});
}`;

      withFacts(
        {
          "node_modules/outside/package.json":
            '{"name":"outside","types":"index.d.ts"}',
          "node_modules/outside/index.d.ts": [
            overloaded
              ? "export interface Callable { (value: number): number; (value: string): string }"
              : "export interface Callable { (): void }",
            `export interface Left { ${member} }`,
            `export interface Right { ${member} }`,
          ].join("\n"),
          [`entry.${extension}`]: code,
        },
        (facts) => {
          const entry = facts[`entry.${extension}`]!.facts;
          const cards = libCards(facts);

          for (const role of ["ref", "call"]) {
            const direct = entry.find(
              (fact) =>
                fact.role === role &&
                fact.name === "run" &&
                fact.object === "left",
            );

            const mixed = entry.find(
              (fact) =>
                fact.role === role &&
                fact.name === "run" &&
                fact.object === "value",
            );

            assert.ok(direct?.lib);
            assert.ok(mixed);

            const card = cards[direct.lib.i!]!;

            assert.equal(
              card.signature,
              role === "call" ? signature : undefined,
            );

            assert.match(card.symbol!, /Left#run/);

            const targets = candidates(mixed);

            if (overloaded && role === "call") {
              for (const target of targets) {
                assert.ok(target.kind === "library");
                assert.equal(cards[target.lib.i!]?.signature, undefined);
              }
            }

            assert.equal(
              targets.some((target) => {
                if (target.kind !== "library") return false;

                const candidate = cards[target.lib.i!];
                assert.ok(candidate);

                return (
                  libCardKey({ ...candidate, signature: undefined }) ===
                  libCardKey({ ...card, signature: undefined })
                );
              }),
              true,
            );
          }
        },
      );
    });
  }
}

it("keeps anonymous external union members distinct inside one type alias", () => {
  const code = `export function read(value: import("outside").Choice) {
  return value.shared;
}`;

  withFacts(
    {
      "node_modules/outside/package.json":
        '{"name":"outside","types":"index.d.ts"}',
      "node_modules/outside/index.d.ts":
        "export type Choice = { shared: number } | { shared: number };",
      "entry.ts": code,
    },
    (facts) => {
      const targets = candidates(
        usageAt(
          facts,
          "entry.ts",
          code,
          "value.shared",
        ),
      );

      const cards = libCards(facts);

      const identities = targets.map((target) => {
        assert.equal(target.kind, "library");

        return target.kind === "library" && cards[target.lib.i!]?.symbol;
      });

      assert.equal(new Set(identities).size, 2);
    },
  );
});

it("retains every declaration from a union with three known members", () => {
  const code = `type First = { shared: number };
type Second = { shared: number };
type Third = { shared: number };
export function read(value: First | Second | Third) {
  return value.shared;
}`;

  withFacts({ "entry.ts": code }, (facts) => {
    candidates(
      usageAt(
        facts,
        "entry.ts",
        code,
        "value.shared",
      ),
      3,
    );
  });
});

it("preserves candidate repository addresses across indexed roots", () => {
  withRepoFixtures(
    {
      app: {
        "package.json": '{"name":"app"}',
        "local.ts": "export interface Local { shared: number }",
        "entry.ts": `export function read(value: import("./local").Local | import("library").Remote) {
  return value.shared;
}`,
      },
      library: {
        "package.json": '{"name":"library","types":"index.ts"}',
        "index.ts": "export interface Remote { shared: number }",
      },
    },
    (directories) => {
      const { snapshots } = buildRepoIndex(
        [
          { name: "app", path: directories.app! },
          { name: "library", path: directories.library! },
        ],
        createJavascriptPack,
      );

      const maps = buildFactsMaps(snapshots);

      const shared = maps.app?.["entry.ts"]?.facts.find(
        (fact) => fact.role === "ref" && fact.name === "shared",
      );

      assert.ok(shared);

      const targets = candidates(shared);

      assert.equal(
        targets.some(
          (target) =>
            target.kind === "indexed" &&
            target.repo === "library" &&
            target.file === "index.ts",
        ),
        true,
      );

      assert.equal(
        targets.some(
          (target) =>
            target.kind === "indexed" &&
            target.repo === undefined &&
            target.file === "local.ts",
        ),
        true,
      );
    },
  );
});
