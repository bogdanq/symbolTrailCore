import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker } from "../../../../ts-runtime/sync.ts";
import {
  declaration,
  factsOf,
  functionDeclaration,
  withFacts,
} from "./property-key-fixture.ts";
import { possible } from "./returned-fixture.ts";

for (const extension of ["js", "ts"]) {
  const file = `input.${extension}`;

  it(`follows a destructured JSX callback without a call (${extension})`, () => {
    const entry = `input.${extension}x`;
    const factory = `factory.${extension}`;

    const files = {
      [factory]: `export function useDatasetViewer() {
  const focusTable = () => {};
  return { focusTable };
}`,
      [entry]: `import { useDatasetViewer } from "./factory";
const { focusTable } = useDatasetViewer();
const element = <C onFocus={focusTable} />;
const callbacks = { focusTable };`,
    };

    withFacts(files, (map) => {
      const facts = factsOf(map, entry);
      const source = factsOf(map, factory);
      const local = declaration(facts, "focusTable");
      const target = functionDeclaration(source, "focusTable");

      assert.equal(local.origin, undefined);
      assert.equal(local.binding, undefined);

      const reads = facts.filter(
        (fact) => fact.name === local.name && fact.access === "read",
      );

      assert.equal(reads.length, 2);
      assert.equal(reads[0]?.jsxAttr, "onFocus");

      for (const read of reads) {
        assert.equal(read.role, "ref");
        assert.deepEqual(read.binding, { file: entry, symbol: local.symbol });
        assert.deepEqual(read.origin, { file: factory, symbol: target.symbol });

        assert.deepEqual(read.originResolution, {
          source: "typescript",
          target: "declaration",
        });

        assert.equal(read.targetCandidates, undefined);
      }

      const key = facts.find(
        (fact) => fact.line === 2 && fact.referenceKind === "property-key",
      );

      assert.ok(key);
      assert.equal(key.binding, undefined);
      assert.equal(key.originResolution?.target, "binding");
      assert.notEqual(key.origin?.symbol, target.symbol);
    });
  });

  it(`resolves an array read when all other names resolve locally (${extension})`, () => {
    const code = `function save() {}
function make() { return [0, save]; }
const [, run] = make();
const copy = run;`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const run = declaration(facts, "run");

      const read = facts.find(
        (fact) => fact.name === "run" && fact.access === "read",
      );

      assert.ok(read);
      assert.deepEqual(read.binding, { file, symbol: run.symbol });

      assert.deepEqual(read.origin, {
        file,
        symbol: functionDeclaration(facts, "save").symbol,
      });
    });
  });

  it(`shares alternatives, missing fields and incomplete returns across uses (${extension})`, () => {
    const arg = extension === "ts" ? "flag: boolean" : "flag";

    const code = `function save() {}
function remove() {}
function choose(${arg}) { return flag ? { f: save } : { f: remove }; }
function maybe(${arg}) { return flag ? [save] : []; }
function partial(${arg}) { return flag ? [save] : [...maybe(false)]; }
const result = choose(true);
const { f: run } = result;
const [optional] = maybe(true);
const [unknown] = partial(true);
const before = [run, optional, unknown];
run(); optional?.(); unknown?.();
const after = [run, optional, unknown];`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const save = functionDeclaration(facts, "save").symbol;
      const remove = functionDeclaration(facts, "remove").symbol;

      for (const name of ["run", "optional", "unknown"]) {
        const binding = { file, symbol: declaration(facts, name).symbol };

        const uses = facts.filter(
          (fact) => fact.name === name && fact.role !== "decl",
        );

        assert.deepEqual(
          uses.map((use) => use.role),
          ["ref", "call", "ref"],
        );

        for (const use of uses) {
          assert.deepEqual(
            possible(
              use,
              name !== "unknown",
              binding,
            ),
            name === "run" ? [save, remove].sort() : [save],
          );
        }
      }
    });
  });

  it(`ignores comments around the factory or receiver (${extension})`, () => {
    const code = `function save() {}
function make() { return { x: save }; }
const { x: run } = (/* choose */ make());
const data = make();
const { x: task } = ( /* from cache */ data );
void run; run(); void task; task();`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);
      const target = functionDeclaration(facts, "save");

      for (const name of ["run", "task"]) {
        const uses = facts.filter(
          (fact) => fact.name === name && fact.role !== "decl",
        );

        assert.deepEqual(
          uses.map((use) => use.role),
          ["ref", "call"],
        );

        for (const use of uses) {
          assert.deepEqual(use.origin, { file, symbol: target.symbol });

          assert.deepEqual(use.binding, {
            file,
            symbol: declaration(facts, name).symbol,
          });
        }
      }
    });
  });

  it(`guards assignments through nested patterns and loop targets (${extension})`, () => {
    const writes = {
      run: "({ x: run } = { x: other });",
      list: "[list] = [other];",
      loop: "for (loop of [other]) {}",
      forKey: "for (forKey in { x: other }) {}",
      nested: "for ({ x: [nested] } of [data]) {}",
      renamed: "({ [key]: [renamed = source] } = data);",
      rest: "[...rest] = [other];",
      short: "({ short } = { short: other });",
      defaults: "({ defaults = source } = {});",
      ...(extension === "ts"
        ? {
            cast: "(cast as typeof save) = other;",
            asserted: "(<typeof save>asserted) = other;",
            checked: "(checked satisfies typeof save) = other;",
          }
        : {}),
    };

    const names = Object.keys(writes);

    const code = `function save() {}
function other() {}
function make() { return { x: save }; }
const { x: source } = make();
const { x: stable } = make();
const key = 'x';
const data = { x: [other] };
${names.map((name) => `let { x: ${name} } = make();`).join("\n")}
${Object.values(writes).join("\n")}
function shadow() {
  let stable;
  ({ x: stable } = { x: other });
}
void [${names.join(", ")}, stable];`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const refs = facts.filter((fact) => fact.access);

      for (const name of names) {
        const uses = refs.filter((ref) => ref.name === name);

        assert.deepEqual(
          uses.map((use) => use.access),
          ["write", "read"],
          name,
        );

        for (const use of uses) {
          assert.deepEqual(
            use.origin,
            { file, symbol: declaration(facts, name).symbol },
            name,
          );

          assert.equal(use.binding, undefined);
          assert.equal(use.targetCandidates, undefined);
        }
      }

      const target = functionDeclaration(facts, "save");

      for (const ref of refs) {
        if (["key", "data", "other", "source"].includes(ref.name))
          assert.equal(ref.access, "read");

        if (ref.name === "source" || (ref.name === "stable" && !ref.inFunction))
          assert.deepEqual(ref.origin, { file, symbol: target.symbol });
      }

      const shadow = refs.find(
        (ref) => ref.name === "stable" && ref.inFunction,
      );

      assert.equal(shadow?.access, "write");
      assert.notEqual(shadow.origin?.symbol, target.symbol);
    });
  });

  it(`keeps unproven reads and writes local (${extension})`, () => {
    const doc =
      extension === "js" ? "/** @returns {{ run: () => void }} */" : "";

    const type = extension === "ts" ? ": { run: () => void }" : "";

    const code = `function save() {}
function other() {}
class Item {}
function make() { return { run: save, model: Item, value: 1 }; }
${doc}
function typed()${type} { return { run: save }; }
const { run: declared } = typed();
const { run: fallback = other } = make();
const key = 'run';
const { [key]: dynamic } = make();
const { model: Model, value: data } = make();
let { run: written } = make();
written = other;
function mutable() { return { run: save }; }
const output = mutable();
output.run = other;
const { run: changed } = output;
function array() { return [save]; }
const pair = array();
pair.reverse();
const [moved] = pair;
const ordinary = save;
const { run: stable } = make();
function shadow(stable) { return stable; }
const callbacks = [declared, fallback, dynamic, Model, data, written, changed, moved, ordinary, stable];`;

    withFacts({ [file]: code }, (map) => {
      const facts = factsOf(map, file);

      const lastLine = code.split("\n").length;

      const reads = facts.filter(
        (fact) => fact.access === "read" && fact.line === lastLine,
      );

      assert.equal(reads.length, 10);

      for (const read of reads) {
        const symbol = declaration(facts, read.name).symbol;

        if (read.name === "stable") {
          assert.deepEqual(read.binding, { file, symbol });

          assert.deepEqual(read.origin, {
            file,
            symbol: functionDeclaration(facts, "save").symbol,
          });

          continue;
        }

        assert.equal(read.binding, undefined);
        assert.equal(read.targetCandidates, undefined);
        assert.deepEqual(read.origin, { file, symbol });

        assert.deepEqual(read.originResolution, {
          source: "local",
          target: "binding",
        });
      }

      const write = facts.find(
        (fact) => fact.name === "written" && fact.access === "write",
      );

      assert.ok(write);
      assert.equal(write.binding, undefined);

      assert.deepEqual(write.origin, {
        file,
        symbol: declaration(facts, "written").symbol,
      });

      const shadow = facts.find(
        (fact) =>
          fact.name === "stable" &&
          fact.inFunction === "shadow" &&
          fact.access === "read",
      );

      const param = facts.find(
        (fact) => fact.name === "stable" && fact.declKind === "parameter",
      );

      assert.ok(shadow && param);
      assert.equal(shadow.binding, undefined);
      assert.deepEqual(shadow.origin, { file, symbol: param.symbol });
    });
  });
}

