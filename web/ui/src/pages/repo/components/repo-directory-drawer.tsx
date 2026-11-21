import { Link } from "react-router-dom";

import { Field } from "@/shared/components/field";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import type { RepoDirectoryDrawer as DirectoryDrawerModel } from "../types/directory";
import { RepoFileTable } from "./repo-file-table";

type RepoDirectoryDrawerProps = { model: DirectoryDrawerModel };

export function RepoDirectoryDetails({ model }: RepoDirectoryDrawerProps) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-1">
        <Field label="репозиторий" value={model.repo} />
        <Field label="каталог" value={model.title} mono />
      </dl>
      <Link
        to={model.href}
        className={cn(surface.control, "self-start px-2 py-1")}
      >
        перейти в каталог
      </Link>
      <RepoFileTable
        world={model.world}
        href={model.deadHref}
        table={model.table}
      />
    </div>
  );
}
