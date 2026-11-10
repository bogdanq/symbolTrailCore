const SEP = "\0";

type Edge = {
  from: string;
  to: string;
};

type Frame = {
  id: string;
  next: number;
};

function touch(
  id: string,
  seen: Set<string>,
  nodes: string[],
  outgoing: Map<string, string[]>,
  incoming: Map<string, string[]>,
): void {
  if (seen.has(id)) {
    return;
  }

  seen.add(id);
  nodes.push(id);
  outgoing.set(id, []);
  incoming.set(id, []);
}

function finishOrder(
  nodes: readonly string[],
  adjacent: ReadonlyMap<string, readonly string[]>,
): string[] {
  const visited = new Set<string>();
  const order: string[] = [];

  for (const start of nodes) {
    if (visited.has(start)) {
      continue;
    }

    const stack: Frame[] = [{ id: start, next: 0 }];
    visited.add(start);

    while (stack.length > 0) {
      const frame = stack[stack.length - 1];

      if (frame === undefined) {
        break;
      }

      const links = adjacent.get(frame.id) ?? [];

      if (frame.next < links.length) {
        const next = links[frame.next];
        frame.next += 1;

        if (next !== undefined && !visited.has(next)) {
          visited.add(next);
          stack.push({ id: next, next: 0 });
        }

        continue;
      }

      order.push(frame.id);
      stack.pop();
    }
  }

  return order;
}

function paint(
  start: string,
  id: number,
  adjacent: ReadonlyMap<string, readonly string[]>,
  component: Map<string, number>,
): number {
  const stack = [start];
  component.set(start, id);
  let size = 0;

  while (stack.length > 0) {
    const current = stack.pop();

    if (current === undefined) {
      continue;
    }

    size += 1;

    for (const next of adjacent.get(current) ?? []) {
      if (component.has(next)) {
        continue;
      }

      component.set(next, id);
      stack.push(next);
    }
  }

  return size;
}

type CycleScan = {
  keys: Set<string>;
  count: number;
  groups: string[][];
};

function scanCycles(edges: readonly Edge[]): CycleScan {
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const nodes: string[] = [];
  const seen = new Set<string>();

  for (const edge of edges) {
    touch(edge.from, seen, nodes, outgoing, incoming);
    touch(edge.to, seen, nodes, outgoing, incoming);
    outgoing.get(edge.from)?.push(edge.to);
    incoming.get(edge.to)?.push(edge.from);
  }

  const order = finishOrder(nodes, outgoing);
  const component = new Map<string, number>();
  const sizes: number[] = [];
  let comp = 0;

  for (let index = order.length - 1; index >= 0; index -= 1) {
    const start = order[index];

    if (start === undefined || component.has(start)) {
      continue;
    }

    sizes.push(paint(start, comp, incoming, component));
    comp += 1;
  }

  const selfLoop = new Set<string>();

  for (const edge of edges) {
    if (edge.from === edge.to) {
      selfLoop.add(edge.from);
    }
  }

  const cyclic = new Set<number>();

  for (const [id, cid] of component) {
    if ((sizes[cid] ?? 0) > 1 || selfLoop.has(id)) {
      cyclic.add(cid);
    }
  }

  const keys = new Set<string>();

  for (const edge of edges) {
    const left = component.get(edge.from);
    const right = component.get(edge.to);
    const same = left !== undefined && left === right && cyclic.has(left);

    if (same) {
      keys.add(edge.from + SEP + edge.to);
    }
  }

  const grouped = new Map<number, string[]>();

  for (const [id, cid] of component) {
    if (!cyclic.has(cid)) {
      continue;
    }

    const list = grouped.get(cid) ?? [];
    list.push(id);
    grouped.set(cid, list);
  }

  return { keys, count: cyclic.size, groups: [...grouped.values()] };
}

export function cycleEdgeKeys(edges: readonly Edge[]): Set<string> {
  return scanCycles(edges).keys;
}

/** Число циклических SCC. Два файла A⇄B — один цикл, не два ребра. */
export function cycleComponentCount(edges: readonly Edge[]): number {
  return scanCycles(edges).count;
}

/** Узлы каждого циклического SCC. */
export function cycleComponentGroups(edges: readonly Edge[]): string[][] {
  return scanCycles(edges).groups;
}
