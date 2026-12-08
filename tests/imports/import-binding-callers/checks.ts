import assert from "node:assert/strict";
import { contextCard } from "../../../src/mcp-graph/facts-query/card";
import { graphQuery } from "../../../src/mcp-graph/facts-query";
import type { QuerySource } from "../../../src/mcp-graph/types";

function assertImportedCallers(
  src: QuerySource,
  file: string,
  name: string,
  source: string,
  line?: number,
) {
  const query = { file, symbol: name, ...(line ? { line } : {}) };
  const envelope = graphQuery(src, query);

  assert.equal(envelope.error, undefined);
  assert.equal(envelope.of?.role, "decl");
  assert.equal(envelope.of.name, name);
  assert.ok(envelope.sites.length > 0, `${name} has indexed uses`);
  assert.ok(envelope.sites.every((site) => site.role !== "decl"));

  const text = contextCard(src, { ...query, direction: "incoming" });

  assert.ok(
    text.split("\n").some((row) => row.startsWith(`source ${source} · `)),
    text,
  );

  return { text, sites: envelope.sites };
}

function assertCallable(src: QuerySource, file: string): string {
  const callable = assertImportedCallers(
    src,
    file,
    "guard",
    "library",
    1,
  );

  assert.deepEqual(
    callable.sites
      .filter((site) => site.role === "call")
      .map((site) => site.name)
      .sort(),
    ["alias", "guard"],
  );

  assert.ok(
    callable.sites.some((site) => site.role === "ref" && site.name === "guard"),
  );

  return callable.text;
}

export function assertBindingCallers(
  src: QuerySource,
  file: string,
  extension: string,
): string[] {
  const callable = assertCallable(src, file);

  const enumeration = assertImportedCallers(
    src,
    file,
    "SymbolFlags",
    "library",
  );

  assert.ok(
    enumeration.sites.some(
      (site) => site.role === "ref" && site.name === "SymbolFlags",
    ),
  );

  assert.ok(enumeration.sites.every((site) => site.role !== "call"));

  const namespace = assertImportedCallers(
    src,
    file,
    "fs",
    "node:fs",
  );

  assert.ok(namespace.sites.some((site) => site.name === "fs"));
  assert.ok(namespace.sites.some((site) => site.name === "filesystem"));
  assert.ok(namespace.sites.every((site) => site.role !== "call"));

  if (extension === "ts") {
    const type = assertImportedCallers(
      src,
      file,
      "Config",
      "library",
    );

    assert.ok(
      type.sites.some((site) => site.role === "type" && site.name === "Config"),
    );
  }

  return [callable, enumeration.text, namespace.text];
}
