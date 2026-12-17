/** Context выбирает точную цель использования, сохраняя самостоятельные binding. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { contextCard } from "./index.ts";
import { withSources } from "./usage-sources.ts";

it("opens the exact contract declaration from a call and reports all its callers", () =>
  withSources(
    {
      "contracts.ts": "export type Worker = {\n  run: () => void;\n};",
      "usage.ts": `import type { Worker } from "./contracts.ts";
export function use(worker: Worker) {
  worker.run();
  worker.run();
}`,
    },
    (sources) => {
      for (const source of sources) {
        const text = contextCard(source, {
          direction: "incoming",
          more: undefined,
          file: "usage.ts",
          symbol: "run",
          line: 4,
        });

        assert.match(text, /^context run contracts\.ts:2:/m);
        assert.match(text, /^selected .*usage\.ts:4/m);
        assert.match(text, /^incoming 2 files=1$/m);
        assert.match(text, /^ usage\.ts\n(?:[^\n]*\n)*?[^\n]*call /m);
      }
    },
  ));

it("uses the selected line despite a declaration with the same name in another scope", () =>
  withSources(
    {
      "entry.ts": `export function container() {
  function run() {}
  run();
}
export function first(value: { run: () => void }) {
  value.run();
}
export function second(value: { run: () => void }) {
  value.run();
}`,
    },
    (sources) => {
      for (const source of sources) {
        for (const [line, declarationLine] of [
          [6, 5],
          [9, 8],
        ]) {
          const text = contextCard(source, {
            direction: "incoming",
            more: undefined,
            file: "entry.ts",
            symbol: "run",
            line,
          });

          assert.match(
            text,
            new RegExp(`^context run entry\\.ts:${declarationLine}:`, "m"),
          );

          assert.match(
            text,
            new RegExp(`^selected .*entry\\.ts:${line}(?::|\\s|$)`, "m"),
          );

          assert.match(text, /^incoming 1 files=1$/m);
        }
      }
    },
  ));

it("keeps an explicitly selected import binding instead of following its origin", () =>
  withSources(
    {
      "target.ts": "export function actual() {}",
      "entry.ts": `import { actual as run } from "./target.ts";
export function use() { run(); }`,
    },
    (sources, facts) => {
      const group = facts["entry.ts"];
      assert.ok(group);

      const binding = group.facts.find(
        (fact) => fact.role === "decl" && fact.name === "run",
      );

      assert.equal(binding?.origin?.file, "target.ts");

      for (const source of sources) {
        const text = contextCard(source, {
          direction: "incoming",
          more: undefined,
          file: "entry.ts",
          symbol: "run",
          line: 1,
        });

        assert.match(text, /^context run entry\.ts:1:/m);
        assert.match(text, /^source \.\/target\.ts · actual$/m);
        assert.match(text, /^incoming 1 files=1$/m);
        assert.doesNotMatch(text, /^selected /m);
      }
    },
  ));

it("does not merge shorthand key and value targets at the same source token", () =>
  withSources(
    {
      "entry.ts": `type Props = { handler: () => void };
export function handler() {}
function consume(props: Props) {}
consume({ handler });`,
    },
    (sources) => {
      for (const source of sources) {
        const ambiguous = contextCard(source, {
          direction: "incoming",
          more: undefined,
          file: "entry.ts",
          symbol: "handler",
          line: 4,
        });

        assert.match(ambiguous, /Несколько|Неоднознач|ambiguous/);
        assert.match(ambiguous, /entry\.ts/);
        assert.match(ambiguous, /^\s+1 handler$/m);
        assert.match(ambiguous, /^\s+2 handler$/m);

        for (const [line, role] of [
          [1, "key"],
          [2, "read"],
        ] as const) {
          const text = contextCard(source, {
            direction: "incoming",
            more: undefined,
            file: "entry.ts",
            symbol: "handler",
            line,
          });

          assert.match(text, /^incoming 1 files=1$/m);
          assert.match(text, new RegExp(`^ +[^\\n]* ${role} handler\\b`, "m"));
        }
      }
    },
  ));

it("does not replace an unresolved use with a declaration from another scope", () =>
  withSources(
    {
      "entry.ts": `export function scope() { function missing() {} missing(); }
export function use(value: unknown) { value.missing(); }`,
    },
    (sources) => {
      for (const source of sources) {
        const text = contextCard(source, {
          direction: "incoming",
          more: undefined,
          file: "entry.ts",
          symbol: "missing",
          line: 2,
        });

        assert.match(text, /^context missing entry\.ts:2:/m);
        assert.match(text, /^incoming 0 files=0$/m);
        assert.match(text, /unresolved target/);
        assert.doesNotMatch(text, /^context missing entry\.ts:1:/m);
        assert.doesNotMatch(text, / call value\.missing /);
      }
    },
  ));

it("follows destructured JSX reads through their bindings without counting calls", () =>
  withSources(
    {
      "viewer.ts": `export function useViewer() {
  function focusTable() {}
  return { focusTable };
}
function save() {}
function remove() {}
export function choose(flag: boolean) {
  return flag ? [save] : [remove];
}`,
      "page.tsx": `import { useViewer, choose } from "./viewer";
export function Page(flag: boolean) {
  const { focusTable } = useViewer();
  const [pick] = choose(flag);
  return <Table onFocus={focusTable} onPick={pick} />;
}`,
    },
    (sources) => {
      for (const source of sources) {
        const incoming = (file: string, symbol: string, line?: number) =>
          contextCard(source, { file, symbol, line, direction: "incoming" });

        const focus = incoming(
          "viewer.ts",
          "focusTable",
          2,
        );

        assert.match(focus, /^fanIn=0 /m);
        assert.match(focus, /^incoming 2 files=2$/m);

        assert.match(
          focus,
          /read focusTable · binding focusTable page\.tsx:3:.* · JSX onFocus/,
        );

        const local = incoming(
          "page.tsx",
          "focusTable",
          3,
        );

        assert.match(local, /^context focusTable page\.tsx:3:/m);
        assert.match(local, /^incoming 1 files=1$/m);
        assert.match(local, /read focusTable · via focusTable viewer\.ts:2:/);

        for (const name of ["save", "remove"]) {
          const card = incoming("viewer.ts", name);
          assert.match(card, /^fanIn=0 /m);
          assert.match(card, /^incoming 1 files=1$/m);

          assert.match(
            card,
            /possible incoming 1\n.*read pick · binding pick page\.tsx:4:.* · union · JSX onPick/,
          );
        }
      }
    },
  ));
