import { Checkbox } from "@base-ui/react/checkbox";

import { cn } from "@/shared/utils/cn";

type HideTestProps = {
  className?: string;
  hidden: boolean;
  onHidden: (hidden: boolean) => void;
};

export function HideTest({ className, hidden, onHidden }: HideTestProps) {
  return (
    <label className={cn("flex items-center gap-2 text-[13px] text-gray-700", className)}>
      <Checkbox.Root
        checked={hidden}
        onCheckedChange={onHidden}
        className={cn(
          "flex size-3.5 items-center justify-center rounded-sm",
          "border border-gray-300 bg-white text-white",
          "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
          "data-checked:border-blue-600 data-checked:bg-blue-600",
        )}
      >
        <Checkbox.Indicator className="flex">
          <CheckIcon />
        </Checkbox.Indicator>
      </Checkbox.Root>
      скрыть test
    </label>
  );
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-3"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
