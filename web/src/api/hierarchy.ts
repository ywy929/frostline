// sentrel's sites are the console's projects.
import { useQuery } from "@tanstack/react-query";
import { useSession, useSessionStore } from "../session/SessionProvider";
import { INTERVALS } from "./queries";

export interface Project {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  writeLocked: boolean;
  plan: { width: number; height: number } | null;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export function useProjects() {
  const store = useSessionStore();
  const tenant = useSession().tenant?.slug ?? "unknown";
  return useQuery({
    queryKey: ["projects", tenant],
    queryFn: () => store.api.get<Page<Project>>("/api/v1/sites", { limit: 200 }).then((p) => p.items),
    refetchInterval: INTERVALS.slow,
  });
}
