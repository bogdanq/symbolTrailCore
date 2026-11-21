/** Режимы кэша общие для точных frozen-ответов и явно обновлённых транскриптов. */
import assert from "node:assert/strict";
import { cardCache } from "../cache/card-cache.ts";
import { runCardTool } from "../dispatch.ts";
import type { LoadedIndex } from "../types.ts";
import { requestSchema } from "./baseline.ts";
import { assertAddressCursors, assertFrozenBranches } from "./cursors.ts";
import { formatOverrides } from "./format-v2.ts";
import { SCENARIOS, type Scenario } from "./scenarios.ts";
import { collect, type Runner, type Transcript } from "./transcript.ts";

const CACHE_MODE = {
  cold: "cold",
  warm: "warm",
  reset: "reset",
} as const;

type ReplayCase = {
  scenario: Scenario;
  transcript: Transcript;
  updated: Transcript | undefined;
};

function prepareTranscripts(
  transcripts: Transcript[],
  overrides: Map<string, Transcript>,
  backend: string,
): ReplayCase[] {
  return transcripts.flatMap((transcript, position) => {
    const scenario = SCENARIOS[position];

    assert.ok(scenario, `${transcript.name}: missing scenario`);

    assert.deepEqual(requestSchema.parse(transcript.exchanges[0]), {
      tool: scenario.tool,
      args: scenario.args,
    });

    // Старый dead намеренно заменён контрактом src; его эталоны не переснимаем.
    if (scenario.tool === "dead" && scenario.name !== "dead-validation")
      return [];

    const updated = overrides.get(scenario.name);

    if (updated) {
      assertAddressCursors(
        transcript,
        updated,
        backend,
      );
    }

    else {
      assertFrozenBranches(transcript);
    }

    return [{ scenario, transcript, updated }];
  });
}

async function replayCase(
  index: LoadedIndex,
  selection: ReplayCase,
  run: Runner,
  label: string,
): Promise<void> {
  const { transcript, updated, scenario } = selection;

  if (updated) {
    const actual = await collect(
      index,
      run,
      scenario,
    );

    assert.deepEqual(
      actual,
      updated,
      `${label}, explicit format override raw transcript`,
    );

    return;
  }

  await replayFrozen(
    index,
    transcript,
    run,
    label,
  );
}

async function replayFrozen(
  index: LoadedIndex,
  transcript: Transcript,
  run: Runner,
  label: string,
): Promise<void> {
  for (const [step, expected] of transcript.exchanges.entries()) {
    const actual = await run(
      index,
      expected.tool,
      expected.args,
    );

    assert.equal(
      actual,
      expected.response,
      `${label}, raw exchange ${step}`,
    );
  }
}

export async function replay(
  index: LoadedIndex,
  transcripts: Transcript[],
  backend: "maps" | "SQLite",
): Promise<void> {
  const overrides = formatOverrides(backend);

  const selections = prepareTranscripts(
    transcripts,
    overrides,
    backend,
  );

  cardCache.clear();

  for (const mode of Object.values(CACHE_MODE)) {
    const before = cardCache.stats().hits;

    const run: Runner = (graph, tool, args) => {
      if (mode === CACHE_MODE.reset) cardCache.clear();

      return runCardTool(
        graph,
        tool,
        args,
      );
    };

    for (const selection of selections) {
      await replayCase(
        index,
        selection,
        run,
        `${backend}/${mode}/${selection.scenario.name}`,
      );
    }

    if (mode === CACHE_MODE.warm) {
      assert.ok(
        cardCache.stats().hits > before,
        `${backend}: warm replay must read cached results`,
      );
    }
  }
}
