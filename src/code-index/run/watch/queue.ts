const DEBOUNCE_MS = 5000;
const RETRY_MS = 2000;

/** Объединяет сохранения; сохраняет неудачные задания и события во время сборки. */
export function createBuildQueue(
  build: (changes: readonly string[]) => Promise<void>,
  onError: (error: unknown) => void,
  timing: { debounceMs?: number; retryMs?: number } = {},
) {
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let stopped = false;
  let retry = false;

  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  function flush() {
    clearTimeout(timer);
    timer = undefined;

    if (stopped || running || pending.size === 0) return;

    const changes = [...pending];
    pending.clear();
    retry = false;
    running = Promise.resolve()
      .then(() => build(changes))
      .catch((error: unknown) => {
        for (const change of changes) pending.add(change);

        retry = true;
        onError(error);
      })
      .finally(() => {
        running = undefined;

        if (!stopped && pending.size > 0) {
          schedule(
            retry ? (timing.retryMs ?? RETRY_MS) : (timing.debounceMs ?? DEBOUNCE_MS),
          );
        }
      });
  }

  return {
    add(change: string) {
      if (stopped) return;

      pending.add(change);

      if (!running) schedule(timing.debounceMs ?? DEBOUNCE_MS);
    },
    flush,
    async close() {
      stopped = true;
      clearTimeout(timer);
      pending.clear();
      await running;
    },
  };
}
