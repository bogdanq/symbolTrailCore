/** Эталоны должны сохранять значимые варианты карточек и обе формы продолжений. */
import assert from "node:assert/strict";
import { CURSOR_PREFIX, hasCursor } from "./cursors.ts";
import type { Transcript } from "./transcript.ts";

const PAGED_SCENARIOS = [
  "callers-symbol",
  "callees-selection-pages",
  "callees-content-pages",
  "find-points",
  "shape-selection-pages",
  "dead-catalog-pages",
  "review-diff",
  "batch-content-pages",
];

export function checkCoverage(transcripts: Transcript[]): void {
  const byName = new Map(
    transcripts.map((entry) => [entry.name, entry.exchanges]),
  );

  const exchanges = (name: string) => {
    const selected = byName.get(name);

    assert.ok(selected, `Missing frozen scenario: ${name}`);

    return selected;
  };

  const text = (name: string) =>
    exchanges(name)
      .map((entry) => entry.response)
      .join("\n");

  assert.match(
    text("callers-symbol"),
    /fanIn [1-9]\d* · fanOut 1 · testCall 2/,
  );

  assert.match(text("callers-symbol"), /source long\.js:1-3/);
  assert.match(text("find-callers"), /^unused  area\/api\.js:/);
  assert.match(text("dead-no-uses"), /repo alpha  dead/);
  assert.match(text("dead-catalog-pages"), /shown 80 · remaining [1-9]/);
  assert.match(text("review-diff"), /source long\.js:1-3/);
  assert.match(text("review-diff"), /context omitted .*reasons unavailable/);
  assert.match(text("callees-content-pages"), /SOURCE_END/);
  assert.equal(exchanges("map-section-pages").length, 5);

  for (const name of PAGED_SCENARIOS) {
    assert.ok(
      exchanges(name).length > 1,
      `${name} must exercise continuations`,
    );
  }

  const requests = transcripts.flatMap((entry) => entry.exchanges);

  for (const prefix of Object.values(CURSOR_PREFIX)) {
    assert.ok(requests.some((request) => hasCursor(request, prefix)));
  }
}
