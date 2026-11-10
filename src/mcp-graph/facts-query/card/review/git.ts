import { execFileSync } from "child_process";
import { asIndex } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";

function gitTop(cwd: string): string | null {
  try {
    const top = execFileSync(
      "git",
      ["rev-parse", "--show-toplevel"],
      {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
    ).trim();

    return top ? top : null;
  }

  catch {
    return null;
  }
}

/**
 * Git-корень для диффа: toplevel пути repo из meta.roots,
 * иначе toplevel от meta.root (каталог открытой базы под `.SymbolTrail`),
 * иначе meta.root как есть.
 */
export function reviewRoot(src: QuerySource, repo?: string): string {
  const index = asIndex(src);

  if (repo) {
    const hit = index.meta.roots?.find((r) => r.name === repo);

    if (hit?.path) return gitTop(hit.path) ?? hit.path;
  }

  const metaRoot =
    index.meta.root && index.meta.root !== "" ? index.meta.root : process.cwd();

  return gitTop(metaRoot) ?? metaRoot;
}

type GitDiff =
  | { raw: string; error?: never }
  | { raw?: never; error: "review-error" | "response-too-large" };

export function gitDiff(root: string, files: string[]): GitDiff {
  try {
    const raw = execFileSync(
      "git",
      [
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--no-relative",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "HEAD",
        "--",
        ...files,
      ],
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
    );

    return { raw };
  }

  catch (error) {
    const overflow =
      error instanceof Error && "code" in error && error.code === "ENOBUFS";

    return { error: overflow ? "response-too-large" : "review-error" };
  }
}
