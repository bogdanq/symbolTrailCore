/** Запуск Git: синхронное чтение сохраняет код ошибки, асинхронное делит бюджет. */
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { withGitJob } from "./job-pool.ts";
import { runSignal } from "../run/jobs/cancellation.ts";

const execFileAsync = promisify(execFile);

export type GitRun = { code: number; stdout: string } | null;

export function runGit(
  cwd: string,
  args: string[],
  maxBuffer = 20 * 1024 * 1024,
  environment: NodeJS.ProcessEnv = process.env,
): GitRun {
  try {
    const stdout = execFileSync(
      "git",
      args,
      {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 15000,
        maxBuffer,
        env: { ...environment, GIT_TERMINAL_PROMPT: "0" },
      },
    );

    return { code: 0, stdout };
  }

  catch (error: unknown) {
    if (
      error &&
      typeof error === "object" &&
      "status" in error &&
      typeof error.status === "number"
    ) {
      const output = "stdout" in error ? error.stdout : undefined;

      const stdout =
        typeof output === "string"
          ? output
          : Buffer.isBuffer(output)
            ? output.toString("utf8")
            : "";

      return { code: error.status, stdout };
    }

    return null;
  }
}

export async function runGitAsync(
  cwd: string,
  args: string[],
): Promise<string | null> {
  try {
    const { stdout } = await withGitJob(() =>
      execFileAsync(
        "git",
        args,
        {
          cwd,
          encoding: "utf8",
          maxBuffer: 50 * 1024 * 1024,
          signal: runSignal(),
          env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        },
      ),
    );

    return stdout;
  }

  catch {
    return null;
  }
}
