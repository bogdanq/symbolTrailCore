type Adjacency = ReadonlyMap<string, readonly string[]>;

type TraversalFrame = {
  node: string;
  nextNeighbor: number;
};

function finishingOrder(
  nodes: Iterable<string>,
  adjacency: Adjacency,
): string[] {
  const seen = new Set<string>();
  const order: string[] = [];

  for (const node of nodes) {
    if (seen.has(node)) continue;

    seen.add(node);

    const stack: TraversalFrame[] = [{ node, nextNeighbor: 0 }];

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      const neighbors = adjacency.get(frame.node) ?? [];

      if (frame.nextNeighbor === neighbors.length) {
        order.push(frame.node);
        stack.pop();

        continue;
      }

      const neighbor = neighbors[frame.nextNeighbor++]!;

      if (seen.has(neighbor)) continue;

      seen.add(neighbor);
      stack.push({ node: neighbor, nextNeighbor: 0 });
    }
  }

  return order;
}

/** Компоненты сильной связности без рекурсии, за O(V + E) времени и O(V) дополнительной памяти. */
export function stronglyConnectedComponents(
  nodes: Iterable<string>,
  adjacency: Adjacency,
  reverseAdjacency: Adjacency,
): Map<string, number> {
  const order = finishingOrder(nodes, adjacency);
  const components = new Map<string, number>();
  let componentId = 0;

  for (let i = order.length - 1; i >= 0; i--) {
    const node = order[i]!;

    if (components.has(node)) continue;

    components.set(node, componentId);

    const stack = [node];

    while (stack.length > 0) {
      const current = stack.pop()!;

      for (const neighbor of reverseAdjacency.get(current) ?? []) {
        if (components.has(neighbor)) continue;

        components.set(neighbor, componentId);
        stack.push(neighbor);
      }
    }

    componentId++;
  }

  return components;
}
