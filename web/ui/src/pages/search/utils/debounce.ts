import { SEARCH_DEBOUNCE_MS } from "@/pages/search/constants/search";

export function createSearchDebounce(
  publish: (value: string, immediate: boolean) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  return {
    schedule(value: string): void {
      cancel();

      timer = setTimeout(() => {
        timer = undefined;
        publish(value, false);
      }, SEARCH_DEBOUNCE_MS);
    },
    flush(value: string): void {
      cancel();
      publish(value, true);
    },
    cancel,
  };
}
