import { Button } from "@base-ui/react/button";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import type { GraphHome } from "./types";
import { ZOOM_STEP } from "./viewport";

export function GraphControls({
  home,
  onHome,
  onZoom,
}: {
  home?: GraphHome;
  onHome: (home: GraphHome) => void;
  onZoom: (factor: number) => void;
}) {
  return (
    <div
      className={cn(
        surface.panel,
        "absolute bottom-3 right-3 z-10 flex gap-1 p-1",
      )}
    >
      {home ? (
        <Button
          type="button"
          aria-label="центрировать"
          className={cn(
            surface.control,
            "inline-flex size-7 items-center justify-center border-transparent p-0",
          )}
          onClick={() => {
            onHome(home);
          }}
        >
          <LocateIcon />
        </Button>
      ) : null}
      <Button
        type="button"
        className={cn(
          surface.control,
          "inline-flex size-7 items-center justify-center border-transparent p-0",
        )}
        aria-label="ближе"
        onClick={() => onZoom(ZOOM_STEP)}
      >
        +
      </Button>
      <Button
        type="button"
        className={cn(
          surface.control,
          "inline-flex size-7 items-center justify-center border-transparent p-0",
        )}
        aria-label="дальше"
        onClick={() => onZoom(1 / ZOOM_STEP)}
      >
        −
      </Button>
    </div>
  );
}

function LocateIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <circle cx="8" cy="8" r="2.25" />
      <path d="M8 1.5v2.5M8 12v2.5M1.5 8H4M12 8h2.5" strokeLinecap="round" />
    </svg>
  );
}
