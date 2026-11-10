/** Очередь хранит адрес файла и оценку нагрузки, без копий его фактов. */
import type { SemanticJob } from "./protocol.ts";

export type SemanticIdentity = Pick<
  SemanticJob,
  "seq" | "name" | "fileId" | "owner"
>;

export type SemanticDescriptor = SemanticIdentity & {
  weight: number;
  payloadBytes: number;
};

export type SemanticTask = SemanticJob | SemanticDescriptor;

export function materializeTask(
  task: SemanticTask,
  materialize?: (task: SemanticTask) => SemanticJob,
): SemanticJob {
  if (materialize) return materialize(task);

  if ("facts" in task) return task;

  throw new Error(
    `Semantic descriptor requires a payload: ${task.name}/${task.fileId}`,
  );
}
