import type { RepoSlice } from "@/api/repos/types";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { formatSnapshot } from "@/shared/utils/format";
import { ru } from "../utils/labels";

export function RepoCard({ repo }: { repo: RepoSlice }) {
  return (
    <li className={cn(surface.panel, "flex flex-col gap-3 p-4")}>
      <div>
        <p className="text-[13px] font-medium text-gray-500">репозиторий</p>
        <h3 className="mt-1 text-[13px] font-medium text-gray-900">
          {repo.name}
        </h3>
      </div>
      <p className="text-[13px] text-gray-500">
        {ru(
          repo.files,
          "файл",
          "файла",
          "файлов",
        )}
        {" · "}
        {ru(
          repo.shaCount,
          "коммит",
          "коммита",
          "коммитов",
        )}
        <br />
        обновлён {formatSnapshot(repo.at)}
      </p>
    </li>
  );
}
