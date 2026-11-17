/** Дескриптор получает ссылки на изменяемое тело только при передаче исполнителю. */
import type { PreparedFactsMaps } from "../../../fact-graph/builder/prepare.ts";
import { forgetPayloadSize } from "../../transport/payload-size-cache.ts";
import type { selectJobLibraries } from "../job-libraries.ts";
import type { SemanticJob } from "../protocol.ts";
import type { SemanticTask } from "../task.ts";

export type JobLibraries = Map<number, ReturnType<typeof selectJobLibraries>>;

export function createMaterializer(
  prepared: PreparedFactsMaps,
  libraries: JobLibraries,
) {
  return (task: SemanticTask): SemanticJob => {
    const group = prepared.catalog[task.name]?.[task.fileId];

    if (!group)
      throw new Error(
        `Missing semantic file payload: ${task.name}/${task.fileId}`,
      );

    const selected = libraries.get(task.seq);

    if (!selected)
      throw new Error(`Unknown semantic task sequence: ${task.seq}`);

    const { libs, libRemap } = selected;
    const scopes = prepared.scopesBySnap.get(task.name)?.get(task.fileId);
    forgetPayloadSize(group.facts);
    forgetPayloadSize(scopes);

    return {
      seq: task.seq,
      name: task.name,
      fileId: task.fileId,
      ...(task.owner ? { owner: task.owner } : {}),
      facts: group.facts,
      imports:
        prepared.importedBySnap.get(task.name)?.get(task.fileId) ?? new Map(),
      libs,
      libRemap,
      resultPatch: true,
      scopes,
    };
  };
}
