/** Чтение конфигурации MF отдельно от статического разбора языка. */
import * as fs from "node:fs";
import * as path from "node:path";
import { capturedSourceState } from "../../run/input/captured-sources.ts";
import type { FileSystem } from "../../ts-runtime/fs.ts";
import {
  parseFederationConfig,
  type FederationConfig,
} from "../../lang/javascript/federation-config.ts";

const CONFIG_EXTENSIONS = ["ts", "js", "mts", "mjs", "cts", "cjs"];
const CONFIG_NAMES = ["rspack.dev", "rspack.config"];
const CONFIG_DIRECTORIES = ["", "config", "configs"];

/** Составляет пути возможных Rspack-конфигов. */
export function federationConfigFiles(root: string): string[] {
  return CONFIG_DIRECTORIES.flatMap((directory) =>
    CONFIG_NAMES.flatMap((name) =>
      CONFIG_EXTENSIONS.map((extension) =>
        path.join(
          root,
          directory,
          `${name}.${extension}`,
        ),
      ),
    ),
  );
}

/** Читает первый конфиг с распознанными name/exposes. */
export function readFederationConfig(
  root: string,
  sources?: FileSystem,
): FederationConfig | undefined {
  for (const file of federationConfigFiles(root)) {
    let code: string;
    const pinned = sources?.readFile?.(file);

    if (pinned === null) continue;

    const captured =
      pinned === undefined ? capturedSourceState(file) : undefined;

    if (captured?.known && !captured.source) continue;

    const source = captured?.source;

    try {
      code =
        pinned ??
        (source
          ? Buffer.from(
              source.bytes.buffer,
              source.bytes.byteOffset,
              source.bytes.byteLength,
            ).toString("utf8")
          : fs.readFileSync(file, "utf-8"));
    }

    catch (error: unknown) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      )
        continue;

      throw error;
    }

    const config = parseFederationConfig(file, code);

    if (config) return config;
  }

  return undefined;
}
