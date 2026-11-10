/** Факты с общими Unicode-адресами для проверки хранения и публикации. */
import {
  decl,
  fact,
  project,
} from "../../mcp-graph/facts-query/card/fixture.ts";
import type { RepoMaps } from "../store.ts";

export function storageFixture(): RepoMaps {
  const file = "папка/модуль.ts";

  const target = decl(
    file,
    "работа",
    1,
  );

  const use = fact(
    file,
    "call",
    "работа",
    2,
    {
      parent: target.symbol,
      inFunction: target.symbol,
      origin: { file, symbol: target.symbol },
      binding: { file, symbol: target.symbol },
      originResolution: { source: "local", target: "declaration" },
      args: ["данные"],
      name_start: 10,
      name_end: 16,
      call_start: 10,
      call_end: 24,
    },
  );

  const graph = project({ [file]: [target, use] });

  return {
    fileMap: graph.fileMap,
    factsMap: graph.factsMap,
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export function renamedStorageFixture(): RepoMaps {
  const maps = storageFixture();
  const facts = maps.factsMap["папка/модуль.ts"]!.facts;
  const target = facts[0]!;
  const use = facts[1]!;

  target.name = "новая";
  target.symbol = "папка/модуль.ts///новая/function";
  use.parent = target.symbol;
  use.inFunction = target.symbol;
  use.origin = { file: "папка/модуль.ts", symbol: target.symbol };
  use.binding = { file: "папка/модуль.ts", symbol: target.symbol };

  return maps;
}
