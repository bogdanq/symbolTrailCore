import { Link } from "react-router-dom";
import type { ChainRow } from "@/api/chain/types";
import { CodeSignature } from "@/shared/components/code-signature";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

type FactCardProps = {
  className?: string;
  row: ChainRow;
  href?: string;
};

export function FactCard({ className, row, href }: FactCardProps) {
  const role = roleLabel(row.role);

  return (
    <section
      className={cn(
        "flex flex-col gap-2 pt-3",
        "first:border-0 first:pt-0",
        className,
      )}
    >
      {href ? (
        <Link to={href} className={cn(surface.control, "self-start px-2 py-1")}>
          Подробнее о символе
        </Link>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all font-medium text-gray-900">
          {row.name}
        </span>
        {role ? <span className={surface.badge}>{role}</span> : null}

        {row.declKind ? (
          <span className={surface.badge}>{row.declKind}</span>
        ) : null}
      </div>
      <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1">
        <MetaRow label="id" value={row.symbol} mono />
        {row.parent ? (
          <MetaRow label="родитель" value={row.parent} mono />
        ) : null}

        {row.lineStart !== null ? (
          <MetaRow label="строка от" value={String(row.lineStart)} />
        ) : null}

        {row.lineEnd !== null ? (
          <MetaRow label="строка до" value={String(row.lineEnd)} />
        ) : null}

        {row.originFile ? (
          <MetaRow label="откуда" value={originText(row)} mono />
        ) : null}
      </dl>
      <CodeSignature signature={row.signature} path={row.file} />
    </section>
  );
}

function MetaRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-gray-500">{label}</dt>
      <dd
        className={cn("min-w-0 break-all text-gray-900", mono && "font-mono")}
      >
        {value}
      </dd>
    </>
  );
}

function roleLabel(role: ChainRow["role"]): string | null {
  if (role === "decl") {
    return "объявление";
  }

  if (role === "call") {
    return "вызов";
  }

  return null;
}

function originText(row: ChainRow): string {
  const file = row.originRepo
    ? `${row.originFile} ${row.originRepo}`
    : (row.originFile ?? "");

  if (!row.originSymbol) {
    return file;
  }

  return `${file} ${row.originSymbol}`;
}
