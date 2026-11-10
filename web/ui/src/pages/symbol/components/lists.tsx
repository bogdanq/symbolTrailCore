import { Separator } from "@base-ui/react/separator";
import { Link } from "react-router-dom";
import type { SymbolSimilar } from "@/api/symbols/types";
import { fileHref, symbolHref } from "@/shared/utils/address";
import { cn } from "@/shared/utils/cn";

type SimilarProps = {
  world: string;
  repo: string;
  similar: readonly SymbolSimilar[];
  hasVector: boolean;
};

type SimilarItemProps = {
  world: string;
  repo: string;
  item: SymbolSimilar;
};

function Rule() {
  return (
    <Separator
      orientation="vertical"
      className="h-3 w-0.5 shrink-0 bg-gray-200"
    />
  );
}

export function Similar({ world, repo, similar, hasVector }: SimilarProps) {
  if (!hasVector) {
    return <p className="text-[13px] text-gray-500">вектора нет</p>;
  }

  if (similar.length === 0) {
    return <p className="text-[13px] text-gray-500">нет</p>;
  }

  return (
    <ul className="flex flex-col">
      {similar.map((item) => (
        <SimilarItem key={item.id} world={world} repo={repo} item={item} />
      ))}
    </ul>
  );
}

function SimilarItem({ world, repo, item }: SimilarItemProps) {
  const symbol = item.symbol;

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-2 border-b border-gray-200 py-2",
        "last:border-b-0",
      )}
    >
      <Link
        to={fileHref(
          world,
          repo,
          item.file,
        )}
        className="break-all text-[13px] text-blue-600"
      >
        {item.file}
      </Link>

      <Rule />

      {symbol !== null ? (
        <>
          <Link
            to={symbolHref(
              world,
              repo,
              item.file,
              symbol,
              item.line,
            )}
            className="text-[13px] text-blue-600"
          >
            {item.name}
          </Link>
          <Rule />
          <span className="text-[13px] text-gray-500">ID: {symbol}</span>
        </>
      ) : (
        <span className="text-[13px] text-gray-900">{item.name}</span>
      )}

      <Rule />

      <span className="text-[13px] text-gray-900">
        Совпадение: {item.score.toFixed(3)}
      </span>
    </li>
  );
}
