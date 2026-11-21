import { verifyPinnedSource } from "./source-pinned-scenario.ts";
import { it } from "node:test";
import { withRepoFixtures } from "../../../../test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  for (const mutation of ["edit", "delete", "rename"]) {
    it(`uses pinned source text for local positions and virtual packages (${extension}, ${mutation})`, () => {
      const provider =
        "export function make() { return new class { run() {} }; }";

      const consumer = `import { make } from "library";
export const result = make().run();`;

      withRepoFixtures(
        {
          library: { [`index.${extension}`]: provider },
          app: { [`index.${extension}`]: consumer },
        },
        (directories) => {
          verifyPinnedSource(
            directories,
            extension,
            mutation,
            provider,
            consumer,
          );
        },
      );
    });
  }
}
