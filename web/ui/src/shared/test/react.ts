import { Window } from "happy-dom";

const REACT_SETTLE_TIMEOUT_MS = 1_000;

export async function createReactHarness() {
  const window = new Window({ url: "http://localhost/" });
  const original = new Map<string, PropertyDescriptor | undefined>();

  for (const key of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLButtonElement",
    "HTMLFieldSetElement",
    "Element",
    "Node",
    "Document",
    "DocumentFragment",
    "NodeFilter",
    "Event",
    "MouseEvent",
    "WheelEvent",
    "KeyboardEvent",
    "FocusEvent",
    "MutationObserver",
    "ResizeObserver",
    "IntersectionObserver",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    original.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    const value: unknown = Reflect.get(window, key);

    Object.defineProperty(
      globalThis,
      key,
      {
        configurable: true,
        value:
          typeof value === "function" && /^[a-z]/.test(key)
            ? value.bind(window)
            : value,
      },
    );
  }

  original.set(
    "IS_REACT_ACT_ENVIRONMENT",
    Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT"),
  );

  Reflect.set(
    globalThis,
    "IS_REACT_ACT_ENVIRONMENT",
    true,
  );

  const [React, ReactDOM, query, router] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("@tanstack/react-query"),
    import("react-router-dom"),
  ]);

  const container = window.document.createElement("div");
  window.document.body.appendChild(container);
  const root = ReactDOM.createRoot(container as unknown as HTMLElement);

  const client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  async function render(element: React.ReactNode) {
    await React.act(async () => {
      root.render(
        React.createElement(
          query.QueryClientProvider,
          { client },
          element,
        ),
      );
    });
  }

  async function close() {
    await React.act(async () => root.unmount());
    client.clear();
    await window.happyDOM.close();

    for (const [key, descriptor] of original) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(globalThis, key);
      }

      else {
        Object.defineProperty(
          globalThis,
          key,
          descriptor,
        );
      }
    }
  }

  async function waitFor(ready: () => boolean) {
    const deadline = Date.now() + REACT_SETTLE_TIMEOUT_MS;

    while (!ready()) {
      if (Date.now() >= deadline) {
        throw new Error("React state did not settle within one second");
      }

      await React.act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
  }

  return { window, container, client, React, router, render, close, waitFor };
}
