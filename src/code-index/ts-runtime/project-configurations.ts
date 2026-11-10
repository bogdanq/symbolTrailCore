import * as path from "node:path";
import ts from "typescript";
import { compilerOptions } from "./compiler-options.ts";
import { fileKey } from "./file-key.ts";

export type Configuration = {
  file: string;
  parsed: ts.ParsedCommandLine;
  files: Set<string>;
};

/** Один выбор проекта для файлового графа и семантического снимка. */
export class ProjectConfigurations {
  readonly dependencies = new Set<string>();
  private readonly configurations = new Map<string, Configuration>();
  private readonly directories = new Map<string, string[]>();
  private readonly extended = new Map<string, ts.ExtendedConfigCacheEntry>();

  constructor(
    private readonly fs: ts.System,
    private readonly cwd: string,
    private readonly explicit = process.env.FILEGRAPH_TSC_CONFIG,
  ) {}

  load(file: string): Configuration {
    const absolute = path.resolve(file);
    const previous = this.configurations.get(fileKey(absolute));

    if (previous) return previous;

    const readFile = (name: string) => {
      this.dependencies.add(path.resolve(name));

      return this.fs.readFile(name);
    };

    const loaded = ts.readConfigFile(absolute, readFile);

    if (loaded.error) {
      throw new Error(
        ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n"),
      );
    }

    const host: ts.ParseConfigHost = {
      ...this.fs,
      readFile,
      fileExists: (name) => {
        if (name.endsWith(".json")) this.dependencies.add(path.resolve(name));

        return this.fs.fileExists(name);
      },
    };

    // Сначала наследуем настройки без обхода исходников; allowJs влияет на их список.
    const inherited = ts.parseJsonConfigFileContent(
      loaded.config,
      { ...host, readDirectory: () => [] },
      path.dirname(absolute),
      undefined,
      absolute,
      undefined,
      undefined,
      this.extended,
    );

    const parsed = ts.parseJsonConfigFileContent(
      loaded.config,
      host,
      path.dirname(absolute),
      compilerOptions(inherited.options),
      absolute,
      undefined,
      undefined,
      this.extended,
    );

    const configuration = {
      file: absolute,
      parsed,
      files: new Set(parsed.fileNames.map(fileKey)),
    };

    this.configurations.set(fileKey(absolute), configuration);

    for (const reference of parsed.projectReferences ?? []) {
      const config = ts.resolveProjectReferencePath(reference);
      this.dependencies.add(config);

      if (this.fs.fileExists(config)) this.load(config);
    }

    return configuration;
  }

  forDirectory(directory: string): Configuration | undefined {
    if (this.explicit) return this.load(path.resolve(this.cwd, this.explicit));

    return this.nearest(directory);
  }

  forFile(file: string): Configuration | undefined {
    if (this.explicit) return this.load(path.resolve(this.cwd, this.explicit));

    return this.nearest(path.dirname(file), file);
  }

  private nearest(directory: string, file?: string): Configuration | undefined {
    let current = path.resolve(directory);

    while (true) {
      let files = this.directories.get(current);

      if (!files) {
        files = ["tsconfig.json", "jsconfig.json"]
          .map((name) => path.join(current, name))
          .filter((file) => this.fs.fileExists(file));

        this.directories.set(current, files);
      }

      for (const config of files) {
        const candidate = this.load(config);

        const containing = file
          ? this.containing(
              candidate,
              file,
              new Set(),
            )
          : candidate;

        if (containing) return containing;
      }

      const parent = path.dirname(current);

      if (parent === current) return undefined;

      current = parent;
    }
  }

  private containing(
    configuration: Configuration,
    file: string,
    seen: Set<string>,
  ): Configuration | undefined {
    if (configuration.files.has(fileKey(file))) return configuration;

    const identity = fileKey(configuration.file);

    if (seen.has(identity)) return undefined;

    seen.add(identity);

    for (const reference of configuration.parsed.projectReferences ?? []) {
      const config = ts.resolveProjectReferencePath(reference);

      if (!this.fs.fileExists(config)) continue;

      const found = this.containing(
        this.load(config),
        file,
        seen,
      );

      if (found) return found;
    }

    return undefined;
  }
}
