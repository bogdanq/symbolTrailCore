import assert from "node:assert/strict";
import { it } from "node:test";
import { createReactHarness } from "@/shared/test/react";
import { useDebouncedInput } from "./use-debounced-input";

it("commits only settled input and cancels drafts on navigation and unmount", async () => {
  const h = await createReactHarness();
  const commits: string[] = [];
  const navigationValues: string[] = [];

  const onCommit = (value: string) => commits.push(value);

  let input: ReturnType<typeof useDebouncedInput> | undefined;

  function Probe({ committed }: { committed: string }) {
    const current = useDebouncedInput(committed, onCommit);
    input = current;

    h.React.useLayoutEffect(() => {
      if (committed === "other") {
        navigationValues.push(current.value);
      }
    }, [committed, current.value]);

    return null;
  }

  try {
    await h.render(h.React.createElement(Probe, { committed: "" }));

    await h.React.act(async () => {
      input?.onValueChange("s");
      input?.onValueChange("sr");
      input?.onValueChange("src");
    });

    assert.equal(input?.value, "src");
    assert.deepEqual(commits, []);
    await h.waitFor(() => commits.length === 1);
    assert.deepEqual(commits, ["src"]);
    await h.render(h.React.createElement(Probe, { committed: "src" }));
    await h.React.act(async () => input?.onValueChange("obsolete"));
    await h.render(h.React.createElement(Probe, { committed: "other" }));
    assert.equal(input?.value, "other");
    assert.deepEqual(navigationValues, ["other"]);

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
