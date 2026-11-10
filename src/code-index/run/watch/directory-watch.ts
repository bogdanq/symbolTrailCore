import Watchpack from "watchpack";
import { createWatchPaths } from "./links.ts";

/** Адаптер Watchpack: подписка на область и файловые цели её символических ссылок. */
class DirectoryWatch {
  private closed = false;
  private scheduled = false;
  private readonly startTime = Date.now();
  private readonly paths: ReturnType<typeof createWatchPaths>;
  private readonly watcher: ReturnType<typeof watchpackInstance>;

  constructor(
    directory: string,
    ignored: (file: string) => boolean,
    private readonly changed: (file: string) => void,
    private readonly failed: (error: unknown) => void,
  ) {
    this.paths = createWatchPaths(
      directory,
      ignored,
      () => this.schedule(),
    );

    this.watcher = watchpackInstance((file) => {
      try {
        return this.paths.ignored(file);
      }

      catch (error: unknown) {
        failed(error);

        return true;
      }
    });

    this.watcher.on("change", (file: string) => this.notify(file));
    this.watcher.on("remove", (file: string) => this.notify(file));

    try {
      this.update();
    }

    catch (error: unknown) {
      this.close();
      throw error;
    }
  }

  private update(): void {
    // Время старта сохраняет изменения во время асинхронного обхода.
    // ENOSPC/EMFILE Watchpack диагностирует и переводит в polling сам.
    this.watcher.watch({
      directories: [this.paths.realDirectory],
      files: this.paths.files(),
      startTime: this.startTime,
    });
  }

  private schedule(): void {
    if (this.closed || this.scheduled) return;

    this.scheduled = true;

    queueMicrotask(() => {
      this.scheduled = false;

      if (this.closed) return;

      try {
        this.update();
      }

      catch (error: unknown) {
        this.failed(error);
      }
    });
  }

  private notify(file: string): void {
    if (this.closed) return;

    try {
      for (const visible of this.paths.eventPaths(file)) this.changed(visible);
    }

    catch (error: unknown) {
      this.failed(error);
    }
  }

  close(): void {
    this.closed = true;
    this.watcher.close();
  }
}

export function openDirectoryWatch(
  directory: string,
  ignored: (file: string) => boolean,
  changed: (file: string) => void,
  failed: (error: unknown) => void,
) {
  const watcher = new DirectoryWatch(
    directory,
    ignored,
    changed,
    failed,
  );

  return { close: () => watcher.close() };
}

function watchpackInstance(ignored: (file: string) => boolean) {
  return new Watchpack({ ignored });
}
