import { isApiError } from "@/api/common/errors";
import type { ApiErrorCode } from "@/api/common/types";
import { ScreenError } from "@/shared/components/screen-state";

const API_ERROR_TEXT: Record<ApiErrorCode, string> = {
  missingDb: "Нет базы — соберите граф",
  schemaMismatch: "Схема не совпадает — запустите filegraph",
  ioError: "База не читается",
};

type QueryErrorProps = {
  className?: string;
  error: unknown;
  onRetry: () => void;
};

export function textOf(error: unknown): string {
  if (isApiError(error)) {
    if (error.message !== "") {
      return error.message;
    }

    return API_ERROR_TEXT[error.code];
  }

  if (error instanceof Error && error.message !== "") {
    return error.message;
  }

  if (typeof error === "string" && error !== "") {
    return error;
  }

  return "срез не разобран";
}

export function QueryError({ className, error, onRetry }: QueryErrorProps) {
  return (
    <ScreenError
      className={className}
      message={textOf(error)}
      onRetry={onRetry}
    />
  );
}
