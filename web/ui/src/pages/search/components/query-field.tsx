import { Button } from "@base-ui/react/button";
import { Combobox } from "@base-ui/react/combobox";
import type { Suggestion } from "@/api/search/types";
import { useQueryField } from "@/pages/search/hooks/use-query-field";
import type { QueryFieldBindings } from "@/pages/search/types/query-field";
import { ClearButton } from "@/shared/components/input";
import { surface } from "@/shared/constants/surface";
import { filterLabel } from "@/shared/search/query";
import type { FilterKind, TokenKind } from "@/shared/types/search";
import { cn } from "@/shared/utils/cn";

type QueryFieldProps = QueryFieldBindings & {
  className?: string;
  loading: boolean;
};

const itemClass = cn(
  "flex w-full items-center justify-between gap-3 rounded-md px-3 py-1.5",
  "text-left text-[13px] text-gray-700 outline-none",
  "data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700",
);

export function QueryField({
  className,
  loading,
  editor,
  suggestions,
  inputRef,
  onEdit,
  onCommit,
}: QueryFieldProps) {
  const field = useQueryField({
    editor,
    suggestions,
    inputRef,
    onEdit,
    onCommit,
  });

  return (
    <Combobox.Root<Suggestion>
      items={suggestions.items}
      inputValue={editor.draft}
      onInputValueChange={field.onDraft}
      value={null}
      onValueChange={field.onSelect}
      itemToStringLabel={field.label}
      isItemEqualToValue={field.equal}
      filter={null}
      open={field.open}
      onOpenChange={field.onOpenChange}
      onItemHighlighted={field.onHighlight}
      openOnInputClick
      autoHighlight
    >
      <div
        ref={field.fieldRef}
        className={cn(
          surface.panel,
          "flex flex-wrap items-center gap-2 p-2",
          "focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20",
          className,
        )}
      >
        {editor.tokens.map((token, index) => (
          <span
            key={`${token.kind}:${token.value}:${index}`}
            className={cn(
              surface.badge,
              field.allSelected && "border-blue-500 ring-2 ring-blue-500/20",
            )}
          >
            {token.kind === "term" ? null : (
              <span className="font-medium text-gray-500">
                {filterLabel(token.kind)}
              </span>
            )}
            <span className={token.kind === "file" ? "font-mono" : undefined}>
              {token.value}
            </span>
            <Button
              type="button"
              className={cn(
                "rounded-sm text-gray-500 hover:text-gray-900",
                "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
              )}
              aria-label={removeLabel(token.kind, token.value)}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                field.remove(index);
              }}
            >
              ×
            </Button>
          </span>
        ))}
        <div
          className={cn(
            "flex items-center gap-1",
            editor.pending ? surface.badge : "min-w-48 flex-1",
            field.allSelected && "border-blue-500 ring-2 ring-blue-500/20",
          )}
        >
          {editor.pending ? (
            <span className="shrink-0 font-medium text-gray-500">
              {filterLabel(editor.pending)}:
            </span>
          ) : null}
          <Combobox.Input
            ref={inputRef}
            aria-label="Поиск"
            aria-busy={loading}
            placeholder={placeholder(editor.pending)}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            className={cn(
              "min-w-0 bg-transparent py-1 text-[13px] text-gray-900",
              "outline-none placeholder:text-gray-400",
              editor.pending ? "w-36" : "w-full",
            )}
            onKeyDown={field.onKeyDown}
            onSelect={field.onSelectInput}
            onMouseDown={field.deselect}
          />
        </div>
        {loading ? (
          <span
            role="status"
            aria-label="Выполняется поиск"
            className="flex shrink-0 items-center"
          >
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-gray-200 border-t-blue-600 motion-reduce:animate-none"
            />
            <span className="sr-only">Выполняется поиск…</span>
          </span>
        ) : null}

        {field.canClear ? (
          <ClearButton className="shrink-0" onClear={field.clear} />
        ) : null}
      </div>
      <Combobox.Portal>
        <Combobox.Positioner
          className="z-50"
          anchor={field.fieldRef}
          side="bottom"
          align="start"
          sideOffset={4}
        >
          <Combobox.Popup
            onScroll={field.onScroll}
            className={cn(
              surface.popup,
              "max-h-80 w-[var(--anchor-width)] overflow-auto p-1 outline-none",
            )}
          >
            <Combobox.List>
              {(item: Suggestion) => (
                <Combobox.Item key={item.id} value={item} className={itemClass}>
                  <span className="truncate">{item.label}</span>
                  <span className="shrink-0 text-[13px] text-gray-500">
                    {item.hint}
                  </span>
                </Combobox.Item>
              )}
            </Combobox.List>

            <Combobox.Status className="text-[13px] text-gray-500">
              {suggestions.loading ? (
                <span className="block px-3 py-2">загрузка подсказок…</span>
              ) : null}
            </Combobox.Status>

            {suggestions.error ? (
              <div className="px-3 py-2 text-[13px] text-red-700" role="alert">
                {suggestions.error}
                <Button
                  type="button"
                  className={cn(surface.control, "ml-2 px-2 py-1")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={suggestions.retry}
                >
                  повторить загрузку подсказок
                </Button>
              </div>
            ) : null}

            {suggestions.end && suggestions.items.length > 0 ? (
              <p className="px-3 py-2 text-[13px] text-gray-500">
                все подсказки загружены
              </p>
            ) : null}

            {suggestions.overflowNote ? (
              <p className="px-3 py-2 text-[13px] text-gray-500">
                {suggestions.overflowNote}
              </p>
            ) : null}

            {suggestions.emptyLabel ? (
              <Combobox.Empty className="px-3 py-2 text-[13px] text-gray-500">
                {suggestions.emptyLabel}
              </Combobox.Empty>
            ) : null}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

function placeholder(pending: FilterKind | null): string {
  if (pending === "world") {
    return "имя индекса";
  }

  if (pending === "repo") {
    return "имя репозитория";
  }

  if (pending === "file") {
    return "путь";
  }

  return "символ, индекс:, репо:, файл:";
}

function removeLabel(kind: TokenKind, value: string): string {
  if (kind === "term") {
    return `убрать ${value}`;
  }

  return `убрать ${filterLabel(kind)} ${value}`;
}
