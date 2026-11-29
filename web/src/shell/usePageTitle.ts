import { useEffect } from "react";
import { useSession } from "../session/SessionProvider";
import { useProject } from "./project";

/** The browser tab reads page, then project or tenant, then product (§2.11). */
export function usePageTitle(label: string): void {
  const project = useProject();
  const tenant = useSession().me?.tenants.find((t) => t.slug === useSession().tenant?.slug);
  const scope = project?.name ?? tenant?.name;
  useEffect(() => {
    document.title = [label, scope, "frostline"].filter(Boolean).join(" · ");
  }, [label, scope]);
}
