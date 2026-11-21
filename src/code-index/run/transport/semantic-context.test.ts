import assert from "node:assert/strict";
import { it } from "node:test";
import type { SemanticContext, SemanticResponse } from "../resolve/protocol.ts";
import { createSemanticWorkerService } from "../resolve/worker-service.ts";
import {
  packSemanticContext,
  unpackSemanticContext,
} from "./semantic-context.ts";

function context(): SemanticContext {
  const fact = {
    role: "decl" as const,
    name: "run",
    symbol: "__proto__/constructor/🙂/run",
    line: 1,
    overrides: undefined,
    origin: { file: "__proto__", symbol: "constructor" },
  };

  return {
    snapshots: [],
    declarations: Object.fromEntries([
      [
        "__proto__",
        Object.fromEntries([
          ["constructor", { facts: [fact] }],
          ["empty.ts", { facts: [] }],
          ["later.ts", { facts: [{ ...fact, name: "later" }] }],
        ]),
      ],
      ["empty", {}],
    ]),
    writeSites: new Map(),
    projects: {},
  };
}

it("передаёт объявления, пустые группы, undefined и метаданные без изменения входа", () => {
  const original = context();
  const before = structuredClone(original);
  const packed = packSemanticContext(original);
  assert.deepEqual(original, before);
  assert.deepEqual(packed.declarations, {});
  assert.ok(packed.packedDeclarations);
  assert.equal(packed.packedDeclarations.facts.strings.length, 1);
  assert.equal(packed.writeSites, original.writeSites);
  const wire = structuredClone(packed);
  const rows = wire.packedDeclarations!.facts.rows;
  const restored = unpackSemanticContext(wire, true);
  assert.deepEqual(restored, original);
  const groups = new Map(Object.entries(restored.declarations));
  const files = new Map(Object.entries(groups.get("__proto__")!));
  assert.equal(files.get("constructor")!.facts[0], rows[0]);
  assert.deepEqual(packSemanticContext(original), packed);
  assert.deepEqual(unpackSemanticContext(packed), original);
  assert.deepEqual(packSemanticContext(original), packed);
});

it("возвращает поколение при ошибке распаковки начального контекста", () => {
  const wire = packSemanticContext(context());
  wire.packedDeclarations!.files[0]![1][0]![1] = -1;
  const messages: SemanticResponse[] = [];

  const service = createSemanticWorkerService(
    (message) => messages.push(message),
    () => {},
  );

  try {
    service.receive({ type: "init", context: wire, warm: true, generation: 7 });
    assert.equal(messages[0]?.type, "error");
    assert.equal(messages[0]?.generation, 7);
  }

  finally {
    service.close();
  }
});

it("сохраняет обычный контекст и контекст без объявлений", () => {
  const empty: SemanticContext = { snapshots: [], declarations: { app: {} } };
  assert.equal(packSemanticContext(empty), empty);
  assert.equal(unpackSemanticContext(empty), empty);
  const original = context();
  assert.equal(unpackSemanticContext(original), original);
});

it("отклоняет повреждённые строки и неполные диапазоны файлов", () => {
  const packed = packSemanticContext(context());

  for (const count of [-1, 0.5, 3]) {
    const wire = structuredClone(packed);
    wire.packedDeclarations!.files[0]![1][0]![1] = count;

    assert.throws(
      () => unpackSemanticContext(wire),
      /Invalid packed semantic declaration count/,
    );
  }

  const incomplete = structuredClone(packed);
  incomplete.packedDeclarations!.files.pop();
  incomplete.packedDeclarations!.files[0]![1].pop();

  assert.throws(
    () => unpackSemanticContext(incomplete),
    /Incomplete packed semantic declarations/,
  );

  const invalid = structuredClone(packed);
  invalid.packedDeclarations!.facts.rows[0]!.symbol = NaN;

  assert.throws(
    () => unpackSemanticContext(invalid),
    /Invalid packed semantic declarations/,
  );
});
