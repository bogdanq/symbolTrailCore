import {
  captureIndexRequest,
  type IndexInputSnapshot,
} from "../fingerprint.ts";
import type { IndexRequest } from "../types.ts";
import type { InputCaptureOptions, InputFiles } from "../input-files.ts";
import type { SharedSourceCapture } from "../../../ts-runtime/shared-files.ts";
import type { Job } from "./types.ts";

type CaptureOptions = {
  memoryBytes: number;
  jobs: () => Iterable<Job>;
  retainedBuffers: () => Iterable<SharedArrayBuffer>;
  reuse?: (file: string, hash: string) => SharedSourceCapture | undefined;
  captureMemory?: InputCaptureOptions["captureMemory"];
};

/** Снимки строятся последовательно, чтобы каждый видел память предыдущих запросов. */
export class InputCaptures {
  private preparing = Promise.resolve();
  private readonly captured = new Set<IndexInputSnapshot>();
  private capturing: InputFiles | undefined;
  revision = 0;

  constructor(private readonly options: CaptureOptions) {}

  *buffers(): Iterable<SharedArrayBuffer> {
    for (const snapshot of this.captured) yield* snapshot.files.sharedBuffers();

    yield* this.capturing?.sharedBuffers() ?? [];
  }

  release(snapshot?: IndexInputSnapshot): void {
    if (snapshot) this.captured.delete(snapshot);

    this.revision += 1;
  }

  private reuse(file: string, hash: string): SharedSourceCapture | undefined {
    for (const job of this.options.jobs()) {
      const source = job.inputs?.files.readCaptured(file);

      if (source?.hash === hash) return source;
    }

    for (const snapshot of this.captured) {
      const source = snapshot.files.readCaptured(file);

      if (source?.hash === hash) return source;
    }

    return this.options.reuse?.(file, hash);
  }

  capture(request: IndexRequest, assertOpen: () => void) {
    const work = this.preparing.then(async () => {
      try {
        assertOpen();

        const prepared = await captureIndexRequest(request, {
          memoryBytes: this.options.memoryBytes,
          retainedBuffers: this.options.retainedBuffers,
          captureMemory: this.options.captureMemory,
          reuse: (file, hash) => this.reuse(file, hash),
          onCreated: (files) => {
            this.capturing = files;
            this.revision += 1;
          },
          onChanged: () => {
            this.revision += 1;
          },
        });

        this.captured.add(prepared.inputs);
        this.revision += 1;

        return prepared;
      }

      finally {
        this.capturing = undefined;
        this.revision += 1;
      }
    });

    // Ошибку получает вызывающий; хвост очереди лишь допускает следующий запрос.
    this.preparing = work.then(
      () => undefined,
      () => undefined,
    );

    return work;
  }

  async close(): Promise<void> {
    await this.preparing;
    this.captured.clear();
    this.revision += 1;
  }
}
