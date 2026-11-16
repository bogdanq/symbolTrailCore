/** Распространение исходных binding по реэкспортам; null сохраняет неоднозначность. */
import * as path from "node:path";
import type { ExportDraft } from "../lang/javascript/export-draft.ts";
import type { ExportSite, Node, ResolveFn } from "./types.ts";

type ExportTarget = { site: ExportSite; identity: string };

type ExportAlias = { state: ExportState; name: string; line: number };

type ExportState = {
  node: Node;
  explicit: Set<string>;
  names: Set<string>;
  targets: Map<string, ExportTarget | null>;
  stars: Set<ExportState>;
  aliases: Map<string, ExportAlias[]>;
};

type ExportUpdate = { state: ExportState; name: string };

function declarationTarget(site: ExportSite): ExportTarget {
  return {
    site,
    identity: JSON.stringify([
      site.file,
      site.offset == null ? "line" : "offset",
      site.offset ?? site.line,
    ]),
  };
}

function namespaceTarget(file: string): ExportTarget {
  return {
    site: { file, line: 1 },
    identity: JSON.stringify([file, "namespace"]),
  };
}

class ExportResolution {
  private readonly states = new Map<string, ExportState>();
  private readonly pending: ExportUpdate[] = [];

  constructor(fileMap: Record<string, Node>) {
    for (const node of Object.values(fileMap)) {
      this.states.set(node.id, {
        node,
        explicit: new Set(),
        names: new Set(),
        targets: new Map(),
        stars: new Set(),
        aliases: new Map(),
      });
    }
  }

  private add(
    state: ExportState,
    name: string,
    target: ExportTarget | null,
  ): void {
    const previous = state.targets.get(name);

    if (previous === null) return;

    if (previous !== undefined) {
      if (target?.identity === previous.identity) return;

      target = null;
    }

    state.targets.set(name, target);
    this.pending.push({ state, name });
  }

  private alias(
    target: ExportState,
    imported: string,
    state: ExportState,
    name: string,
    line: number,
  ): void {
    const aliases = target.aliases.get(imported) ?? [];

    aliases.push({ state, name, line });
    target.aliases.set(imported, aliases);
  }

  private prepare(
    state: ExportState,
    draft: ExportDraft,
    resolve: ResolveFn,
  ): void {
    const bindings = new Map(
      draft.bindings.map((binding) => [binding.local, binding]),
    );

    const forwarded = new Set<string>();
    const sources = new Map<string, ExportState | undefined>();
    const directory = path.dirname(state.node.absPath);

    const sourceState = (source: string): ExportState | undefined => {
      if (!sources.has(source)) {
        const target = resolve(
          directory,
          source,
          state.node.absPath,
        );

        sources.set(source, target ? this.states.get(target) : undefined);
      }

      return sources.get(source);
    };

    for (const spec of draft.named) {
      state.explicit.add(spec.exported);
      const binding = bindings.get(spec.local);

      if (!binding) continue;

      const target = sourceState(binding.source);

      if (!target) continue;

      forwarded.add(spec.exported);

      if (binding.importedName === "*") {
        this.add(
          state,
          spec.exported,
          namespaceTarget(target.node.id),
        );
      }

      else {
        this.alias(
          target,
          binding.importedName,
          state,
          spec.exported,
          spec.line,
        );
      }
    }

    for (const [name, target] of Object.entries(draft.local)) {
      state.explicit.add(name);

      if (!forwarded.has(name))
        this.add(
          state,
          name,
          declarationTarget(target),
        );
    }

    for (const clause of draft.from) {
      if (clause.namespace) state.explicit.add(clause.namespace.name);

      for (const spec of clause.specs) state.explicit.add(spec.exported);

      const target = sourceState(clause.source);

      if (!target) continue;

      if (clause.namespace) {
        this.add(
          state,
          clause.namespace.name,
          namespaceTarget(target.node.id),
        );
      }

      else if (clause.star) target.stars.add(state);

      else {
        for (const spec of clause.specs) {
          this.alias(
            target,
            spec.imported,
            state,
            spec.exported,
            spec.line,
          );
        }
      }
    }
  }

  private prepareMissingTargets(): void {
    const names: ExportUpdate[] = [];

    for (const state of this.states.values()) {
      state.names = new Set(state.explicit);

      for (const name of state.names) names.push({ state, name });
    }

    for (let index = 0; index < names.length; index++) {
      const { state, name } = names[index]!;

      if (name === "default") continue;

      for (const consumer of state.stars) {
        if (consumer.names.has(name)) continue;

        consumer.names.add(name);
        names.push({ state: consumer, name });
      }
    }

    // Сохраняем адрес явно объявленного реэкспорта из непрозрачного модуля
    // (например, CommonJS), не выдавая его за точное объявление с offset.
    for (const state of this.states.values()) {
      for (const [name, aliases] of state.aliases) {
        if (state.names.has(name)) continue;

        for (const alias of aliases) {
          this.add(
            alias.state,
            alias.name,
            {
              site: { file: state.node.id, line: alias.line },
              identity: JSON.stringify([state.node.id, "binding", name]),
            },
          );
        }
      }
    }
  }

  run(drafts: Map<string, ExportDraft>, resolve: ResolveFn): void {
    for (const [file, state] of this.states) {
      const draft = drafts.get(file);

      if (draft)
        this.prepare(
          state,
          draft,
          resolve,
        );

      else {
        for (const [name, target] of Object.entries(state.node.exports)) {
          state.explicit.add(name);

          this.add(
            state,
            name,
            declarationTarget(target),
          );
        }
      }
    }

    this.prepareMissingTargets();

    // Имя меняется не более двух раз: отсутствует → одна цель → неоднозначность.
    for (let index = 0; index < this.pending.length; index++) {
      const { state, name } = this.pending[index]!;
      const target = state.targets.get(name);

      if (target === undefined) continue;

      if (name !== "default") {
        for (const consumer of state.stars) {
          if (!consumer.explicit.has(name))
            this.add(
              consumer,
              name,
              target,
            );
        }
      }

      for (const alias of state.aliases.get(name) ?? []) {
        this.add(
          alias.state,
          alias.name,
          target,
        );
      }
    }

    for (const state of this.states.values()) {
      state.node.exports = Object.fromEntries(
        [...state.targets]
          .filter((entry): entry is [string, ExportTarget] => entry[1] !== null)
          .map(([name, target]) => [name, target.site]),
      );
    }
  }
}

export function resolveExportDrafts(
  fileMap: Record<string, Node>,
  drafts: Map<string, ExportDraft>,
  resolve: ResolveFn,
): void {
  new ExportResolution(fileMap).run(drafts, resolve);
}
