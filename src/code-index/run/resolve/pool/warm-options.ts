import type { SharedFiles } from "../../../ts-runtime/shared-files.ts";
import type { WarmSlot } from "./warm-slot.ts";

export type WarmPoolOptions = {
  jobs: number;
  memoryBytes: number;
  retain?: boolean;
  idleMs?: number;
  retainedSources?: () => Iterable<SharedFiles>;
  trimSources?: () => void;
  inputSources?: () => Iterable<SharedArrayBuffer>;
  inputSourceRevision?: () => number;
  retainedWorkerBytes?: () => number;
  trimOtherWorkers?: () => Promise<void>;
  createSlot?: (charge: number, heapBytes: number) => WarmSlot;
};
