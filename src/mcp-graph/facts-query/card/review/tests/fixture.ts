import { mock } from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { reviewCard, reviewQuery } from "../index.ts";
import { graphFromMaps } from "../../../../load.ts";
import { file } from "../../../fixtures.ts";

export function commit(tmp: string): void {
  execFileSync(
    "git",
    ["init"],
    { cwd: tmp, stdio: "ignore" },
  );

  execFileSync(
    "git",
    ["add", "."],
    { cwd: tmp, stdio: "ignore" },
  );

  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "init"],
    {
      cwd: tmp,
      stdio: "ignore",
    },
  );
}

export function symbolsOf(run: () => string): {
  text: string;
  symbols: string[];
} {
  const mocked = mock.method(reviewQuery, "graphQuery");

  try {
    const text = run();

    const symbols = mocked.mock.calls.map((c) => {
      const q = c.arguments[1] as { symbol?: string };

      return q.symbol ?? "";
    });

    return { text, symbols };
  }

  finally {
    mocked.mock.restore();
  }
}

export function callerGraph(
  tmp: string,
  aPath: string,
  bPath: string,
  declLine: number,
) {
  return graphFromMaps(
    {
      "a.js": file("a.js", {
        absPath: aPath,
        exports: { foo: { file: "a.js", line: declLine } },
        in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
      }),
      "b.js": file("b.js", {
        absPath: bPath,
        out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
      }),
    },
    {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: "a.js///foo/function",
            line: declLine,
            declKind: "function",
            signature: "function foo()",
          },
        ],
      },
      "b.js": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "b.js//x/foo/call",
            line: 2,
            origin: { file: "a.js", symbol: "a.js///foo/function" },
          },
        ],
      },
    },
    { root: tmp },
  );
}

export function plainReview(
  id: string,
  before: string,
  after: string,
  name: string,
  line: number,
): { tmp: string; text: string } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-plain-"));
  const absPath = path.join(tmp, id);

  try {
    fs.writeFileSync(absPath, before);
    commit(tmp);
    fs.writeFileSync(absPath, after);

    const g = graphFromMaps(
      {
        [id]: file(id, { absPath, exports: { [name]: { file: id, line } } }),
      },
      {
        [id]: {
          facts: [
            {
              role: "decl",
              name,
              symbol: `${id}///${name}/function`,
              line,
              declKind: "function",
              signature: `function ${name}()`,
            },
          ],
        },
      },
      { root: tmp },
    );

    return { tmp, text: reviewCard(g, { files: [id] }) };
  }

  catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
}
