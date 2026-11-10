/** Учёт живых SAB и оценок TS heap: общий буфер никогда не считается по числу потоков. */
import {
  sharedBuffers,
  type SharedFiles,
} from "../../../ts-runtime/shared-files.ts";
import type { SemanticContext } from "../protocol.ts";
import type { PoolExecution } from "./types.ts";
import type { WarmSlot } from "./warm-slot.ts";
import {
  capturedSourceBuffers,
  capturedSourceIdentity,
} from "../../input/captured-sources.ts";

export const WORKER_BASE_BYTES = 64 * 1024 * 1024;
export const PARSE_WORKER_BYTES = 16 * 1024 * 1024;

/** Телеметрия файлов не должна повторно обходить весь корпус после каждого задания. */
export class SourceMemoryAccounting {
  private snapshots = new WeakSet<SharedFiles>();
  private snapshotCount = 0;
  private scopes = new WeakSet<object>();
  private hasScope = false;
  private revision: number | undefined;
  private initialized = false;
  private bytes = 0;

  total(
    slots: Iterable<WarmSlot>,
    retained: Iterable<SharedFiles>,
    active?: SemanticContext,
    inputs: Iterable<SharedArrayBuffer> = [],
    revision?: number,
  ): number {
    const snapshots = new Set(retained);

    if (active?.sharedFiles) snapshots.add(active.sharedFiles);

    for (const slot of slots) {
      if (slot.context?.sharedFiles) snapshots.add(slot.context.sharedFiles);

      if (slot.previousContext?.sharedFiles)
        snapshots.add(slot.previousContext.sharedFiles);
    }

    const scope = capturedSourceIdentity();
    const sameScope = scope ? this.scopes.has(scope) : !this.hasScope;

    if (
      this.initialized &&
      this.revision === revision &&
      sameScope &&
      this.snapshotCount === snapshots.size &&
      [...snapshots].every((snapshot) => this.snapshots.has(snapshot))
    )
      return this.bytes;

    this.bytes = sourceBytes(
      [],
      snapshots,
      undefined,
      inputs,
    );

    this.snapshots = new WeakSet(snapshots);
    this.snapshotCount = snapshots.size;
    this.scopes = new WeakSet(scope ? [scope] : []);
    this.hasScope = scope !== undefined;
    this.revision = revision;
    this.initialized = true;

    return this.bytes;
  }
}

export function* sourceBuffers(
  slots: Iterable<WarmSlot>,
  retained: Iterable<SharedFiles>,
  active?: SemanticContext,
  inputs: Iterable<SharedArrayBuffer> = [],
): Iterable<SharedArrayBuffer> {
  yield* inputs;
  yield* capturedSourceBuffers();

  for (const snapshot of retained) yield* sharedBuffers(snapshot);

  if (active?.sharedFiles) yield* sharedBuffers(active.sharedFiles);

  for (const slot of slots) {
    if (slot.context?.sharedFiles)
      yield* sharedBuffers(slot.context.sharedFiles);

    if (slot.previousContext?.sharedFiles)
      yield* sharedBuffers(slot.previousContext.sharedFiles);
  }
}

export function sourceBytes(
  slots: Iterable<WarmSlot>,
  retained: Iterable<SharedFiles>,
  active?: SemanticContext,
  inputs: Iterable<SharedArrayBuffer> = [],
): number {
  const buffers = new Set(
    sourceBuffers(
      slots,
      retained,
      active,
      inputs,
    ),
  );

  let bytes = 0;

  for (const buffer of buffers) bytes += buffer.byteLength;

  return bytes;
}

export function projectReservation(
  task: PoolExecution,
  measured: ReadonlyMap<string, number> = new Map(),
): number {
  const roots = new Map<string, number>();
  const owners = new Map<string, Set<string>>();
  let observed = 0;

  for (const job of task.jobs) {
    const owner = job.owner ?? job.name;

    const bytes =
      "payloadBytes" in job ? job.payloadBytes : job.facts.length * 512;

    roots.set(owner, (roots.get(owner) ?? 0) + bytes);
    const projects = owners.get(job.name) ?? new Set<string>();
    projects.add(owner);
    owners.set(job.name, projects);
    observed = Math.max(observed, measured.get(owner) ?? 0);
  }

  const source = task.context.sharedFiles;

  const files = new Map(
    source?.files.map(([file, , length]) => [file, length]),
  );

  const aliases = new Map(source?.aliases);

  for (const snapshot of task.context.snapshots) {
    let bytes = 0;

    for (const file of Object.values(snapshot.fileMap)) {
      bytes += (files.get(aliases.get(file.absPath) ?? file.absPath) ?? 0) * 20;
    }

    for (const owner of owners.get(snapshot.name) ?? [])
      roots.set(owner, (roots.get(owner) ?? 0) + bytes);
  }

  let maximum = 0;

  for (const bytes of roots.values()) maximum = Math.max(maximum, bytes);

  return Math.max(WORKER_BASE_BYTES + maximum, observed);
}
