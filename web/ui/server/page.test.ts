import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, parsePageQuery } from "./page.ts";

describe("parsePageQuery", () => {
  it("uses defaults when params are missing", () => {
    const query = parsePageQuery(new URLSearchParams());

    assert.deepEqual(query, {
      page: 0,
      pageSize: DEFAULT_PAGE_SIZE,
      sort: null,
      dir: "asc",
      cursor: null,
    });
  });

  it("clamps pageSize", () => {
    const high = parsePageQuery(new URLSearchParams("pageSize=500"));
    const top = parsePageQuery(new URLSearchParams("pageSize=100"));
    const low = parsePageQuery(new URLSearchParams("pageSize=0"));
    const negative = parsePageQuery(new URLSearchParams("pageSize=-3"));
    const bad = parsePageQuery(new URLSearchParams("pageSize=no"));

    assert.equal(high.pageSize, MAX_PAGE_SIZE);
    assert.equal(top.pageSize, MAX_PAGE_SIZE);
    assert.equal(low.pageSize, DEFAULT_PAGE_SIZE);
    assert.equal(negative.pageSize, DEFAULT_PAGE_SIZE);
    assert.equal(bad.pageSize, MAX_PAGE_SIZE);
  });

  it("rejects an invalid page", () => {
    const bad = parsePageQuery(new URLSearchParams("page=x"));
    const negative = parsePageQuery(new URLSearchParams("page=-2"));
    const fraction = parsePageQuery(new URLSearchParams("page=1.5"));
    const ok = parsePageQuery(new URLSearchParams("page=3"));

    assert.equal(bad.page, 0);
    assert.equal(negative.page, 0);
    assert.equal(fraction.page, 0);
    assert.equal(ok.page, 3);
  });

  it("keeps only asc and desc", () => {
    const desc = parsePageQuery(new URLSearchParams("dir=desc"));
    const other = parsePageQuery(new URLSearchParams("dir=up"));
    const upper = parsePageQuery(new URLSearchParams("dir=ASC"));

    assert.equal(desc.dir, "desc");
    assert.equal(other.dir, "asc");
    assert.equal(upper.dir, "asc");
  });

  it("drops an empty cursor and returns sort text", () => {
    const empty = parsePageQuery(new URLSearchParams("cursor=&sort=name"));
    const value = parsePageQuery(new URLSearchParams("cursor=abc"));
    const blankSort = parsePageQuery(new URLSearchParams("sort="));

    assert.equal(empty.cursor, null);
    assert.equal(empty.sort, "name");
    assert.equal(value.cursor, "abc");
    assert.equal(blankSort.sort, "");
  });
});
