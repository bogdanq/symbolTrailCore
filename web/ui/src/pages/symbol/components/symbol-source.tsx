import { CodeBlock } from "@/shared/components/code-block";
import { ScreenSkeleton } from "@/shared/components/screen-state";

import type { SymbolPageBody } from "../types/page";

export function SymbolSource({ body }: { body: SymbolPageBody }) {
  if (body.source.pending) {
    return <ScreenSkeleton className="min-h-0 flex-1" />;
  }

  if (body.source.available) {
    return (
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-gray-200 bg-white">
        <CodeBlock
          lines={body.source.lines}
          path={body.decl.file}
          activeLine={body.source.line}
          column={body.source.opened?.column}
          span={body.source.opened?.span}
        />
      </div>
    );
  }

  return body.source.note !== "" ? (
    <p className="text-[13px] text-gray-900">{body.source.note}</p>
  ) : null;
}
