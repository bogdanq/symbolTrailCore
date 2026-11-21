import type { Job, Output } from "./types.ts";

const HISTORY_LIMIT_BYTES = 64 * 1024;
const HISTORY_LIMIT_EVENTS = 256;

export function retainOutput(job: Job, event: Output): void {
  if (event.text.length === 0) return;

  const bytes = Buffer.from(event.text);
  let start = Math.max(0, bytes.length - HISTORY_LIMIT_BYTES);

  while (start < bytes.length && ((bytes[start] ?? 0) & 0xc0) === 0x80)
    start += 1;

  const text =
    start === 0 ? event.text : bytes.subarray(start).toString("utf8");

  const retained = bytes.length - start;
  job.history.push({ event: { ...event, text }, bytes: retained });
  job.historyBytes += retained;

  while (
    job.historyBytes > HISTORY_LIMIT_BYTES ||
    job.history.length > HISTORY_LIMIT_EVENTS
  ) {
    const oldest = job.history.shift();

    if (!oldest) break;

    job.historyBytes -= oldest.bytes;
  }
}
