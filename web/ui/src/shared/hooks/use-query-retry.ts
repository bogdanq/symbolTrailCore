import { useCallback } from "react";

type RetryableQuery = {
  refetch: () => Promise<unknown>;
};

export function useQueryRetry({ refetch }: RetryableQuery) {
  return useCallback(() => {
    void refetch();
  }, [refetch]);
}
