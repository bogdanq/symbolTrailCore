import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createReactHarness } from "@/shared/test/react";

describe("main side menu", () => {
  it("collapses to accessible icons and expands without remounting page content", async () => {
    const h = await createReactHarness();
    const { AppShell } = await import("./app-shell");

    try {
      await h.render(
        h.React.createElement(
          h.router.MemoryRouter,
          {
            initialEntries: ["/?page=2"],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h.React.createElement(AppShell, {
            home: true,
            find: false,
            worldName: "",
            children: h.React.createElement(
              "div",
              { id: "page-content" },
              "текущая страница",
            ),
          }),
        ),
      );

      const aside = h.container.querySelector("aside");
      const toggle = aside?.querySelector("button");
      const page = h.container.querySelector("#page-content");
      assert.ok(aside && toggle && page);
      assert.equal(toggle.getAttribute("aria-expanded"), "true");
      assert.equal(toggle.getAttribute("aria-label"), "Свернуть меню");
      const menuId = toggle.getAttribute("aria-controls");
      assert.ok(menuId && h.window.document.getElementById(menuId));
      toggle.focus();
      await h.React.act(async () => toggle.click());
      assert.equal(toggle.getAttribute("aria-expanded"), "false");
      assert.equal(toggle.getAttribute("aria-label"), "Развернуть меню");
      assert.equal(h.container.querySelector("#page-content"), page);
      assert.equal(h.window.document.activeElement, toggle);
      const links = [...aside.querySelectorAll('[role="toolbar"] a')];
      assert.equal(links.length, 2);

      const documentation = aside.querySelector('a[aria-label="Документация"]');
      assert.ok(documentation);

      assert.equal(
        documentation.getAttribute("href"),
        "https://bogdanq.github.io/symbolTrail/",
      );

      assert.equal(documentation.hasAttribute("title"), false);
      assert.equal(documentation.getAttribute("target"), "_blank");
      assert.equal(documentation.getAttribute("rel"), "noopener noreferrer");

      await h.React.act(async () => {
        documentation.dispatchEvent(new h.window.MouseEvent("mouseenter"));
      });

      const tooltip = h.window.document.querySelector('[role="tooltip"]');
      assert.ok(tooltip, h.window.document.body.innerHTML);
      assert.equal(tooltip.textContent, "Документация");
      assert.equal(documentation.getAttribute("aria-describedby"), tooltip.id);

      for (const [index, label] of ["Индексы", "Поиск"].entries()) {
        const link = links[index];
        assert.ok(link);
        assert.equal(link.getAttribute("title"), label);
        assert.equal(link.textContent, label);

        assert.equal(
          link.querySelector("span")?.classList.contains("sr-only"),
          true,
        );

        assert.ok(link.querySelector("svg[aria-hidden='true']"));
      }

      assert.equal(links[0]?.getAttribute("aria-current"), "page");
      await h.React.act(async () => toggle.click());
      assert.equal(toggle.getAttribute("aria-expanded"), "true");

      assert.equal(
        links[0]?.querySelector("span")?.classList.contains("sr-only"),
        false,
      );

      assert.equal(h.container.querySelector("#page-content"), page);
    }

    finally {
      await h.close();
    }
  });

  it("keeps the collapsed menu and scoped search navigation across route changes", async () => {
    const h = await createReactHarness();
    const { AppShell } = await import("./app-shell");
    let address = "";

    function Probe() {
      const location = h.router.useLocation();
      address = location.pathname + location.search;

      return h.React.createElement(AppShell, {
        home: true,
        find: false,
        worldName: "",
        children: "страница",
      });
    }

    try {
      await h.render(
        h.React.createElement(
          h.router.MemoryRouter,
          {
            initialEntries: ["/w/alpha/r/core/f/a.js?line=7&node=chosen"],
            future: { v7_startTransition: true, v7_relativeSplatPath: true },
          },
          h.React.createElement(Probe),
        ),
      );

      const aside = h.container.querySelector("aside");
      const toggle = aside?.querySelector("button");
      assert.ok(aside && toggle);
      await h.React.act(async () => toggle.click());
      assert.equal(address, "/w/alpha/r/core/f/a.js?line=7&node=chosen");

      const search = [...aside.querySelectorAll("a")].find(
        (link) => link.textContent === "Поиск",
      );

      assert.ok(search);

      assert.equal(
        search.getAttribute("href"),
        "/find?q=world%3Aalpha+repo%3Acore",
      );

      await h.React.act(async () => search.click());
      assert.equal(address, "/find?q=world%3Aalpha+repo%3Acore");
      assert.equal(search.getAttribute("aria-current"), "page");
      assert.equal(toggle.getAttribute("aria-expanded"), "false");

      const indexes = [...aside.querySelectorAll("a")].find(
        (link) => link.textContent === "Индексы",
      );

      assert.ok(indexes);
      await h.React.act(async () => indexes.click());
      assert.equal(address, "/");
      assert.equal(indexes.getAttribute("aria-current"), "page");
      assert.equal(toggle.getAttribute("aria-expanded"), "false");
    }

    finally {
      await h.close();
    }
  });
});
