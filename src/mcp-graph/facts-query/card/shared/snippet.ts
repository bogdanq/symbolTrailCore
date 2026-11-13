/** Сниппеты и подписи родителей с учётом уже показанного исходника. */
import { sourceLinesAt } from "../../../snippet.ts";
import { absOf } from "../../../point.ts";
import { asIndex } from "../../../load.ts";
import { attachSnippetsIndex, graphForRow } from "../../shared.ts";
import {
  rememberSourceSnippet,
  type SnippetLine,
} from "../../../source-delivery/snippets.ts";
import type { FactSite, QuerySource } from "../../../types.ts";
import {
  callSiteView,
  columnOf,
  formatLine,
  type CallSiteRow,
} from "./column.ts";
import {
  declarationEnd,
  declarationSignature,
  parentDeclaration,
  sourceCovered,
} from "./source.ts";

function balanceReader() {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];
  let quote: "'" | '"' | "`" | undefined;

  return (text: string): boolean => {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;

      if (ch === "\\") {
        i++;
        continue;
      }

      if (quote) {
        if (ch === quote) quote = undefined;

        continue;
      }

      if (ch === "'" || ch === '"' || ch === "`") {
        quote = ch;
        continue;
      }

      if (ch in pairs) stack.push(ch);

      else if (ch === ")" || ch === "}" || ch === "]") {
        const open = stack[stack.length - 1];

        if (open && pairs[open] === ch) stack.pop();
      }
    }

    return stack.length === 0;
  };
}

function sourceLines(
  src: QuerySource,
  file: string,
  repo?: string,
): string[] | undefined {
  const graph = graphForRow(asIndex(src), { file, repo });

  return sourceLinesAt(absOf(graph.fileMap, file));
}

/** Диапазон вызова выбирает строку имени; сниппет читается из текущего файла. */
export function cardSnippet(
  src: QuerySource,
  site: Pick<FactSite, "file" | "line" | "snippet" | "repo"> &
    Partial<CallSiteRow>,
): string | undefined {
  const call = site.name
    ? callSiteView(src, { ...site, name: site.name })
    : undefined;

  const line = call?.line ?? site.line;

  if (sourceCovered({ ...site, line })) return undefined;

  const lines =
    call != null
      ? sourceLines(
          src,
          site.file,
          site.repo,
        )
      : undefined;

  return expandSnippet(src, {
    ...site,
    line,
    snippet:
      call != null
        ? line != null
          ? lines?.[line - 1]
          : undefined
        : site.snippet,
  });
}

/** Незакрытый сниппет дочитывается до завершения; размером ответа управляет доставка. */
export function expandSnippet(
  src: QuerySource,
  site: Pick<FactSite, "file" | "line" | "snippet" | "repo">,
): string | undefined {
  const first = site.snippet?.trim();

  if (!first) return undefined;

  const balanced = balanceReader();

  const physical: SnippetLine[] =
    site.line != null ? [{ line: site.line, text: first }] : [];

  const finish = () => {
    rememberSourceSnippet(
      src,
      site,
      physical,
    );

    return physical.length
      ? physical.map((line) => line.text).join(" ")
      : first;
  };

  if (balanced(first)) return finish();

  const lines =
    site.line != null
      ? sourceLines(
          src,
          site.file,
          site.repo,
        )
      : undefined;

  if (!lines) return finish();

  for (let i = site.line ?? lines.length; i < lines.length; i++) {
    const next = lines[i]?.trim();

    if (next) physical.push({ line: i + 1, text: next });

    if (balanced(next ?? "")) return finish();
  }

  return finish();
}

function symbolName(symbol: string): string {
  const parts = symbol.split("/");

  return parts.length >= 2 ? (parts[parts.length - 2] ?? symbol) : symbol;
}

/** Родитель строкой как имя:строка decl. Нет строки — голое имя. */
export function parentLabel(
  src: QuerySource,
  site: FactSite,
  withSignature = true,
): string | undefined {
  if (site.parent) {
    const hit = parentDeclaration(src, site);

    if (hit) {
      const column = columnOf(src, {
        file: hit.file,
        line: hit.fact.line,
        name: hit.fact.name,
        repo: hit.repo,
      });

      const end = declarationEnd(src, hit);

      const signature =
        withSignature &&
        end != null &&
        !sourceCovered({ ...hit, line: hit.fact.line })
          ? declarationSignature(src, hit)
          : "";

      return `${hit.fact.name}:${formatLine(
        hit.fact.line,
        column,
        end,
      )}${signature ? ` ${signature}` : ""}`;
    }

    if (site.inFunction) return site.inFunction;

    return symbolName(site.parent);
  }

  return site.inFunction;
}

/** Копия страницы со свежей строкой файла. Кэш модели сниппет не отдаёт как текст ответа. */

export function pageSnippets<T extends { file: string; snippet?: string }>(
  src: QuerySource,
  rows: readonly T[],
): T[] {
  const copy = rows.map((row) => {
    const next = { ...row };
    delete next.snippet;

    return next;
  });

  attachSnippetsIndex(
    src,
    copy,
    ["snippet"],
  );

  return copy;
}

/** Свежий сниппет одного места с общей проверкой покрытия исходниками карточки. */
export function freshCardSnippet(
  src: QuerySource,
  site: Parameters<typeof cardSnippet>[1],
): string | undefined {
  return cardSnippet(src, pageSnippets(src, [site])[0]!);
}
