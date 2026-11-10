export type CacheRead<Value> = { hit: true; value: Value } | { hit: false };

export type NamespaceStorage<Value> = {
  get: (key: string, now?: number) => CacheRead<Value>;
  set: (key: string, value: Value, now?: number) => void;
  clear: () => void;
  age: (prefix: string, at: number) => void;
  revision: () => number;
  stats: () => { entries: number; bytes: number; hits: number; misses: number };
};

type PendingLoad<Value> = { revision: number; value: Promise<Value> };

/** Тип записи и её зависимости задаёт пространство, хранение и вытеснение общие. */
export class CacheNamespace<Value> {
  private readonly pending = new Map<
    string,
    Map<object | undefined, PendingLoad<Value>>
  >();

  constructor(private readonly storage: NamespaceStorage<Value>) {}

  get(key: string, now?: number): CacheRead<Value> {
    return this.storage.get(key, now);
  }

  set(key: string, value: Value, now?: number): void {
    this.pending.delete(key);

    this.storage.set(
      key,
      value,
      now,
    );
  }

  load(key: string, build: () => Value, now?: number): Value {
    const found = this.get(key, now);

    if (found.hit) return found.value;

    const revision = this.storage.revision();
    const value = build();

    if (revision === this.storage.revision()) {
      this.set(
        key,
        value,
        now,
      );
    }

    return value;
  }

  async loadAsync(
    key: string,
    build: () => Promise<Value>,
    now?: number,
    scope?: object,
  ): Promise<Value> {
    const found = this.get(key, now);

    if (found.hit) return found.value;

    const group =
      this.pending.get(key) ??
      new Map<object | undefined, PendingLoad<Value>>();

    const existing = group.get(scope);
    const revision = this.storage.revision();

    if (existing?.revision === revision) return existing.value;

    const pending = Promise.resolve().then(async () => {
      const value = await build();

      if (
        revision === this.storage.revision() &&
        this.pending.get(key)?.get(scope)?.value === pending
      ) {
        this.storage.set(
          key,
          value,
          now,
        );
      }

      return value;
    });

    group.set(scope, { revision, value: pending });
    this.pending.set(key, group);

    try {
      return await pending;
    }

    finally {
      if (group.get(scope)?.value === pending) group.delete(scope);

      if (!group.size && this.pending.get(key) === group)
        this.pending.delete(key);
    }
  }

  clear(): void {
    this.pending.clear();
    this.storage.clear();
  }

  age(prefix: string, at: number): void {
    this.storage.age(prefix, at);
  }

  stats() {
    return this.storage.stats();
  }
}
