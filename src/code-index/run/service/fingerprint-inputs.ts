import { createHash, type Hash } from "node:crypto";
import path from "node:path";
import ts from "typescript";
import { indexCatalogPath } from "../../../index-home.ts";
import {
  getAllFilesAsync,
  INPUT_FILE_CONCURRENCY,
} from "../../file-graph/get-all-files.ts";
import { indexExclusions } from "../../file-graph/index-path.ts";
import { resolutionInputs } from "../../file-graph/watch.ts";
import { runGit } from "../../git/git-run.ts";
import { assembleJavascriptPack } from "../../lang/javascript/pack.ts";
import type { IndexRequest } from "./types.ts";
import type { InputFiles } from "./input-files.ts";
import { canonical, normalizeIndexRequest } from "./request-normalization.ts";
import { mapPool } from "../jobs/pool.ts";

const SOURCE_EXTENSIONS = assembleJavascriptPack(() => []).extensions;

const DEPENDENCY_FILES = [
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "node_modules/.package-lock.json",
];

async function fileVersion(files: InputFiles, file: string, optional = false) {
  const captured = await files.getAsync(file, optional);

  return captured ? { path: captured.path, hash: captured.hash } : null;
}

async function dependencyVersions(directory: string, files: InputFiles) {
  const versions: [string, Awaited<ReturnType<typeof fileVersion>>][] = [];

  for (const relative of DEPENDENCY_FILES) {
    const file = path.join(directory, relative);

    versions.push([
      file,
      await fileVersion(
        files,
        file,
        true,
      ),
    ]);
  }

  return versions;
}

export async function fingerprintInputs(
  input: IndexRequest,
  captured: InputFiles,
): Promise<string> {
  const request = normalizeIndexRequest(input);
  const digest = createHash("sha256");
  const configurations = configurationVersions(request, captured);

  digest.update(
    JSON.stringify({
      version: 1,
      request,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    }),
  );

  digest.update(
    JSON.stringify([
      "runtime",
      await fileVersion(
        captured,
        request.runtime,
        true,
      ),
      await dependencyVersions(request.cwd, captured),
    ]),
  );

  for (const [index, root] of request.roots.entries()) {
    await hashRoot(
      digest,
      request,
      captured,
      root,
      configurations[index],
    );
  }

  digest.update(
    JSON.stringify([
      "catalog",
      await fileVersion(
        captured,
        indexCatalogPath(request.cwd, request.options.dataDir),
        true,
      ),
    ]),
  );

  return digest.digest("hex");
}

function configurationVersions(request: IndexRequest, captured: InputFiles) {
  return request.roots.map((root) =>
    resolutionInputs(
      root.path,
      root.alias,
      root.sourceRoot,
      root.exposes,
      root.federationName,
      request.environment.FILEGRAPH_TSC_CONFIG ?? "",
      (file) => {
        const version = captured.get(file, true);

        if (!version) throw new Error(`Missing resolution input: ${file}`);

        return version.hash;
      },
      captured.configurationSystem(ts.sys),
    ),
  );
}

async function hashRoot(
  digest: Hash,
  request: IndexRequest,
  captured: InputFiles,
  root: IndexRequest["roots"][number],
  configuration: unknown,
): Promise<void> {
  const files = (
    await getAllFilesAsync(
      root.path,
      SOURCE_EXTENSIONS,
      {
        environment: request.environment,
        exclusions: indexExclusions(root.exclude),
      },
    )
  ).sort();

  const versions = await mapPool(
    files,
    INPUT_FILE_CONCURRENCY,
    async (file) => [file, await fileVersion(captured, file)] as const,
  );

  digest.update(JSON.stringify(["root", root]));

  for (const version of versions) {
    digest.update(JSON.stringify(version));
  }

  digest.update(JSON.stringify(canonical(configuration)));

  digest.update(JSON.stringify(await dependencyVersions(root.path, captured)));

  if (request.options.blame) {
    const head = runGit(
      root.path,
      ["rev-parse", "HEAD"],
      undefined,
      request.environment,
    );

    digest.update(JSON.stringify(["git-head", head]));
  }
}
