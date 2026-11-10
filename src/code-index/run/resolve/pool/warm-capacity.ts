import { MemoryAdmissionError } from "./errors.ts";
import { WORKER_BASE_BYTES, projectReservation } from "./warm-memory.ts";
import type { PoolExecution } from "./types.ts";
import { WarmSlot } from "./warm-slot.ts";
import { WarmPoolState } from "./warm-state.ts";

export const WARM_POOL_IDLE_MS = 30_000;

export class WarmPoolCapacity {
  constructor(private readonly state: WarmPoolState) {}

  async acquire(task: PoolExecution, leased: WarmSlot[]): Promise<void> {
    this.state.assertOpen();
    this.state.removeDead();
    const roots = new Set(task.jobs.map((job) => job.owner ?? job.name));

    const candidates = [...this.state.slots]
      .filter((slot) => !slot.busy)
      .sort(
        (left, right) =>
          Number(roots.has(right.root ?? "")) -
            Number(roots.has(left.root ?? "")) ||
          right.lastUsed - left.lastUsed,
      );

    const count = Math.min(task.queue.workerCount, this.state.options.jobs);

    const reservation = projectReservation(
      task,
      this.state.telemetry.projectCosts,
    );

    for (let index = 0; index < count; index += 1) {
      let slot = candidates.shift();
      let retained = slot ? this.state.committedBytes(slot) : 0;

      try {
        await this.makeRoom(
          reservation,
          new Set([...leased, ...(slot ? [slot] : [])]),
        );
      }

      catch (error) {
        if (!(error instanceof MemoryAdmissionError)) throw error;

        if (slot && leased.length === 0) {
          await this.evict(slot);
          slot = undefined;
          retained = 0;
          await this.makeRoom(reservation, new Set(leased));
        }

        else if (leased.length > 0) break;

        else throw error;
      }

      this.state.assertOpen();

      if (!slot || slot.dead || !this.state.slots.has(slot)) {
        slot = this.createSlot(count);
        this.state.created += 1;
      }

      else this.state.reused += 1;

      slot.reserved = retained + reservation;
      slot.busy = true;
      leased.push(slot);
      this.state.recordPeak();
    }
  }

  private createSlot(count: number): WarmSlot {
    const heap = Math.max(
      WORKER_BASE_BYTES,
      Math.floor(
        ((this.state.options.memoryBytes -
          this.state.mainBytes() -
          this.state.sharedBytes()) /
          count) *
          0.8,
      ),
    );

    const slot =
      this.state.options.createSlot?.(0, heap) ?? new WarmSlot(0, heap);

    this.state.slots.add(slot);

    return slot;
  }

  async trimRetainedMemory(): Promise<void> {
    const idle = [...this.state.slots]
      .filter((slot) => !slot.busy)
      .sort((left, right) => left.lastUsed - right.lastUsed);

    for (const slot of idle) {
      if (this.state.retainedBytes() <= this.state.retainedBudget()) break;

      await this.evict(slot);
    }
  }

  async makeRoom(
    additional: number,
    protectedSlots = new Set<WarmSlot>(),
  ): Promise<void> {
    this.state.removeDead();

    if (this.state.estimated() + additional <= this.state.options.memoryBytes)
      return;

    this.state.options.trimSources?.();
    await this.state.options.trimOtherWorkers?.();

    const idle = [...this.state.slots]
      .filter((slot) => !slot.busy && !protectedSlots.has(slot))
      .sort((left, right) => left.lastUsed - right.lastUsed);

    for (const slot of idle) {
      if (this.state.estimated() + additional <= this.state.options.memoryBytes)
        break;

      await this.evict(slot);
    }

    if (this.state.estimated() + additional > this.state.options.memoryBytes)
      throw new MemoryAdmissionError();
  }

  async evict(slot: WarmSlot, force = false): Promise<void> {
    if (!this.state.slots.has(slot)) return;

    this.state.slots.delete(slot);
    this.state.evicted += 1;

    try {
      await slot.close(force);
    }

    catch (error) {
      await slot.close(true);

      throw error;
    }
  }

  async trimIdle(all: boolean): Promise<void> {
    const now = performance.now();

    for (const slot of [...this.state.slots]) {
      if (
        !slot.busy &&
        (all ||
          now - slot.lastUsed >=
            (this.state.options.idleMs ?? WARM_POOL_IDLE_MS))
      )
        await this.evict(slot);
    }
  }
}
