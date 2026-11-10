import type { ResolveProfile } from "./profile.ts";
import type { SemanticResponse } from "./protocol.ts";

export class PoolProfile {
  private readonly roots: Map<string, ResolveProfile["rootContexts"][number]>;

  private readonly memory = new Map<
    string,
    NonNullable<ResolveProfile["workerMemory"]>[number]
  >();

  constructor(private readonly profile: ResolveProfile) {
    this.roots = new Map(profile.rootContexts.map((root) => [root.name, root]));
  }

  private observeMemory(message: SemanticResponse, pid?: number): void {
    if (message.usage) {
      const usage = message.usage;
      const key = `${pid ?? process.pid}:${usage.threadId ?? 0}`;
      let worker = this.memory.get(key);

      if (!worker) {
        worker = {
          pid,
          threadId: usage.threadId,
          owners: [],
          peakHeapBytes: 0,
          peakExternalBytes: 0,
          peakProgramCount: 0,
          peakSourceFileCount: 0,
          peakSourceBytes: 0,
          peakConfiguredRootCount: 0,
        };

        this.memory.set(key, worker);
        (this.profile.workerMemory ??= []).push(worker);
      }

      if (usage.root && !worker.owners.includes(usage.root))
        worker.owners.push(usage.root);

      worker.peakHeapBytes = Math.max(worker.peakHeapBytes, usage.heapBytes);

      worker.peakExternalBytes = Math.max(
        worker.peakExternalBytes,
        usage.externalBytes,
      );

      worker.peakProgramCount = Math.max(
        worker.peakProgramCount,
        usage.liveProgramCount ?? 0,
      );

      worker.peakSourceFileCount = Math.max(
        worker.peakSourceFileCount,
        usage.sourceFileCount ?? 0,
      );

      worker.peakSourceBytes = Math.max(
        worker.peakSourceBytes,
        usage.sourceBytes ?? 0,
      );

      worker.peakConfiguredRootCount = Math.max(
        worker.peakConfiguredRootCount,
        usage.configuredRootCount ?? 0,
      );
    }
  }

  observe(message: SemanticResponse, pid?: number): void {
    this.observeMemory(message, pid);

    if (message.type === "context") {
      let root = this.roots.get(message.name);

      if (!root) {
        root = { name: message.name, opens: 0, closes: 0 };
        this.roots.set(message.name, root);
        this.profile.rootContexts.push(root);
      }

      if (message.phase === "open") {
        root.opens += 1;
        this.profile.rootContextOpens += 1;
      }

      else {
        root.closes += 1;
        this.profile.rootContextCloses += 1;
      }
    }

    else if (message.type === "native-session") {
      this.profile.nativeSessionCount += 1;
      this.profile.nativeSessionInitMs += message.milliseconds;

      this.profile.nativeSessions.push({
        name: message.name,
        pid,
        milliseconds: message.milliseconds,
      });
    }
  }
}
