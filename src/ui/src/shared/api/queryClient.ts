import { rearmSessionLost } from '@shared/auth/sessionLost';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // A failed background refetch keeps what is on screen: an error state would replace open
    // forms. 403 and 404 stay errors, because what the person may no longer see has to go.
    onError: (error, query) => {
      const { status } = error as { status?: number };
      if (query.state.data === undefined || status === 403 || status === 404) return;
      query.setState({ status: 'success', error: null });
    },
  }),
  // A mutation is the user doing something, so a closed session dialog may come back.
  mutationCache: new MutationCache({ onMutate: rearmSessionLost }),
  defaultOptions: {
    queries: {
      // Offline, a first load fails and says so, instead of pausing as "pending" without an end.
      networkMode: 'always',
      // Off by default in that mode.
      refetchOnReconnect: true,
      // Data is shared by a household: no staleTime or focus opt-out, so TanStack's defaults
      // refetch it when a page opens and when the app returns to the foreground.
      retry: (failureCount, error) => {
        // Don't retry on 4xx errors
        if (typeof error === 'object' && 'status' in error) {
          const status = error.status as number;
          if (status >= 400 && status < 500) return false;
        }
        return failureCount < 3;
      },
    },
    mutations: {
      // Per-mutation onError handlers render user-facing toasts via the
      // useToast React context, which can't be called outside a component.
      // The global hook is limited to logging so errors are captured even
      // when a call site forgets its own onError.
      onError: (error) => {
        console.error('Mutation error:', error);
      },
    },
  },
});
