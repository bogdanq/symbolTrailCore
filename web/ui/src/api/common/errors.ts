import type { ApiError } from "@/api/common/types";

export function isApiError(value: unknown): value is ApiError {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  if (!("code" in value) || !("message" in value)) {
    return false;
  }

  if (typeof value.message !== "string") {
    return false;
  }

  return (
    value.code === "missingDb" ||
    value.code === "schemaMismatch" ||
    value.code === "ioError"
  );
}

export function isNotFoundError(error: unknown): boolean {
  if (isApiError(error)) {
    return false;
  }

  return error instanceof Error && error.message === "не найдено";
}

export function throwApi(body: ApiError): never {
  const error = new Error(body.message);

  Object.assign(error, { code: body.code });

  throw error;
}

export function bodyMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("message" in body)) {
    return undefined;
  }

  if (typeof body.message !== "string" || body.message === "") {
    return undefined;
  }

  return body.message;
}
