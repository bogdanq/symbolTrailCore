import { Toggle } from "@base-ui/react/toggle";
import { Toolbar } from "@base-ui/react/toolbar";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import type { RepoView } from "../utils/address";

const VIEWS: readonly { id: RepoView; label: string }[] = [
  { id: "map", label: "Карта" },
  { id: "heat", label: "Теплокарта" },
  { id: "cycles", label: "Циклы между файлами" },
];

const pressed = cn(
  "border-blue-200 bg-blue-50 text-[13px] text-blue-700",
  "data-[pressed]:border-blue-200 data-[pressed]:bg-blue-50",
  "data-[pressed]:text-blue-700",
  "aria-pressed:border-blue-200 aria-pressed:bg-blue-50",
  "aria-pressed:text-blue-700",
);

type ViewBarProps = {
  className?: string;
  view: RepoView;
  onView: (view: RepoView) => void;
};

export function ViewBar({ className, view, onView }: ViewBarProps) {
  return (
    <Toolbar.Root className={cn("flex flex-wrap gap-2", className)}>
      {VIEWS.map((item) => (
        <Toggle
          key={item.id}
          pressed={view === item.id}
          className={cn(surface.control, "text-[13px]", view === item.id && pressed)}
          onPressedChange={(next) => {
            if (next) {
              onView(item.id);
            }
          }}
        >
          {item.label}
        </Toggle>
      ))}
    </Toolbar.Root>
  );
}
