import type { FactSite, QuerySource } from "../../../../types.ts";
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../../store/index.ts";
import type { RepoSection } from "../repo.ts";
import { otherRolesLine, printCallPlaces, printOtherPlaces } from "./rows.ts";
import type { UsageContext } from "./rows.ts";

/** Разделение мест одного снимка по ролям без промежуточных копий. */

export type UsageSites = {
  calls: FactSite[];
  others: FactSite[];
  tests: FactSite[];
};

type UsageGroup = UsageSites & { repo?: string; testCalls: number };

/** Группировка не создаёт промежуточный объект для каждого места. */
export function usageGroups(sites: UsageSites): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();

  for (const kind of ["calls", "others", "tests"] as const) {
    for (const site of sites[kind]) {
      const key = site.repo ?? "";
      let group = groups.get(key);

      if (!group) {
        group = {
          repo: site.repo || undefined,
          calls: [],
          others: [],
          tests: [],
          testCalls: 0,
        };

        groups.set(key, group);
      }

      group[kind].push(site);

      if (kind === "tests" && site.role === "call") group.testCalls += 1;
    }
  }

  return [...groups.values()];
}

type UsageOptions = {
  symbol: string;
  fileCount: (file: string, shown: number, repo?: string) => number;
  testCall: number;
  context?: UsageContext;
};

/** Вызовы, остальные роли и тесты одного снимка печатаются вместе. */
export function usageSections(
  src: QuerySource,
  sites: UsageSites,
  options: UsageOptions,
): RepoSection[] {
  const { symbol, fileCount, testCall } = options;
  const parents: DeclarationAddress[] = [];

  for (const kind of ["calls", "others", "tests"] as const) {
    for (const site of sites[kind]) {
      if (site.parent) {
        parents.push({ file: site.file, symbol: site.parent, repo: site.repo });
      }
    }
  }

  prefetchDeclarations(src, parents);

  return usageGroups(sites).map((group) => {
    const lines = printCallPlaces(
      src,
      group.calls,
      symbol,
      (file, shown) =>
        fileCount(
          file,
          shown,
          group.repo,
        ),
      options.context,
    );

    const roles = otherRolesLine(group.others);

    if (roles) {
      if (lines.length) lines.push("");

      lines.push(roles);
    }

    lines.push(
      ...printOtherPlaces(
        src,
        group.others,
        symbol,
        false,
        options.context,
      ),
    );

    if (group.tests.length > 0) {
      const count = group.repo ? group.testCalls : testCall;

      if (lines.length) lines.push("");

      lines.push(count > 0 ? `test ${count} call` : "test");

      lines.push(
        ...printOtherPlaces(
          src,
          group.tests,
          symbol,
          true,
          options.context,
        ),
      );
    }

    return { repo: group.repo, lines };
  });
}
