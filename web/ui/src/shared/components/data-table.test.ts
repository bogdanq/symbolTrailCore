import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createReactHarness } from "@/shared/test/react";
import type { TableSort } from "@/shared/types/table";

describe("DataTable interactions", () => {
  it("keeps a controlled pager within bounds and navigates from the displayed page", async () => {
    const h = await createReactHarness();

    try {
      const { Pager } = await import("./pager");
      const pages: number[] = [];

      await h.render(
        h.React.createElement(Pager, {
          page: 99,
          pageSize: 50,
          total: 51,
          onPage: (page) => pages.push(page),
        }),
      );

      assert.ok(h.container.textContent?.includes("2 / 2"));
      const buttons = Array.from(h.container.querySelectorAll("button"));

      assert.equal(
        buttons.find((button) => button.textContent === "дальше")?.disabled,
        true,
      );

      await h.React.act(async () =>
        buttons.find((button) => button.textContent === "назад")?.click(),
      );

      assert.deepEqual(pages, [0]);
    }

    finally {
      await h.close();
    }
  });

  it("keeps the server rows intact, delegates controls and ignores nested links", async () => {
    const h = await createReactHarness();

    try {
      const { DataTable } = await import("./data-table");

      const rows = Object.freeze(
        Array.from({ length: 55 }, (_, index) =>
          Object.freeze({ id: String(54 - index).padStart(2, "0") }),
        ),
      );

      const activated: string[] = [];
      const pages: number[] = [];
      const sorts: TableSort[] = [];

      await h.render(
        h.React.createElement(DataTable<{ id: string }>, {
          rows,
          columns: [
            {
              id: "id",
              header: "id",
              sortValue: (row) => row.id,
              cell: (row) =>
                h.React.createElement(
                  "a",
                  { href: "#" },
                  row.id,
                ),
            },
          ],
          rowId: (row) => row.id,
          selected: null,
          onActivate: (id) => activated.push(id),
          total: 55,
          page: 0,
          pageSize: 50,
          sort: null,
          onPage: (page) => pages.push(page),
          onSort: (sort) => sorts.push(sort),
        }),
      );

      const bodyRows = () =>
        Array.from(h.container.querySelectorAll("tbody tr"));

      const button = (text: string) => {
        const found = Array.from(h.container.querySelectorAll("button")).find(
          (item) => item.textContent?.includes(text),
        );

        assert.ok(found);

        return found;
      };

      assert.equal(bodyRows().length, 55);
      assert.equal(bodyRows()[0]?.textContent, "54");
      await h.React.act(async () => button("дальше").click());
      assert.deepEqual(pages, [1]);
      assert.equal(bodyRows().length, 55);
      assert.equal(bodyRows()[0]?.textContent, "54");

      await h.React.act(async () => {
        bodyRows()[0]
          ?.querySelector("a")
          ?.dispatchEvent(
            new h.window.MouseEvent("click", {
              bubbles: true,
              cancelable: true,
            }),
          );
      });

      assert.deepEqual(activated, []);

      await h.React.act(async () => {
        bodyRows()[0]?.dispatchEvent(
          new h.window.KeyboardEvent("keydown", {
            bubbles: true,
            key: "Enter",
          }),
        );
      });

      assert.deepEqual(activated, ["54"]);
      await h.React.act(async () => button("id").click());
      assert.equal(bodyRows().length, 55);
      assert.equal(bodyRows()[0]?.textContent, "54");

      assert.equal(
        h.container.querySelector("th")?.getAttribute("aria-sort"),
        "none",
      );

      assert.deepEqual(sorts, [{ id: "id", dir: "asc" }]);

      assert.equal(rows[0]?.id, "54");
    }

    finally {
      await h.close();
    }
  });

  it("delegates remote sort/page and keeps server row ordering", async () => {
    const h = await createReactHarness();

    try {
      const { DataTable } = await import("./data-table");
      const pages: number[] = [];
      const sorts: TableSort[] = [];

      await h.render(
        h.React.createElement(DataTable<{ id: string }>, {
          rows: [{ id: "z" }, { id: "a" }],
          columns: [
            {
              id: "id",
              header: "id",
              sortValue: (row) => row.id,
              cell: (row) => row.id,
            },
          ],
          rowId: (row) => row.id,
          selected: "z",
          onActivate: () => {},
          total: 6,
          page: 1,
          pageSize: 2,
          sort: { id: "id", dir: "asc" },
          onSort: (sort) => sorts.push(sort),
          onPage: (page) => pages.push(page),
        }),
      );

      assert.deepEqual(
        Array.from(
          h.container.querySelectorAll("tbody tr"),
          (row) => row.textContent,
        ),
        ["z", "a"],
      );

      assert.equal(
        h.container.querySelector('tr[aria-selected="true"]')?.textContent,
        "z",
      );

      await h.React.act(async () => {
        h.container
          .querySelector("th button")
          ?.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true }));

        Array.from(h.container.querySelectorAll("button"))
          .find((item) => item.textContent === "дальше")
          ?.click();
      });

      assert.deepEqual(sorts, [{ id: "id", dir: "desc" }]);
      assert.deepEqual(pages, [2]);
    }

    finally {
      await h.close();
    }
  });

  it("renders the repo table through pending/error/ready without changing hook order", async () => {
    const h = await createReactHarness();

    try {
      const { RepoFileTable } =
        await import("../../pages/repo/components/repo-file-table");

      const base = {
        sort: { id: "path", dir: "asc" as const },
        selected: null,
        onPage: () => {},
        onSort: () => {},
        onActivate: () => {},
        onRetry: () => {},
      };

      const renderTable = (
        table: Parameters<typeof RepoFileTable>[0]["table"],
      ) =>
        h.render(
          h.React.createElement(
            h.router.MemoryRouter,
            {
              future: { v7_startTransition: true, v7_relativeSplatPath: true },
            },
            h.React.createElement(RepoFileTable, {
              world: "workspace",
              href: "/dead",
              table,
            }),
          ),
        );

      await renderTable({ ...base, status: "pending" });
      assert.ok(h.container.querySelector('[aria-busy="true"]'));

      await renderTable({
        ...base,
        status: "error",
        error: new Error("failed"),
      });

      assert.ok(h.container.textContent?.includes("failed"));

      await renderTable({
        ...base,
        status: "ready",
        rows: [],
        total: 0,
        page: 0,
        pageSize: 50,
      });

      assert.ok(h.container.querySelector("table"));
      await renderTable({ ...base, status: "pending" });
      assert.ok(h.container.querySelector('[aria-busy="true"]'));
    }

    finally {
      await h.close();
    }
  });
});
