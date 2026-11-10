/** Недоступный исходник отличается от контекста, который можно дочитать хвостом. */
import type { SourceOptions } from "../shared/source.ts";

type Omission = NonNullable<SourceOptions["omitted"]>;
type Missing = Parameters<Omission>[0];
type Reason = Parameters<Omission>[1];

export function reviewOmissions() {
  const ranges = new Set<string>();
  const files = new Set<string>();
  const reasons = new Set<Reason>();

  return {
    add(target: Missing, reason: Reason): void {
      ranges.add(
        JSON.stringify([target.repo, target.file, target.start, target.end]),
      );

      files.add(JSON.stringify([target.repo, target.file]));
      reasons.add(reason);
    },
    summary(): string[] {
      if (!ranges.size) return [];

      return [
        `context omitted · ranges ${ranges.size} · files ${files.size} · reasons ${[...reasons].sort().join("/")}; read code at indexed usage and parent ranges`,
      ];
    },
  };
}
