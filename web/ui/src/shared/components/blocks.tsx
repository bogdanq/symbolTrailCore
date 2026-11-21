import { Children, Fragment, type ReactNode } from "react";
import { Separator } from "@base-ui/react/separator";

import { cn } from "@/shared/utils/cn";

type BlocksProps = {
  className?: string;
  children: ReactNode;
};

export function Blocks({ className, children }: BlocksProps) {
  const items = Children.toArray(children);

  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      {items.map((child, index) => (
        <Fragment key={index}>
          {index > 0 ? <Rule /> : null}

          {child}
        </Fragment>
      ))}
    </div>
  );
}

function Rule() {
  return <Separator orientation="vertical" className="h-4 w-px shrink-0 bg-gray-300" />;
}
