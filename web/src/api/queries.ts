// Every live surface polls; nothing is pushed (§1.5). Nothing refreshes while the tab is hidden:
// TanStack Query's interval stops when the window loses visibility.
import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";

export const INTERVALS = {
  command: 2_000,
  live: 5_000,
  entity: 10_000,
  list: 30_000,
  slow: 60_000,
} as const;

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        staleTime: 5_000,
        // A refusal or a missing thing will not change on a second try; a hiccup might.
        retry: (count, error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
          return count < 1;
        },
      },
      mutations: { retry: false },
    },
  });
}
