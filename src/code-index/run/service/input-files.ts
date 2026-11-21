/** Один физический файл читается и хешируется один раз за фазу проверки. */
import fs from "node:fs";
import { fileKey } from "../../ts-runtime/file-key.ts";
import type { CapturedSource } from "../input/captured-sources.ts";
import type ts from "typescript";
import { typescriptText } from "../../ts-runtime/source-text.ts";
import {
  configurationSystem,
  readOptionalInput,
} from "./input-configuration.ts";
import { InputBuffers, type InputCaptureOptions } from "./input-buffers.ts";
import {
  resolveInputAlias,
  resolveInputAliasAsync,
  readInputVersion,
  readInputVersionAsync,
  type FileVersion,
  type InputReadStatistics,
} from "./input-read.ts";

export type { InputCaptureOptions } from "./input-buffers.ts";

export type { InputReadStatistics } from "./input-read.ts";

export class InputFiles {
  private readonly aliases = new Map<string, string | null>();
  private readonly files = new Map<string, FileVersion>();
  private readonly pendingReads = new Map<string, Promise<FileVersion>>();

  private readonly pendingAliases = new Map<
    string,
    Promise<FileVersion | null>
  >();

  private readonly buffers: InputBuffers;
  revision = 0;

  readonly statistics: InputReadStatistics = {
    files: 0,
    readBytes: 0,
    readMs: 0,
    hashedBytes: 0,
    hashMs: 0,
    reusedFiles: 0,
  };

  constructor(
    private readonly retainBytes: boolean,
    options: InputCaptureOptions = {},
  ) {
    this.buffers = new InputBuffers(options, () => {
      this.revision += 1;
    });

    options.onCreated?.(this);
  }

  *sharedBuffers(): Iterable<SharedArrayBuffer> {
    yield* this.buffers.values();
  }

  readCaptured = (file: string): CapturedSource | undefined => {
    const alias = fileKey(file);
    const target = this.aliases.get(alias) ?? alias;
    const captured = this.files.get(target);

    if (!captured?.bytes) return undefined;

    return {
      path: captured.path,
      hash: captured.hash,
      bytes: captured.bytes,
      mtimeNs: captured.mtimeNs,
    };
  };

  has = (file: string): boolean => {
    const key = fileKey(file);

    return this.aliases.has(key) || this.files.has(key);
  };

  captureUsed = (file: string): CapturedSource | undefined => {
    this.readOptional(file);

    return this.readCaptured(file);
  };

  configurationSystem(system: ts.System): ts.System {
    return configurationSystem(system, (file, configuration) =>
      this.readOptional(file, configuration),
    );
  }

  private readOptional(
    file: string,
    configuration = false,
  ): FileVersion | null {
    return readOptionalInput(
      file,
      configuration,
      (path, optional, config) =>
        this.get(
          path,
          optional,
          config,
        ),
      (path) => this.aliases.set(fileKey(path), null),
    );
  }

  async validateAgainst(current: InputFiles): Promise<void> {
    for (const [alias, target] of this.aliases) {
      const observed = await current.getAsync(alias, true);
      const expected = target ? this.files.get(target) : undefined;

      if (
        (observed?.path ?? null) !== target ||
        observed?.hash !== expected?.hash
      )
        throw new Error(`Index inputs changed before publication: ${alias}`);
    }
  }

  private capture(
    read: ReturnType<typeof readInputVersion>,
    configuration = false,
  ): FileVersion {
    const { version, bytes } = read;
    const captured: FileVersion = version;

    if (configuration && !this.retainBytes)
      captured.configurationText = typescriptText(bytes);

    if (this.retainBytes)
      captured.bytes = this.buffers.retain(
        version.path,
        version.hash,
        bytes,
      );

    this.files.set(version.path, captured);

    return captured;
  }

  private version(
    file: string,
    target: string,
    configuration = false,
  ): FileVersion {
    const cached = this.files.get(target);

    if (cached) {
      this.statistics.reusedFiles += 1;

      return cached;
    }

    return this.capture(
      readInputVersion(
        file,
        target,
        this.statistics,
      ),
      configuration,
    );
  }

  get(
    file: string,
    optional = false,
    configuration = false,
  ): FileVersion | null {
    const alias = fileKey(file);
    const known = this.aliases.get(alias);

    if (known === null) {
      if (optional) return null;

      throw new Error(`Index input disappeared while fingerprinting: ${file}`);
    }

    if (known !== undefined) {
      this.statistics.reusedFiles += 1;

      const captured = this.files.get(known);

      if (!captured)
        throw new Error(`Index input cache is inconsistent: ${file}`);

      return captured;
    }

    const target = resolveInputAlias(
      alias,
      optional,
      () => this.aliases.set(alias, null),
    );

    if (target === null) return null;

    const captured = this.version(
      file,
      target,
      configuration,
    );

    if (fileKey(fs.realpathSync.native(alias)) !== target)
      throw new Error(
        `Index input alias changed while fingerprinting: ${file}`,
      );

    this.aliases.set(alias, target);

    return captured;
  }

  async getAsync(file: string, optional = false): Promise<FileVersion | null> {
    const alias = fileKey(file);

    if (this.aliases.has(alias)) return this.get(file, optional);

    const key = `${optional}:${alias}`;
    const existing = this.pendingAliases.get(key);

    if (existing) {
      await existing;

      return this.get(file, optional);
    }

    const work = this.captureAliasAsync(
      file,
      alias,
      optional,
    );

    this.pendingAliases.set(key, work);

    try {
      return await work;
    }

    finally {
      this.pendingAliases.delete(key);
    }
  }

  private async captureAliasAsync(
    file: string,
    alias: string,
    optional: boolean,
  ): Promise<FileVersion | null> {
    const target = await resolveInputAliasAsync(
      alias,
      optional,
      () => this.aliases.set(alias, null),
    );

    if (target === null) return null;

    let captured: FileVersion;

    try {
      captured = await this.versionAsync(file, target);
    }

    catch (error: unknown) {
      if (
        !optional ||
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "EISDIR"
      )
        throw error;

      this.aliases.set(alias, null);

      return null;
    }

    if (fileKey(await fs.promises.realpath(alias)) !== target)
      throw new Error(
        `Index input alias changed while fingerprinting: ${file}`,
      );

    this.aliases.set(alias, target);

    return captured;
  }

  private async versionAsync(
    file: string,
    target: string,
  ): Promise<FileVersion> {
    const existing = this.files.get(target) ?? this.pendingReads.get(target);

    if (existing) {
      this.statistics.reusedFiles += 1;

      return existing;
    }

    const work = readInputVersionAsync(
      file,
      target,
      this.statistics,
    ).then((read) => this.capture(read));

    this.pendingReads.set(target, work);

    try {
      return await work;
    }

    finally {
      this.pendingReads.delete(target);
    }
  }
}