it("queries the binding once and reuses positive and negative results across calls and reads", (test) => {
  const count = 20;
  const file = "input.ts";

  const code = `function save() {}
function make() { return [save]; }
function missing() { return [0]; }
const [run] = make();
const [empty] = missing();
${"void run; run(); void empty; empty();\n".repeat(count)}`;

  const lookup = test.mock.method(Checker.prototype, "getSymbolAtLocation");

  withFacts({ [file]: code }, (map) => {
    const facts = factsOf(map, file);

    const positions = lookup.mock.calls.flatMap(({ arguments: [node] }) =>
      [node].flat().map((token) => token.getStart()),
    );

    for (const name of ["run", "empty"]) {
      const reads = facts.filter(
        (fact) => fact.name === name && fact.access === "read",
      );

      assert.equal(reads.length, count);

      for (const read of reads) {
        assert.ok(read.name_start != null);
        assert.ok(!positions.includes(read.name_start));
      }

      const declarationStart = declaration(facts, name).span_start;

      assert.equal(
        positions.filter((position) => position === declarationStart).length,
        1,
      );
    }

    for (const value of ["[save]", "[0]"]) {
      const field = code.indexOf(value) + 1;

      assert.equal(
        positions.filter((position) => position === field).length,
        1,
      );
    }
  });
});
