import assert from "node:assert/strict";
import { it } from "node:test";
import { createReactHarness } from "@/shared/test/react";

it("keeps drawer content until the closing animation finishes and reopens with new details", async () => {
  const h = await createReactHarness();

  let finish: () => void = () => {};

  let animationRead = false;

  let show: (title: string) => void = () => {};

  const closing = new Promise<void>((resolve) => {
    finish = resolve;
  });

  Object.defineProperty(
    h.window.HTMLElement.prototype,
    "getAnimations",
    {
      configurable: true,
      value(this: HTMLElement) {
        if (!this.hasAttribute("data-ending-style")) return [];

        animationRead = true;

        return [{ finished: closing }];
      },
    },
  );

  try {
    const { Drawer } = await import("./drawer");

    function Probe() {
      const [title, setTitle] = h.React.useState<string | null>("a.js");
      show = setTitle;

      return h.React.createElement(Drawer, {
        model: title === null ? null : { title, onClose: () => setTitle(null) },
        children: (model) => `details ${model.title}`,
      });
    }

    await h.render(h.React.createElement(Probe));

    await h.waitFor(
      () => !h.window.document.querySelector("[data-starting-style]"),
    );

    const button = [...h.window.document.querySelectorAll("button")].find(
      (item) => item.textContent === "назад",
    );

    assert.ok(button);

    assert.equal(
      h.window.document.body.textContent.includes("раскрыть узел"),
      false,
    );

    await h.React.act(async () => button.click());
    await h.waitFor(() => animationRead);

    assert.match(
      h.window.document.querySelector('[role="dialog"]')?.textContent ?? "",
      /details a.js/,
    );

    assert.ok(
      h.window.document.querySelector('[role="dialog"][data-ending-style]'),
    );

    await h.React.act(async () => finish());

    await h.waitFor(
      () => h.window.document.querySelector('[role="dialog"]') === null,
    );

    await h.React.act(async () => show("b.js"));

    assert.match(
      h.window.document.querySelector('[role="dialog"]')?.textContent ?? "",
      /details b.js/,
    );
  }

  finally {
    finish();
    await h.close();
  }
});
