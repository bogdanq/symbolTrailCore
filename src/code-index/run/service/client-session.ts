import { requestCancellation } from "./cancellation.ts";
import { randomUUID } from "node:crypto";
import { closePersistentTscSessions } from "../../fact-graph/semantic/persistent-session.ts";
import type { IndexCoordinator, IndexSubscription } from "./coordinator.ts";
import type { SourceRegistry } from "./sources.ts";
import type { IndexRequest, IndexServiceEvent } from "./types.ts";
import type { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import type { ParsePoolOwner } from "../parse/pool-owner.ts";
import { startIndexResourceProfile } from "./resource-profile.ts";

export type ClientOptions = {
  retainWarm?: boolean;
  signal?: AbortSignal;
  onEvent?: (event: IndexServiceEvent) => void;
};

type ClientResources = {
  coordinator: IndexCoordinator;
  sources: SourceRegistry;
  warm: WarmSemanticPool;
  parse: ParsePoolOwner;
  stdout: (text: string) => unknown;
  stderr: (text: string) => unknown;
};

export class IndexServiceClient {
  private readonly pending = new Set<Promise<IndexSubscription>>();
  private closed = false;

  constructor(private readonly resources: ClientResources) {}

  private reportProfile(
    resources: ReturnType<typeof startIndexResourceProfile>,
    client: ClientOptions,
  ): void {
    if (!resources) return;

    const text = `profile service ${JSON.stringify(resources.finish())}\n`;
    const event = { type: "output", stream: "stdout", text } as const;

    if (client.onEvent) client.onEvent(event);

    else this.resources.stdout(text);
  }

  async index(
    request: IndexRequest,
    client: ClientOptions = {},
  ): Promise<void> {
    if (this.closed) throw new Error("Index command is closed");

    client.signal?.throwIfAborted();
    const resources = startIndexResourceProfile();
    let handle: IndexSubscription | undefined;
    let abort: (() => void) | undefined;

    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => {
        handle?.cancel();

        reject(requestCancellation());
      };

      client.signal?.addEventListener(
        "abort",
        abort,
        { once: true },
      );
    });

    const submission = this.resources.coordinator.submit(
      request,
      randomUUID(),
      (event) => {
        client.onEvent?.(event);

        if (!client.onEvent && event.type === "output") {
          if (event.stream === "stdout") this.resources.stdout(event.text);

          else this.resources.stderr(event.text);
        }
      },
    );

    this.pending.add(submission);

    const work = submission.then(async (selected) => {
      handle = selected;

      if (this.closed || client.signal?.aborted) handle.cancel();

      await handle.done;
    });

    try {
      await Promise.race([work, cancelled]);
    }

    finally {
      if (abort) client.signal?.removeEventListener("abort", abort);

      this.reportProfile(resources, client);

      void submission
        .finally(() => this.pending.delete(submission))
        .catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    this.closed = true;

    try {
      await this.resources.coordinator.close();
      await Promise.allSettled([...this.pending]);
    }

    finally {
      try {
        await this.resources.warm.close();
        closePersistentTscSessions();
      }

      finally {
        try {
          await this.resources.parse.close();
        }

        finally {
          this.resources.sources.clear();
        }
      }
    }
  }

  stats = () => ({
    ...this.resources.coordinator.stats(),
    sources: this.resources.sources.stats,
    warm: this.resources.warm.stats,
  });
}
