import type { SessionStatistics } from "../../../fact-graph/semantic/persistent-session.ts";
import type { SemanticResponse } from "../protocol.ts";
import type { WarmSlot } from "./warm-slot.ts";

const SESSION_COUNTERS = [
  "apisCreated",
  "apisReused",
  "astCreated",
  "astReused",
  "programsCreated",
  "programsReused",
  "invalidations",
] as const;

const MAX_MEASURED_PROJECTS = 256;

export class WarmPoolTelemetry {
  readonly projectCosts = new Map<string, number>();
  private readonly seen = new WeakMap<WarmSlot, SessionStatistics>();

  readonly totals: Record<(typeof SESSION_COUNTERS)[number], number> = {
    apisCreated: 0,
    apisReused: 0,
    astCreated: 0,
    astReused: 0,
    programsCreated: 0,
    programsReused: 0,
    invalidations: 0,
  };

  observe(slot: WarmSlot, response: SemanticResponse): void {
    const usage = response.usage;

    if (!usage) return;

    const previous = this.seen.get(slot);

    for (const key of SESSION_COUNTERS)
      this.totals[key] += usage.sessions[key] - (previous?.[key] ?? 0);

    this.seen.set(slot, usage.sessions);
    slot.usage = usage;
    slot.root = usage.root ?? slot.root;
    slot.charge = usage.heapBytes + usage.externalBytes;

    if (usage.root && (usage.liveProgramCount ?? 0) > 0) {
      const previous = this.projectCosts.get(usage.root) ?? 0;
      this.projectCosts.delete(usage.root);

      this.projectCosts.set(usage.root, Math.max(previous, slot.charge));

      if (this.projectCosts.size > MAX_MEASURED_PROJECTS) {
        const oldest = this.projectCosts.keys().next().value;

        if (oldest !== undefined) this.projectCosts.delete(oldest);
      }
    }
  }
}
