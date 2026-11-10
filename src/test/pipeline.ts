/** Tmp-фикстура файлового графа. */
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export function withRepoFixtures<T>(
  repos: Record<string, Record<string, string>>,
  run: (dirs: Record<string, string>) => T,
): T {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "graph-repos-"));
  try {
    const dirs: Record<string, string> = {};
    for (const [name, files] of Object.entries(repos)) {
      const root = path.join(parent, name);
      fs.mkdirSync(root, { recursive: true });
      for (const [file, code] of Object.entries(files)) {
        const dest = path.join(root, file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, code);
      }
      dirs[name] = root;
    }
    return run(dirs);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
}

export function withFixture<T>(
  files: Record<string, string>,
  run: (root: string) => T,
): T {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "graph-e2e-"));
  try {
    for (const [name, code] of Object.entries(files)) {
      const dest = path.join(root, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, code);
    }
    return run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
