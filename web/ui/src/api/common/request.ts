import { throwApi, isApiError, bodyMessage } from "@/api/common/errors";

export async function getJson(
  url: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(url, signal ? { signal } : undefined);
  let body: unknown;

  try {
    body = await response.json();
  }

  catch {
    signal?.throwIfAborted();

    body = undefined;
  }

  if (isApiError(body)) {
    throwApi(body);
  }

  if (response.status === 404) {
    throw new Error("не найдено");
  }

  if (!response.ok || body === undefined) {
    const message = bodyMessage(body) ?? "срез не разобран";

    throw new Error(`${message} (${response.status})`);
  }

  return body;
}
