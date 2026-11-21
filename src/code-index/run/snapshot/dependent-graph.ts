/** Объединённый граф сохранённых и текущих зависимостей без доступа к БД. */
import type { Node } from "../../file-graph/types.ts";

type Consumers = Map<string, Set<string>>;

function addConsumer(
  consumers: Consumers,
  target: string,
  consumer: string,
): void {
  const group = consumers.get(target) ?? new Set<string>();
  group.add(consumer);
  consumers.set(target, group);
}

export function dependentGraph(
  stored: Iterable<{ consumer: string; target: string }>,
  repoName: string,
  fileMap?: Record<string, Node>,
): Consumers {
  const consumers: Consumers = new Map();

  for (const { consumer, target } of stored)
    addConsumer(
      consumers,
      target,
      consumer,
    );

  for (const [consumer, node] of Object.entries(fileMap ?? {})) {
    for (const edge of node.out) {
      if (edge.repo && edge.repo !== repoName) continue;

      addConsumer(
        consumers,
        edge.to,
        consumer,
      );
    }
  }

  return consumers;
}

export function walkDependents(
  consumers: Consumers,
  roots: readonly string[],
): Set<string> {
  const pending = [...roots];
  const visited = new Set(pending);

  // Список дополняется в обходе; visited ограничивает циклы и повторные посещения.
  for (const target of pending) {
    for (const consumer of consumers.get(target) ?? []) {
      if (visited.has(consumer)) continue;

      visited.add(consumer);
      pending.push(consumer);
    }
  }

  return visited;
}
