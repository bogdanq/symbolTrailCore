/** Строка для человека. `FILEGRAPH_LOG=json` — одна JSON-строка. */
import { logOutput } from "./output.ts";

export function logEvent(
  name: string,
  data?: Record<string, string | number>,
): void {
  if (process.env.FILEGRAPH_LOG === "json") {
    logOutput(
      JSON.stringify(data ? { event: name, ...data } : { event: name }),
    );

    return;
  }

  if (!data) {
    logOutput(name);

    return;
  }

  const bits = Object.entries(data);

  if (bits.length === 1 && bits[0] && bits[0][0] === name) {
    logOutput(`${name} ${bits[0][1]}`);

    return;
  }

  logOutput([name, ...bits.map(([key, value]) => `${key} ${value}`)].join(" "));
}
