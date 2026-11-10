/** Внешняя цель call/ref/type. Полная идентичность и подпись хранятся в общей карточке. */
import { SyntaxKind, type Node as TsNode } from "../../ts-runtime/ast.ts";
import type { Symbol } from "../../ts-runtime/sync.ts";
import {
  libCardKey,
  matchLibCard,
  matchingLibCards,
  type LibRef,
} from "./references.ts";
import type { FactsMap, LibCard } from "../model/types.ts";

export { packageName } from "./package.ts";

type LibIndex = { cards: LibCard[]; byKey: Map<string, number> };

const libsByMap = new WeakMap<FactsMap, LibIndex>();

function libIndex(factsMap: FactsMap): LibIndex {
  let index = libsByMap.get(factsMap);

  if (!index) {
    index = { cards: [], byKey: new Map() };
    libsByMap.set(factsMap, index);
  }

  return index;
}

export function libCards(factsMap: FactsMap): LibCard[] {
  return [...(libsByMap.get(factsMap)?.cards ?? [])];
}

/** Восстанавливает реестр из SQLite/IPC, сохраняя индексы fact.lib.i. */
export function bindLibCards(
  factsMap: FactsMap,
  cards: readonly LibCard[],
): void {
  libsByMap.set(factsMap, {
    cards: [...cards],
    byKey: new Map(cards.map((card, i) => [libCardKey(card), i])),
  });
}

/** Поле снимка: ключа нет, если карточек нет. */
export function optionalLibs(factsMap: FactsMap): { libs?: LibCard[] } {
  const libs = libCards(factsMap);

  return libs.length > 0 ? { libs } : {};
}

export function takeLib(
  factsMap: FactsMap,
  card: LibCard,
): { pkg: string; name: string; i: number } {
  const index = libIndex(factsMap);
  const key = libCardKey(card);
  const existing = index.byKey.get(key);

  if (existing != null) return { pkg: card.pkg, name: card.name, i: existing };

  const i = index.cards.length;
  index.cards.push(card);
  index.byKey.set(key, i);

  return { pkg: card.pkg, name: card.name, i };
}

/** Перенос не должен превращать неоднозначную ссылку в единственную после сжатия реестра. */
export function rebindLibReference(
  factsMap: FactsMap,
  cards: readonly LibCard[],
  reference: LibRef,
): boolean {
  const card = matchLibCard(cards, reference);

  if (card) {
    Object.assign(reference, takeLib(factsMap, card));

    return true;
  }

  delete reference.i;

  for (const candidate of matchingLibCards(cards, reference))
    takeLib(factsMap, candidate);

  return false;
}

function declarationBodyText(node: TsNode): string | undefined {
  if (!("body" in node) || node.body == null || typeof node.body !== "object")
    return undefined;

  if (!("getText" in node.body) || typeof node.body.getText !== "function")
    return undefined;

  return (node.body as TsNode).getText();
}

function withoutTrailingBody(source: string, body: string | undefined): string {
  if (!body) return source;

  const at = source.lastIndexOf(body);

  return at >= 0 ? source.slice(0, at) : source;
}

function collapseHeader(source: string): string {
  return source
    .replace(/\r\n/g, "\n")
    .replace(/;\s*$/, "")
    .trim()
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

/** Одна строка заголовка как в исходнике. Тело срезается, `PathLike` не раскрывается. */
export function headerLine(node: TsNode): string | undefined {
  const line = collapseHeader(
    withoutTrailingBody(node.getText(), declarationBodyText(node)),
  );

  return line || undefined;
}

function nodeNameText(node: TsNode): string | undefined {
  if (!("name" in node) || node.name == null) return undefined;

  const text = (node.name as { text?: unknown }).text;

  return typeof text === "string" && text.length > 0 ? text : undefined;
}

export function exportName(node: TsNode, symbol: Symbol): string | undefined {
  if (node.kind === SyntaxKind.SourceFile) return "*";

  const fromNode = nodeNameText(node);

  if (fromNode && fromNode !== "default") return fromNode;

  if (symbol.name && !symbol.name.startsWith("__")) return symbol.name;

  return undefined;
}
