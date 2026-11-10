import { it } from "node:test";
import { sharedConfiguredProject } from "./tests/project-owner/shared-configured-project.ts";
import { mixedProjects } from "./tests/project-owner/mixed-projects.ts";
import { ownAmbientRoots } from "./tests/project-owner/own-ambient-roots.ts";
import { independentProject } from "./tests/project-owner/independent-project.ts";
import { transitiveContext } from "./tests/project-owner/transitive-context.ts";
import { referenceDirective } from "./tests/project-owner/reference-directive.ts";
import { foreignWriteEvidence } from "./tests/project-owner/foreign-write-evidence.ts";

for (const extension of ["js", "ts"]) {
  it(`uses one configured Program across repository roots while preserving ambient globals (${extension})`, (test) =>
    sharedConfiguredProject(test, extension));
}

it("owns mixed inferred/configured projects once and scopes nested metadata", (test) =>
  mixedProjects(test));

for (const extension of ["js", "ts"]) {
  it(`retains own ambient typeRoots outside configured rootNames (${extension})`, (test) =>
    ownAmbientRoots(test, extension));
}

it("reuses an independent project's Program when another root changes", (test) =>
  independentProject(test));

it("sends each owner only its transitive repository context and preserves foreign method origins", (test) =>
  transitiveContext(test));

it("retains a foreign ambient source reached only through a TypeScript reference directive", (test) =>
  referenceDirective(test));

for (const extension of ["js", "ts"]) {
  it(`retains foreign write evidence while excluding an unimported writer root (${extension})`, (test) =>
    foreignWriteEvidence(test, extension));
}
