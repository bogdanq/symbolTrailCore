import fs from "node:fs";
import path from "node:path";

export function write(root: string, file: string, code: string): void {
  const absolute = path.join(root, file);

  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, code);
}
