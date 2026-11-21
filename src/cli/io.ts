import * as fs from "fs";
import * as path from "path";

function missingFile(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === "ENOENT"
  );
}

export function readJson(file: string): unknown {
  let text: string;

  try {
    text = fs.readFileSync(file, "utf-8");
  } catch (err) {
    if (missingFile(err)) return null;

    throw err;
  }

  return JSON.parse(text) as unknown;
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}
