import { Button } from "@base-ui/react/button";
import { Input as KitInput } from "@base-ui/react/input";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

type InputProps = {
  className?: string;
  label: string;
  value: string;
  placeholder?: string;
  onValueChange: (value: string) => void;
};

type ClearButtonProps = {
  className?: string;
  label?: string;
  onClear: () => void;
};

export function Input({
  className,
  label,
  value,
  placeholder,
  onValueChange,
}: InputProps) {
  const filled = value.length > 0;

  return (
    <div className={cn("relative w-full", className)}>
      <KitInput
        aria-label={label}
        value={value}
        placeholder={placeholder}
        className={cn(surface.input, filled && "pr-8")}
        onValueChange={onValueChange}
      />
      {filled ? (
        <ClearButton
          className="absolute top-1/2 right-1.5 -translate-y-1/2"
          onClear={() => {
            onValueChange("");
          }}
        />
      ) : null}
    </div>
  );
}

export function ClearButton({
  className,
  label = "очистить",
  onClear,
}: ClearButtonProps) {
  return (
    <Button
      type="button"
      aria-label={label}
      className={cn(
        "rounded-md p-0.5 text-gray-400",
        "hover:text-gray-700",
        "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
        className,
      )}
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onClear();
      }}
    >
      <ClearIcon />
    </Button>
  );
}

function ClearIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M4 4 12 12" strokeLinecap="round" />
      <path d="M12 4 4 12" strokeLinecap="round" />
    </svg>
  );
}
