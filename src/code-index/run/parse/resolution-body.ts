/** Передача рабочего тела фактов при сохранении независимого сырого кэша. */
import type { Fact } from "../../fact-graph/model/types.ts";
import {
  decodeParsedBody,
  takeArchivedParsedBody,
} from "../transport/parsed-body.ts";
import type { ParsedFile } from "./parse-pool.ts";

type ParsedBody = Pick<ParsedFile, "facts" | "scopes">;
type ParseCache = Map<string, ParsedFile>;

const archivedRows = new WeakMap<ParsedFile, Uint8Array>();
const decodedFacts = new WeakMap<Fact[], Uint8Array>();

/** Неизменяемое тело можно сохранить без распаковки; изменяемые ParsedFile сюда не входят. */
export function archivedParsedBodyOf(
  parsed: ParsedFile,
): Uint8Array | undefined {
  return archivedRows.get(parsed);
}

const decodedBodies = new WeakMap<
  ParseCache,
  { payload: Uint8Array; body: ParsedBody }
>();

/** Соседние чтения facts/scopes используют одно тело; следующий файл его вытесняет. */
function readBody(cache: ParseCache, payload: Uint8Array): ParsedBody {
  const previous = decodedBodies.get(cache);

  if (previous?.payload === payload) return previous.body;

  const body = decodeParsedBody(payload);
  decodedFacts.set(body.facts, payload);
  decodedBodies.set(cache, { payload, body });

  return body;
}

/** Архив приходит из parser IPC; при его отсутствии сохраняется обычное копирование. */
export function takeParsedFactsOf(
  cache: ParseCache,
  fileId: string,
  facts: Fact[],
): Fact[] | undefined {
  const parsed = cache?.get(fileId);

  if (!cache || !parsed) return undefined;

  const previousArchive = archivedRows.get(parsed);

  if (
    previousArchive
      ? decodedFacts.get(facts) !== previousArchive
      : parsed.facts !== facts
  )
    return undefined;

  const payload = takeArchivedParsedBody(facts);

  if (!payload || (previousArchive && previousArchive !== payload))
    return undefined;

  if (decodedBodies.get(cache)?.payload === payload)
    decodedBodies.delete(cache);

  const descriptors = Object.getOwnPropertyDescriptors(parsed);

  descriptors.facts = {
    enumerable: true,
    configurable: true,
    get: () => readBody(cache, payload).facts,
  };

  if (Object.prototype.hasOwnProperty.call(parsed, "scopes")) {
    descriptors.scopes = {
      enumerable: true,
      configurable: true,
      get: () => readBody(cache, payload).scopes,
    };
  }

  const archived = Object.create(
    Object.getPrototypeOf(parsed),
    descriptors,
  ) as ParsedFile;

  archivedRows.set(archived, payload);
  cache.set(fileId, archived);

  return facts;
}
