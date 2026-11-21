/** Восстановление только тех переменных, которые принадлежат сценарию. */
export function captureEnvironment(names: readonly string[]): () => void {
  const previous = new Map(names.map((name) => [name, process.env[name]]));

  return () => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }
  };
}
