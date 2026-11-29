// sentrel's alarms, read for one project (§7). A change of tab or filter is a new list and starts
// blank; nothing fetched for one filter is shown under another.
import { useQuery } from "@tanstack/react-query";
import { INTERVALS } from "../api/queries";
import { useSession, useSessionStore } from "../session/SessionProvider";

export type AlarmStatus = "active" | "acknowledged" | "shelved" | "cleared";
export type Tab = AlarmStatus | "all";

export interface Alarm {
  id: string;
  kind: "threshold" | "silence" | "gateway_silence" | "feed_failure";
  ruleKey: string;
  severity: "critical" | "major" | "minor" | "warning";
  status: AlarmStatus;
  condition: string | null;
  lastValue: unknown;
  target: { type: "device" | "gateway"; id: string; name: string };
  zoneId: string | null;
  raisedAt: string;
  acknowledgedAt: string | null;
  shelvedUntil: string | null;
  clearedAt: string | null;
  acknowledgedBy: string | null;
  clearedBy: string | null;
  notes: string | null;
}

export const TABS: { key: Tab; label: string; statuses: AlarmStatus[] }[] = [
  { key: "active", label: "Active", statuses: ["active"] },
  { key: "acknowledged", label: "Acknowledged", statuses: ["acknowledged"] },
  { key: "shelved", label: "Shelved", statuses: ["shelved"] },
  { key: "cleared", label: "Cleared", statuses: ["cleared"] },
  { key: "all", label: "All", statuses: ["active", "acknowledged", "shelved", "cleared"] },
];

export interface AlarmFilters {
  tab: Tab;
  severity: string;
  deviceId: string;
  from: string;
  to: string;
}

export const SEVERITY_ORDER = ["critical", "major", "minor", "warning"] as const;

export function useAlarms(projectId: string, f: AlarmFilters, enabled: boolean) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const statuses = (TABS.find((t) => t.key === f.tab) ?? TABS[0]!).statuses;
  return useQuery({
    queryKey: ["alarms", tenant, projectId, f.tab, f.severity, f.deviceId, f.from, f.to],
    queryFn: () =>
      api.get<{ items: Alarm[]; nextCursor: string | null }>("/api/v1/alarms", {
        siteId: projectId,
        status: statuses,
        severity: f.severity ? [f.severity] : undefined,
        deviceId: f.deviceId || undefined,
        from: f.from || undefined,
        to: f.to || undefined,
        limit: 50,
      }),
    enabled,
    refetchInterval: INTERVALS.list,
  });
}

/** The open alarms behind one gateway: a silent gateway's children. */
export function useGatewayChildren(projectId: string, gatewayId: string) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  return useQuery({
    queryKey: ["alarms", tenant, projectId, "gateway", gatewayId],
    queryFn: () =>
      api.get<{ items: Alarm[] }>("/api/v1/alarms", { siteId: projectId, gatewayId, status: ["active", "acknowledged"], limit: 50 }),
    refetchInterval: INTERVALS.list,
  });
}

/** An alarm's kind in words. */
export function kindWords(a: Pick<Alarm, "kind" | "ruleKey">): string {
  if (a.kind === "silence") return "Not reporting";
  if (a.kind === "gateway_silence") return "Gateway silent";
  if (a.kind === "feed_failure") return "Vendor feed failing";
  const words = a.ruleKey.replace(/[_.-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Flood state with hysteresis (§7.8): it starts above 10 new alarms in 10 minutes and ends
 * below 5. Judged on the loaded page only. */
export function floodState(alarms: readonly Alarm[], now: Date, wasFlooding: boolean): { flooding: boolean; count: number } {
  const since = now.getTime() - 10 * 60_000;
  const count = alarms.filter((a) => new Date(a.raisedAt).getTime() >= since).length;
  return { flooding: wasFlooding ? count >= 5 : count > 10, count };
}
