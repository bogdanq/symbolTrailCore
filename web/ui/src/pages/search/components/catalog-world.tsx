import { textOf } from "@/shared/components/query-error";
import { ScreenError } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import type { WorldSectionProps } from "../types/catalog";
import { metric } from "../utils/labels";
import { RepoCard } from "./catalog-repo";

export function WorldSection({ world, repos }: WorldSectionProps) {
  return (
    <section className="flex flex-col gap-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={surface.badge}>индекс</span>
        <h2 className="text-[13px] font-semibold text-gray-900">
          {world.name}
        </h2>
        <p className="text-[13px] text-gray-500">
          {metric(
            world.repoCount,
            "репозиторий",
            "репозитория",
            "репозиториев",
          )}
          {" · "}
          {metric(
            world.fileCount,
            "файл",
            "файла",
            "файлов",
          )}
        </p>
      </header>
      <WorldRepos world={world} repos={repos} />
    </section>
  );
}

function WorldRepos({ world, repos }: WorldSectionProps) {
  if (world.error !== null) {
    return <p className="text-[13px] text-gray-900">{world.error.message}</p>;
  }

  if (repos === undefined || repos.status === "pending") {
    return <p className="text-[13px] text-gray-500">загрузка</p>;
  }

  if (repos.status === "error") {
    return (
      <ScreenError
        message={textOf(repos.error)}
        onRetry={() => {
          void repos.refetch();
        }}
      />
    );
  }

  if (repos.data.length === 0) {
    return <p className="text-[13px] text-gray-500">репозиториев нет</p>;
  }

  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {repos.data.map((repo) => (
        <RepoCard key={repo.name} repo={repo} />
      ))}
    </ul>
  );
}
