/** Архив сохраняет исходный синтаксис и не подменяет изменённый payload старым кешем. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { serialize } from "node:v8";
import type { Fact } from "../../fact-graph/model/types.ts";
import type { SemanticJob } from "../resolve/protocol.ts";
import { applyFactsPatch } from "../resolve/fact-patch.ts";
import { describeJobs } from "../resolve/jobs.ts";
import { packFacts, unpackFacts } from "./packed-facts.ts";
import {
  decodeParsedBody,
  encodeParsedBody,
  takeArchivedParsedBody,
} from "./parsed-body.ts";
import { packSemanticJob, unpackSemanticJob } from "./semantic-job.ts";
import { consumePayloadSize } from "./payload-size-cache.ts";
import { semanticBytes } from "./semantic-bytes.ts";

function fact(symbol = "module/constructor/function"): Fact {
  return {
    role: "call",
    name: "constructor",
    symbol,
    parent: symbol,
    inFunction: "",
    inClass: undefined,
    overrides: undefined,
    line: 1,
    args: [],
    origin: { file: "__proto__", symbol: "constructor", repo: "" },
    binding: { file: "part.ts", symbol },
    importBinding: { source: "outside", importedName: "", typeOnly: true },
    lib: { pkg: "outside", name: "constructor", i: 0 },
    targetCandidates: {
      reason: "union",
      complete: false,
      targets: [
        { kind: "indexed", file: "__proto__", symbol, target: "binding" },
        { kind: "library", lib: { pkg: "outside", name: "run", i: 1 } },
      ],
    },
  };
}

it("round-trips syntax, own undefined fields, empty values and prototype-looking strings", () => {
  const original = fact("__proto__/constructor/🙂");

  Object.defineProperty(
    original,
    "__proto__",
    {
      value: { constructor: "" },
      enumerable: true,
      writable: true,
      configurable: true,
    },
  );

  const body = {
    facts: [original, fact("__proto__/constructor/🙂")],
    scopes: {
      bindings: [
        {
          name: "__proto__",
          symbol: "constructor",
          start: 0,
          end: 10,
          space: "both" as const,
        },
      ],
      valueTypes: [],
    },
  };

  const before = structuredClone(body);
  const encoded = encodeParsedBody(body);
  const decoded = decodeParsedBody(encoded);
  assert.deepEqual(decoded, before);
  assert.deepEqual(body, before);

  assert.equal(
    Object.prototype.hasOwnProperty.call(decoded.facts[0]!, "inClass"),
    true,
  );

  assert.equal(
    Object.prototype.hasOwnProperty.call(decoded.facts[0]!, "overrides"),
    true,
  );

  assert.equal(
    Object.prototype.hasOwnProperty.call(decoded.facts[0]!, "__proto__"),
    true,
  );

  decoded.facts[0]!.targetCandidates!.targets.length = 0;
  decoded.scopes!.bindings[0]!.name = "changed";
  assert.deepEqual(decodeParsedBody(encoded), before);
  assert.deepEqual(body, before);
});

it("uses a message-local dictionary for repeated symbols without losing fields", () => {
  const symbol = "some/long/module/path/".repeat(40);

  const facts: Fact[] = Array.from({ length: 100 }, () => ({
    role: "ref",
    name: "value",
    symbol,
    parent: symbol,
    inFunction: "owner",
    line: 1,
  }));

  const packed = packFacts(facts);
  assert.deepEqual(unpackFacts(structuredClone(packed)), facts);
  assert.equal(packed.strings.filter((value) => value === symbol).length, 1);
  assert.ok(serialize(packed).byteLength < serialize(facts).byteLength / 2);

  assert.throws(
    () =>
      unpackFacts({
        strings: [],
        rows: [{ role: "ref", name: "x", symbol: 1, line: 1 }],
      }),
    /Invalid packed fact string index/,
  );
});

it("restores decoder-owned rows in place while leaving ordinary packed inputs unchanged", () => {
  const original = fact("__proto__/constructor/🙂");

  Object.defineProperty(
    original,
    "__proto__",
    {
      value: { constructor: "" },
      enumerable: true,
      writable: true,
      configurable: true,
    },
  );

  const packed = packFacts([original, fact()]);
  const before = structuredClone(packed);
  assert.deepEqual(unpackFacts(packed), [original, fact()]);
  assert.deepEqual(packed, before);

  const owned = structuredClone(packed);
  const rows = owned.rows;
  const first = rows[0];
  const restored = unpackFacts(owned, true);
  assert.equal(restored, rows);
  assert.equal(restored[0], first);
  assert.deepEqual(restored, [original, fact()]);

  assert.equal(
    Object.prototype.hasOwnProperty.call(restored[0], "inClass"),
    true,
  );

  assert.equal(
    Object.prototype.hasOwnProperty.call(restored[0], "__proto__"),
    true,
  );
});

it("reuses an owned raw archive once and repacks changed facts and scopes afterwards", () => {
  const encoded = encodeParsedBody({
    facts: [fact()],
    scopes: { bindings: [], valueTypes: [] },
  });

  const raw = decodeParsedBody(encoded);
  const archive = takeArchivedParsedBody(raw.facts);
  assert.equal(archive, encoded);
  assert.equal(takeArchivedParsedBody(raw.facts), undefined);

  const job: SemanticJob = {
    seq: 0,
    name: "app",
    fileId: "entry.ts",
    facts: raw.facts,
    scopes: raw.scopes,
    imports: new Map([
      ["__proto__", { to: "entry.ts", importedName: "constructor" }],
    ]),
    libs: [{ pkg: "outside", name: "run" }],
    libRemap: [[0, null]],
    resultPatch: true,
  };

  const first = packSemanticJob(job, semanticBytes(job) + 256);
  assert.equal(first.packedBody, archive);
  assert.deepEqual(unpackSemanticJob(structuredClone(first)), job);

  applyFactsPatch(raw.facts, {
    count: 1,
    changes: [
      { index: 0, set: { origin: { file: "changed.ts", symbol: "changed" } } },
    ],
    libraries: [],
  });

  raw.facts[0]!.args!.push("argument".repeat(1000));

  raw.scopes!.bindings.push({
    name: "later",
    start: 1,
    end: 2,
    space: "value",
  });

  const second = packSemanticJob(job, semanticBytes(job) + 256);
  assert.notEqual(second.packedBody, archive);
  assert.deepEqual(unpackSemanticJob(structuredClone(second)), job);
  assert.equal(decodeParsedBody(encoded).facts[0]!.origin!.file, "__proto__");
  assert.deepEqual(decodeParsedBody(encoded).scopes!.bindings, []);
});

it("does not reuse stale estimates for public values or after the owned estimate was consumed", () => {
  const encoded = encodeParsedBody({ facts: [fact()] });
  const publicBody = decodeParsedBody(encoded);
  publicBody.facts[0]!.args!.push("large".repeat(5000));

  assert.equal(
    consumePayloadSize(publicBody.facts),
    semanticBytes(publicBody.facts),
  );

  const owned = decodeParsedBody(encoded);
  takeArchivedParsedBody(owned.facts);
  const first = consumePayloadSize(owned.facts);
  assert.equal(first, semanticBytes(owned.facts));
  owned.facts[0]!.args!.push("larger".repeat(10000));
  const second = consumePayloadSize(owned.facts);
  assert.equal(second, semanticBytes(owned.facts));
  assert.ok(second > first);
});

it("reserves enlarged nested values when the same facts array is described again", () => {
  for (const owned of [false, true]) {
    const body = decodeParsedBody(encodeParsedBody({ facts: [fact()] }));

    if (owned) takeArchivedParsedBody(body.facts);

    const snapshots = [{ name: "app", path: "/app", fileMap: {} }];

    const prepared = {
      catalog: { app: { "entry.ts": { facts: body.facts } } },
      importedBySnap: new Map(),
      extractBySnap: new Map(),
      scopesBySnap: new Map(),
    };

    const first = describeJobs(snapshots, prepared).jobs[0]!;
    body.facts[0]!.args!.push("grown nested argument".repeat(10000));
    const work = describeJobs(snapshots, prepared);
    const second = work.jobs[0]!;
    assert.ok(second.payloadBytes > first.payloadBytes);

    assert.ok(
      second.payloadBytes >= serialize(work.materialize(second)).byteLength,
    );
  }
});

it("keeps absent scopes absent and falls back to the plain payload if packing exceeds its reservation", () => {
  const job: SemanticJob = {
    seq: 0,
    name: "app",
    fileId: "empty.ts",
    facts: [],
    imports: new Map(),
    libs: [],
  };

  const compact = packSemanticJob(job, semanticBytes(job) + 256);
  assert.deepEqual(unpackSemanticJob(structuredClone(compact)), job);

  assert.equal(
    Object.prototype.hasOwnProperty.call(unpackSemanticJob(compact), "scopes"),
    false,
  );

  assert.equal(packSemanticJob(job, 0), job);
});
