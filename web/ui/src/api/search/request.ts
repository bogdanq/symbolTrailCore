import { isApiError, throwApi } from "../common/errors";
import { isSearchObject } from "./handlers";

export async function getSearchJson(
  url: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch(url, { signal });
  const body: unknown = await response.json();

  if (isApiError(body)) {
    throwApi(body);
  }

  if (!response.ok) {
    throw new Error(
      isSearchObject(body) && typeof body.message === "string"
        ? body.message
        : `ошибка запроса (${response.status})`,
    );
  }

  return body;
}
