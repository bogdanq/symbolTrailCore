import assert from "node:assert/strict";
import { it } from "node:test";
import { createReactHarness } from "@/shared/test/react";
import { usePrefixInput } from "./use-prefix-input";

it("commits only settled input and cancels drafts on navigation and unmount", async () => {
  const h = await createReactHarness();
  const commits: string[] = [];

  const onPrefix = (value: string) => commits.push(value);

  let input: ReturnType<typeof usePrefixInput> | undefined;

  function Probe({ prefix }: { prefix: string }) {
    input = usePrefixInput(prefix, onPrefix);

    return null;
  }

  try {
    await h.render(h.React.createElement(Probe, { prefix: "" }));

    await h.React.act(async () => {
      input?.onValueChange("s");
      input?.onValueChange("sr");
      input?.onValueChange("src");
    });

    assert.equal(input?.value, "src");
    assert.deepEqual(commits, []);
    await h.waitFor(() => commits.length === 1);
    assert.deepEqual(commits, ["src"]);
    await h.render(h.React.createElement(Probe, { prefix: "src" }));
    await h.React.act(async () => input?.onValueChange("obsolete"));
    await h.render(h.React.createElement(Probe, { prefix: "other" }));
    assert.equal(input?.value, "other");

    await h.React.act(
      async () => new Promise((resolve) => setTimeout(resolve, 300)),
    );

    assert.deepEqual(commits, ["src"]);
    await h.React.act(async () => input?.onValueChange("cancelled"));
    await h.render(h.React.createElement("div"));

    await h.React.act(
      async () => new Promise((resolve) => setTimeout(resolve, 300)),
    );

    assert.deepEqual(commits, ["src"]);
  }

  finally {
    await h.close();
  }
});
