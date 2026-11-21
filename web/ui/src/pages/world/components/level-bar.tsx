import { Toggle } from "@base-ui/react/toggle";
import { Toolbar } from "@base-ui/react/toolbar";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import type { WorldLevel } from "../utils/level";

const LEVELS: readonly { id: WorldLevel; label: string }[] = [
  { id: "repos", label: "Репозитории" },
  { id: "files", label: "Файлы" },
  { id: "repo-cycles", label: "Циклы между репозиториями" },
  { id: "cycles", label: "Циклы между файлами" },
  { id: "links", label: "Вершины" },
];

const pressed = cn(
  "data-[pressed]:border-blue-200 data-[pressed]:bg-blue-50",
  "data-[pressed]:text-blue-700",
  "aria-pressed:border-blue-200 aria-pressed:bg-blue-50",
  "aria-pressed:text-blue-700",
);

type LevelBarProps = {
  className?: string;
  level: WorldLevel;
  onLevel: (level: WorldLevel) => void;
};

export function LevelBar({ className, level, onLevel }: LevelBarProps) {
  return (
    <Toolbar.Root className={cn("flex flex-wrap gap-2", className)}>
      {LEVELS.map((item) => (
        <Toggle
          key={item.id}
          pressed={level === item.id}
          className={cn(surface.control, pressed)}
          onPressedChange={(next) => {
            if (next) {
              onLevel(item.id);
            }
          }}
        >
          {item.label}
        </Toggle>
      ))}
    </Toolbar.Root>
  );
}
