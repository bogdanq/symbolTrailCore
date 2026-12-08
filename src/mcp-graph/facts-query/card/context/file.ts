/** Объявления файла с переходами к найденным потребителям экспортов. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { columnOf, formatLine, oneLine } from "../shared/index.ts";
import type { ContextArgs } from "./args.ts";
import { declarationEnd, declarationSignature } from "../shared/source.ts";
import { selectCardPage } from "../shared/continuation.ts";
import { loadFileModel } from "./file-model.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { contextFileTemplate } from "./template.ts";
import { formatCardCall } from "../../../card-call.ts";

type FileModel = Exclude<ReturnType<typeof loadFileModel>, { error: string }>;

export function fileCard(src: QuerySource, args: ContextArgs): string {
  const model = cachedModel(
    src,
    "context",
    { file: args.file, repo: args.repo },
    () => loadFileModel(src, args),
  );

  if ("error" in model) return model.error;

  const page = selectCardPage(
    src,
    "context",
    args,
    model.decls.map((fact) => ({
      ...fact,
      file: model.fileId,
      repo: model.repo,
    })),
    Infinity,
    "declarations",
  );

  return renderCardTemplate(contextFileTemplate, {
    file: model.fileId,
    repo: model.repo,
    total: model.decls.length,
    summary: page.summary,
    declarations: declarationLines(
      src,
      model,
      page.sites,
    ),
    tail: page.tail,
  });
}

function declarationLines(
  src: QuerySource,
  model: FileModel,
  declarations: readonly Fact[],
): string[] {
  const names = new Map<string, number>();

  for (const d of model.decls) names.set(d.name, (names.get(d.name) ?? 0) + 1);

  const lines: string[] = [];

  for (const d of declarations) {
    const row = { file: model.fileId, fact: d, repo: model.repo };
    const sig = oneLine(declarationSignature(src, row) || d.declKind || d.role);

    const extra =
      d.symbol && model.fanIn.has(d.symbol)
        ? ` fanIn=${model.fanIn.get(d.symbol) ?? 0} testCall=${model.testCall.get(d.symbol) ?? 0}`
        : "";

    const loc = formatLine(
      d.line,
      columnOf(src, {
        file: model.fileId,
        line: d.line,
        name: d.name,
        repo: model.repo,
      }),
      declarationEnd(src, row),
    );

    lines.push(` ${loc} ${d.name} ${sig}${extra}`);

    if (d.symbol && (model.consumers.get(d.symbol) ?? 0) > 0) {
      const symbol = (names.get(d.name) ?? 0) > 1 ? d.symbol : d.name;

      lines.push(
        `  open ${formatCardCall("context", {
          file: model.fileId,
          symbol,
          line: symbol === "anonymous" ? d.line : undefined,
          repo: model.repo,
          direction: "incoming",
        })}`,
      );
    }
  }

  return lines;
}
