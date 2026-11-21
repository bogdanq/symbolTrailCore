/** file-map + facts → chunk-map: декларации либо один чанк файла. */
import * as fs from "fs";
import type { Fact, FactsMap } from "../fact-graph/model/types.ts";
import { embed } from "./embed.ts";
import type { Chunk, ChunkMap } from "./chunk-types.ts";
import type { Node } from "../file-graph/types.ts";
import { chunkVectorText, clipSlice, vectorBodyForDecl } from "./chunk-text.ts";
import {
  chunkDeclarations,
  isPureReexportBarrel,
} from "./chunk-declarations.ts";

export { chunkVectorText, classBodyWithoutMethods } from "./chunk-text.ts";

export type BuildChunkMapArgs = {
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  /** false — text без модели. По умолчанию вектор считается. */
  embed?: boolean;
  /** Подготовка публикации проверяет версию тех же байтов, из которых строится текст. */
  readSource?: (file: Node) => string;
};

async function declChunk(
  file: string,
  source: string,
  fact: Fact,
  fileFacts: Fact[],
  withEmbed: boolean,
): Promise<Chunk> {
  const { text, span_start, span_end } = clipSlice(
    source,
    fact.span_start ?? 0,
    fact.span_end ?? 0,
  );

  const inClass = fact.declKind === "method" ? fact.inClass : undefined;

  const chunk: Chunk = {
    file,
    symbol: fact.symbol,
    line: fact.line,
    span_start,
    span_end,
    text,
  };

  if (withEmbed) {
    const body = vectorBodyForDecl(
      source,
      fact,
      text,
      fileFacts,
    );

    chunk.embedding = await embed(
      chunkVectorText(
        file,
        inClass,
        body,
      ),
    );
  }

  return chunk;
}

async function fileChunk(
  file: string,
  source: string,
  withEmbed: boolean,
): Promise<Chunk> {
  const { text, span_start, span_end } = clipSlice(
    source,
    0,
    source.length,
  );

  const chunk: Chunk = {
    file,
    line: 1,
    span_start,
    span_end,
    text,
  };

  if (withEmbed)
    chunk.embedding = await embed(
      chunkVectorText(
        file,
        undefined,
        text,
      ),
    );

  return chunk;
}

export async function buildChunkMap({
  fileMap,
  factsMap,
  embed: withEmbed = true,
  readSource,
}: BuildChunkMapArgs): Promise<ChunkMap> {
  const chunks: Chunk[] = [];
  const fileIds = Object.keys(fileMap).sort();

  for (const fileId of fileIds) {
    const file = fileMap[fileId];
    let source: string;

    if (readSource) source = readSource(file);

    else {
      try {
        source = fs.readFileSync(file.absPath, "utf-8");
      }

      catch {
        continue;
      }
    }

    const fileFacts = factsMap[fileId]?.facts ?? [];

    const decls = chunkDeclarations(
      fileId,
      file,
      fileFacts,
    );

    if (decls.length === 0) {
      if (isPureReexportBarrel(file, fileFacts)) continue;

      chunks.push(
        await fileChunk(
          fileId,
          source,
          withEmbed,
        ),
      );

      continue;
    }

    for (const fact of decls) {
      chunks.push(
        await declChunk(
          fileId,
          source,
          fact,
          fileFacts,
          withEmbed,
        ),
      );
    }
  }

  return { chunks };
}
