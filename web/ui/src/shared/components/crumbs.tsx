import { useLayoutEffect, useSyncExternalStore } from "react";

export type CrumbKind = "repo" | "file" | "folder" | "code";

export type Crumb = {
  label: string;
  to: string;
  kind?: CrumbKind;
};

let items: readonly Crumb[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): readonly Crumb[] {
  return items;
}

function write(next: readonly Crumb[]): void {
  if (items === next) return;

  items = next;

  for (const listener of listeners) {
    listener();
  }
}

export function useCrumbItems(): readonly Crumb[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function Crumbs({ items: next }: { items: readonly Crumb[] }): null {
  const signature = next
    .map((item) => `${item.kind ?? ""}\0${item.label}\0${item.to}`)
    .join("\n");

  useLayoutEffect(() => {
    write(next);
  }, [next, signature]);

  useLayoutEffect(() => {
    return () => {
      write([]);
    };
  }, []);

  return null;
}
