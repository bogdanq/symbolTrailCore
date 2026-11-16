/** Каждая известная стадия — своя строка, процент от её счётчика. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatRepoPhases,
  formatSqlitePhase,
  formatTotalPhase,
  IndexProgress,
} from "./index-progress.ts";

describe("IndexProgress", () => {
  it("reports the resolution cone separately from parse counts and total wall time", () => {
    assert.equal(
      formatRepoPhases("app", {
        parseMs: 10,
        tscMs: 2500,
        blameMs: 0,
        resolveFiles: 18,
      }),
      "phases app parse 0.0s tsc 2.5s blame 0.0s resolve 18 files",
    );

    assert.equal(formatTotalPhase(21200), "phases total 21.2s");
  });

  it("writes each known stage on its own line", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: false,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "scan",
      1,
      1,
    );

    progress.set(
      "parse",
      0,
      10,
    );

    progress.set(
      "types",
      0,
      0,
    );

    progress.end();
    const text = lines.join("");
    assert.match(text, /scan\s+100%  1\/1 roots/);
    assert.match(text, /parse\s+0%  0\/10 files/);
    assert.equal(text.includes("tsc"), false);
  });

  it("percent of a stage is done/total of that stage", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: false,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "blame",
      1,
      4,
    );

    progress.end();
    assert.match(lines.join(""), /blame\s+25%  1\/4 files/);
  });

  it("shows completed files before the total is known and then displays the percentage", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: true,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "parse",
      0,
      undefined,
    );

    progress.set(
      "parse",
      1,
      undefined,
    );

    assert.match(lines[lines.length - 1]!, /parse\s+\?%  1\/\? files/);

    progress.set(
      "parse",
      1,
      4,
    );

    assert.match(lines[lines.length - 1]!, /parse\s+25%  1\/4 files/);
  });

  it("limits unknown-total log updates and always shows the newly known total", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: false,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "parse",
      0,
      undefined,
    );

    for (let done = 1; done < 200; done++) {
      progress.set(
        "parse",
        done,
        undefined,
      );
    }

    assert.equal(lines.length, 2);
    assert.match(lines[0]!, /parse\s+\?%  0\/\? files/);
    assert.match(lines[1]!, /parse\s+\?%  100\/\? files/);

    progress.set(
      "parse",
      199,
      200,
    );

    assert.equal(lines.length, 3);
    assert.match(lines[2]!, /parse\s+99%  199\/200 files/);
  });

  it("clears an unknown tty stage after learning that it has no files", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: true,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "parse",
      0,
      undefined,
    );

    assert.match(lines[0]!, /parse\s+\?%  0\/\? files/);

    progress.set(
      "parse",
      0,
      0,
    );

    assert.equal(lines[1], "\x1b[1A\x1b[K\n\x1b[1A");

    progress.set(
      "scan",
      1,
      1,
    );

    assert.match(lines[2]!, /^scan\s+100%  1\/1 roots\x1b\[K\n$/);
  });

  it("clears the removed tail when another tty stage remains visible", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: true,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "scan",
      1,
      1,
    );

    progress.set(
      "parse",
      0,
      undefined,
    );

    progress.set(
      "parse",
      0,
      0,
    );

    assert.match(
      lines[lines.length - 1]!,
      /^\x1b\[2Ascan\s+100%  1\/1 roots\x1b\[K\n\x1b\[K\n\x1b\[1A$/,
    );
  });

  it("redraws the tty block with every stage", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: true,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "parse",
      4,
      4,
    );

    progress.set(
      "blame",
      1,
      4,
    );

    const text = lines.join("");
    assert.match(text, /\x1b\[1A/);
    assert.match(text, /parse\s+100%  4\/4 files/);
    assert.match(text, /blame\s+25%  1\/4 files\x1b\[K/);
  });

  it("puts a log line above the tty block", () => {
    const lines: string[] = [];

    const progress = new IndexProgress({
      isTTY: true,
      write: (chunk) => lines.push(chunk),
    });

    progress.set(
      "blame",
      1,
      4,
    );

    progress.log("file-map ready");
    const text = lines.join("");
    const logAt = text.indexOf("file-map ready\n");
    const blameAt = text.lastIndexOf("blame");
    assert.ok(logAt >= 0 && blameAt > logAt);
    assert.match(text, /\x1b\[2Kfile-map ready\n/);
    assert.match(text, /blame\s+25%  1\/4 files/);
  });

  it("formats phase lines in seconds", () => {
    assert.equal(
      formatRepoPhases("app", { parseMs: 1200, tscMs: 11400, blameMs: 3100 }),
      "phases app parse 1.2s tsc 11.4s blame 3.1s",
    );

    assert.equal(formatSqlitePhase(600), "phases sqlite 0.6s");

    assert.equal(
      formatRepoPhases("lib", { parseMs: 0, tscMs: 0, blameMs: 0 }),
      "phases lib parse 0.0s tsc 0.0s blame 0.0s",
    );
  });
});
