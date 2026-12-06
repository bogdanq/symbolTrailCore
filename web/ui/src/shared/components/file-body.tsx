import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { FileSlice } from "@/api/files/types";
import type { HeatRow } from "@/api/heat/types";
import type { SourceSlice } from "@/api/source/types";
import { Field } from "@/shared/components/field";
import { SourcePane } from "@/shared/components/source-pane";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { formatBytes, formatNumber } from "@/shared/utils/format";
import { FileNames } from "./file-names";

type FileBodyProps = {
  className?: string;
  world: string;
  file: FileSlice;
  openHref: string;
  heat: HeatRow | undefined;
  heatPending: boolean;
  heatNote: string;
  fanIn: number | null;
  fanInPending: boolean;
  fanInNote: string;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  onOpen: (node: string) => void;
  children?: ReactNode;
};

export function FileBody({
  className,
  world,
  file,
  openHref,
  heat,
  heatPending,
  heatNote,
  fanIn,
  fanInPending,
  fanInNote,
  source,
  sourcePending,
  sourceNote,
  onOpen,
  children,
}: FileBodyProps) {
  const [copyError, setCopyError] = useState("");

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <dl className="flex flex-col gap-1">
        <Field label="репозиторий" value={file.repo} />
        <Field label="путь" value={file.absPath} mono />
        <Field label="вид" value={file.tag === "test" ? "test" : "prod"} />
        <Field
          label="строки"
          value={noted(
            heatNote,
            linesText(
              heat,
              heatPending,
              file.size,
            ),
          )}
        />
        <Field
          label="Вызовы в других файлах"
          value={noted(fanInNote, fanInText(fanIn, fanInPending))}
          title="сколько раз этот файл зовут из других файлов"
        />
        <Field
          label="sha"
          value={noted(heatNote, shaText(heat, heatPending))}
        />
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Link to={openHref} className={cn(surface.control, "px-2 py-1")}>
          подробнее о файле
        </Link>
        <Button
          type="button"
          className={cn(surface.control, "px-2 py-1")}
          onClick={() => {
            setCopyError("");

            navigator.clipboard.writeText(file.absPath).catch(() => {
              setCopyError("не скопировалось");
            });
          }}
        >
          копировать путь
        </Button>

        {copyError !== "" ? (
          <span className="text-[13px] text-gray-900">{copyError}</span>
        ) : null}
      </div>
      <SourcePane
        source={source}
        pending={sourcePending}
        note={sourceNote}
        path={file.absPath}
      />

      <FileNames
        key={JSON.stringify([world, file.repo, file.id])}
        world={world}
        repo={file.repo}
        file={file.id}
        onOpen={onOpen}
      />

      {children}
    </div>
  );
}

function noted(note: string, value: string): string {
  if (note !== "") {
    return note;
  }

  return value;
}

function fanInText(fanIn: number | null, pending: boolean): string {
  if (fanIn !== null) {
    return formatNumber(fanIn);
  }

  if (pending) {
    return "…";
  }

  return "—";
}

function linesText(
  heat: HeatRow | undefined,
  pending: boolean,
  size: number | null,
): string {
  if (pending) {
    return "…";
  }

  if (heat && heat.lines !== null) {
    return formatNumber(heat.lines);
  }

  const bytes = heat?.size ?? size;

  if (bytes === null) {
    return "—";
  }

  return formatBytes(bytes);
}

function shaText(heat: HeatRow | undefined, pending: boolean): string {
  if (pending) {
    return "…";
  }

  if (!heat) {
    return "—";
  }

  return formatNumber(heat.shas);
}
