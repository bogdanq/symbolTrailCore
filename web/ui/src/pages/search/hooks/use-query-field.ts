import type { ComboboxRootChangeEventDetails } from "@base-ui/react/combobox";
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, SyntheticEvent, UIEvent } from "react";
import type { Suggestion } from "@/api/search/types";
import type { QueryFieldBindings } from "@/pages/search/types/query-field";
import {
  applyDraft,
  applySuggestion,
  backspace,
  clearEditor,
  removeToken,
  submitEditor,
} from "@/pages/search/utils/editor";

const SUGGESTION_SCROLL_THRESHOLD_PX = 48;

export function useQueryField({
  editor,
  suggestions,
  inputRef,
  onEdit,
  onCommit,
}: QueryFieldBindings) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const keyboardHighlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [allSelected, setAllSelected] = useState(false);

  const canClear =
    editor.tokens.length > 0 ||
    editor.pending !== null ||
    editor.draft.length > 0;

  const menu =
    suggestions.items.length > 0 ||
    suggestions.emptyLabel.length > 0 ||
    suggestions.overflowNote.length > 0 ||
    suggestions.loading === true ||
    suggestions.error !== undefined;

  useEffect(() => {
    if (allSelected) {
      inputRef.current?.select();
    }
  }, [allSelected, editor.draft, inputRef]);

  const onDraft = useCallback(
    (value: string, details: ComboboxRootChangeEventDetails) => {
      if (details.reason !== "input-change") {
        details.cancel();

        return;
      }

      keyboardHighlight.current = false;

      const inputType =
        "inputType" in details.event ? details.event.inputType : undefined;

      const periodReplacement =
        inputType !== "insertFromPaste" &&
        inputType !== "insertFromDrop" &&
        editor.draft.endsWith(" ") &&
        value === `${editor.draft.slice(0, -1)}. `;

      // Системная клавиатура может заменить второй пробел точкой без keydown.
      const draft = periodReplacement ? `${editor.draft} ` : value;
      onEdit(applyDraft(editor, draft));
    },
    [editor, onEdit],
  );

  const onSelect = useCallback(
    (item: Suggestion | null, details: ComboboxRootChangeEventDetails) => {
      if (details.reason === "item-press" && item) {
        keyboardHighlight.current = false;

        if (item.kind === "predicate") {
          details.cancel();
        }

        onEdit(applySuggestion(editor, item));
      }
    },
    [editor, onEdit],
  );

  const onSelectInput = useCallback(
    (event: SyntheticEvent<HTMLInputElement>) => {
      const input = event.currentTarget;

      const whole =
        input.value.length > 0 &&
        input.selectionStart === 0 &&
        input.selectionEnd === input.value.length;

      if (whole || input.value.length > 0) {
        setAllSelected(whole);
      }
    },
    [],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (isSelectAll(event)) {
        event.preventDefault();
        blockCombobox(event);
        setAllSelected(true);
        setOpen(false);

        return;
      }

      if (
        allSelected &&
        (event.key === "Backspace" || event.key === "Delete")
      ) {
        event.preventDefault();
        blockCombobox(event);
        setAllSelected(false);
        onCommit(clearEditor());

        return;
      }

      if (allSelected && isTypingKey(event)) {
        event.preventDefault();
        blockCombobox(event);
        setAllSelected(false);

        onEdit({
          tokens: [],
          pending: null,
          draft: event.key === " " ? "" : event.key,
        });

        return;
      }

      if (allSelected && event.key !== "Enter") {
        setAllSelected(false);
      }

      if (event.key === "Backspace" && editor.draft.length === 0) {
        event.preventDefault();
        const next = backspace(editor);

        if (next.tokens.length < editor.tokens.length) {
          onCommit(next);
        }

        else {
          onEdit(next);
        }

        return;
      }

      if (event.key === " " && isTypingKey(event)) {
        const input = event.currentTarget;
        const start = input.selectionStart;

        if (
          start !== null &&
          start === input.selectionEnd &&
          input.value[start - 1] === " "
        ) {
          // Перехватываем второй пробел до системной замены двух пробелов точкой.
          event.preventDefault();
          blockCombobox(event);

          const value = `${input.value.slice(0, start)} ${input.value.slice(start)}`;
          onEdit(applyDraft(editor, value));

          return;
        }
      }

      if (event.key !== "Enter" || event.nativeEvent.isComposing) {
        return;
      }

      if (open && keyboardHighlight.current) {
        return;
      }

      event.preventDefault();
      blockCombobox(event);
      setAllSelected(false);
      setOpen(false);
      onCommit(submitEditor(editor));
    },
    [allSelected, editor, onEdit, onCommit, open],
  );

  const onOpenChange = useCallback(
    (next: boolean, details: { reason: string }) => {
      if (!next && details.reason === "input-change") {
        return;
      }

      setOpen(next);
    },
    [],
  );

  const clear = useCallback(() => {
    setAllSelected(false);
    setOpen(false);
    onCommit(clearEditor());
  }, [onCommit]);

  const remove = useCallback(
    (index: number) => {
      setAllSelected(false);
      onCommit(removeToken(editor, index));
    },
    [editor, onCommit],
  );

  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const list = event.currentTarget;

      if (
        list.scrollHeight - list.scrollTop - list.clientHeight <=
        SUGGESTION_SCROLL_THRESHOLD_PX
      ) {
        suggestions.loadMore?.();
      }
    },
    [suggestions.loadMore],
  );

  const onHighlight = useCallback(
    (item: Suggestion | undefined, details: { reason: string }) => {
      keyboardHighlight.current =
        details.reason === "keyboard" && item !== undefined;

      if (
        details.reason === "keyboard" &&
        item?.id === suggestions.items.at(-1)?.id
      ) {
        suggestions.loadMore?.();
      }
    },
    [suggestions.items, suggestions.loadMore],
  );

  const deselect = useCallback(() => setAllSelected(false), []);

  const label = useCallback((item: Suggestion) => item.label, []);

  const equal = useCallback(
    (left: Suggestion, right: Suggestion) => left.id === right.id,
    [],
  );

  return {
    fieldRef,
    allSelected,
    canClear,
    open: open && menu,
    onDraft,
    onSelect,
    onSelectInput,
    onKeyDown,
    onOpenChange,
    clear,
    remove,
    deselect,
    onScroll,
    onHighlight,
    label,
    equal,
  };
}

function isSelectAll(event: KeyboardEvent<HTMLInputElement>): boolean {
  if (event.altKey || event.shiftKey || event.repeat) {
    return false;
  }

  return event.key.toLowerCase() === "a" && (event.metaKey || event.ctrlKey);
}

function isTypingKey(event: KeyboardEvent<HTMLInputElement>): boolean {
  return (
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.nativeEvent.isComposing &&
    event.key.length === 1
  );
}

function blockCombobox(event: KeyboardEvent<HTMLInputElement>): void {
  const preventable = event as KeyboardEvent<HTMLInputElement> & {
    preventBaseUIHandler?: () => void;
  };

  preventable.preventBaseUIHandler?.();
}
