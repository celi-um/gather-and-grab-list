import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

import { errorText } from "@/components/mitbring/shared";
import { ApiError, fetchList, type Item, type ListData } from "@/lib/mitbring-api";

/** A patch that only touches the items of the list. */
export const onItems =
  <T>(patch: (items: Item[], input: T) => Item[]) =>
  (data: ListData, input: T): ListData => ({ ...data, items: patch(data.items, input) });
import { listCacheKey, readCache, writeCache } from "@/lib/storage";

export const listQueryKey = (listId: string) => ["list", listId] as const;
const listMutationKey = (listId: string) => ["listMutation", listId] as const;

const POLL_MS = 8000;

/**
 * The list, stale-while-revalidate: the last copy saved on this device shows at
 * once, a fresh one loads in the background and then every few seconds.
 */
export function useList(listId: string) {
  const queryClient = useQueryClient();
  const queryKey = listQueryKey(listId);
  const mutationKey = listMutationKey(listId);

  // Seed from the device cache after hydration (storage does not exist during SSR).
  useEffect(() => {
    const key = listQueryKey(listId);
    if (queryClient.getQueryData(key)) return;
    const cached = readCache<ListData>(listCacheKey(listId));
    if (cached) queryClient.setQueryData(key, cached.data, { updatedAt: cached.savedAt });
  }, [listId, queryClient]);

  return useQuery({
    queryKey,
    queryFn: async () => {
      const data = await fetchList(listId);
      // Only answers from the sheet are cached, never optimistic guesses.
      writeCache(listCacheKey(listId), data);
      return data;
    },
    // No polling while a change is on its way: a poll that started before the
    // sheet saved it would briefly undo what the guest just did.
    refetchInterval: () => (queryClient.isMutating({ mutationKey }) > 0 ? false : POLL_MS),
    retry: (count, error) => !(error instanceof ApiError) && count < 2,
  });
}

/**
 * A change to the list that shows at once. On error the list goes back to how it
 * was and a toast says so; afterwards the list reloads from the sheet.
 */
export function useListMutation<T>(
  listId: string,
  options: {
    mutationFn: (input: T) => Promise<unknown>;
    patch: (data: ListData, input: T) => ListData;
    success?: (input: T, result: unknown) => string | null;
  },
) {
  const queryClient = useQueryClient();
  const queryKey = listQueryKey(listId);
  const mutationKey = listMutationKey(listId);

  return useMutation({
    mutationKey,
    mutationFn: options.mutationFn,
    onMutate: async (input: T) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ListData>(queryKey);
      queryClient.setQueryData<ListData>(queryKey, (old) =>
        old ? options.patch(old, input) : old,
      );
      return { previous };
    },
    onError: (error, _input, context) => {
      // Rolling back to the snapshot would also undo other changes still on their
      // way; then the reload in onSettled puts the list right instead.
      if (context?.previous && queryClient.isMutating({ mutationKey }) === 1) {
        queryClient.setQueryData(queryKey, context.previous);
      }
      toast.error(errorText(error));
    },
    onSuccess: (result, input) => {
      const message = options.success?.(input, result);
      if (message) toast.success(message);
    },
    onSettled: () => {
      // Reload once the last pending change is saved, not after each one.
      if (queryClient.isMutating({ mutationKey }) !== 1) return undefined;
      return queryClient.invalidateQueries({ queryKey });
    },
  });
}
