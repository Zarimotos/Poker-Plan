import { useInfiniteQuery } from "@tanstack/react-query";
import { sessionsApi } from "../../api/sessions/sessions";
import type { SessionFilter } from "../../api/sessions/sessions";
import { useAuthContext } from "../auth/auth-context";

export function useSessionList(filter: SessionFilter) {
  const { auth, runAsHost } = useAuthContext();
  const hostId = auth.user?.id;
  const query = useInfiniteQuery({
    queryKey: ["host", hostId, "session-list", filter],
    enabled: !!hostId,
    refetchOnMount: "always",
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      runAsHost((token) => sessionsApi.list(token, filter, pageParam, signal)),
    getNextPageParam: ({ nextCursor }) => nextCursor ?? undefined,
  });
  const items = new Map(
    query.data?.pages.flatMap((page) =>
      page.items.map((item) => [item.id, item] as const),
    ),
  );
  return {
    items: [...items.values()],
    isLoading: query.isLoading,
    isRefreshing: query.isRefetching,
    hasNextPage: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    error: query.error,
    loadMore: query.fetchNextPage,
    refresh: query.refetch,
  };
}
