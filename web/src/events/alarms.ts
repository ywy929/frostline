// sentrel's alarms, read for one project (§7). A change of tab or filter is a new list and starts
// blank; nothing fetched for one filter is shown under another.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchAllPages } from "../api/devices";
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
  zoneId: string;
  gatewayId: string;
  from: string;
  to: string;
  cursor: string | null;
}

export const SEVERITY_ORDER = ["critical", "major", "minor", "warning"] as const;

export function useAlarms(projectId: string, f: AlarmFilters, enabled: boolean) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  const statuses = (TABS.find((t) => t.key === f.tab) ?? TABS[0]!).statuses;
  return useQuery({
    queryKey: ["alarms", tenant, projectId, f.tab, f.severity, f.deviceId, f.zoneId, f.gatewayId, f.from, f.to, f.cursor],
    queryFn: () =>
      api.get<{ items: Alarm[]; nextCursor: string | null }>("/api/v1/alarms", {
        siteId: projectId,
        status: statuses,
        severity: f.severity ? [f.severity] : undefined,
        deviceId: f.deviceId || undefined,
        zoneId: f.zoneId || undefined,
        gatewayId: f.gatewayId || undefined,
        from: f.from || undefined,
        to: f.to || undefined,
        cursor: f.cursor,
        limit: 50,
      }),
    enabled,
    refetchInterval: INTERVALS.list,
  });
}

/** The devices behind each of these gateways: a silent gateway's alarm gathers theirs
 * (sentrel's own gatewayId filter matches only alarms on the gateway itself). One query per
 * gateway, through useQueries, so the list may grow and shrink between renders. */
export function useGatewaysDevices(gatewayIds: readonly string[]) {
  const api = useSessionStore().api;
  const tenant = useSession().tenant?.slug ?? "unknown";
  return useQueries({
    queries: gatewayIds.map((gatewayId) => ({
      queryKey: ["gateway-devices", tenant, gatewayId],
      queryFn: async () => new Set((await fetchAllPages<{ id: string }>(api, "/api/v1/devices", { gatewayId })).map((d) => d.id)),
      refetchInterval: INTERVALS.slow,
    })),
  });
}

/** An alarm's kind in words. */
export function kindWords(a: Pick<Alarm, "kind" | "ruleKey">): string {
  if (a.kind === "silence") return "Not reporting";
  if (a.kind === "gateway_silence") return "Gateway silent";
  if (a.kind === "feed_failure") return "Vendor feed failing";
  // sentrel stores a threshold rule's key as "threshold:<key>".
  const words = a.ruleKey.replace(/^threshold:/, "").replace(/[_.-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Flood state with hysteresis (§7.8): it starts above 10 new alarms in 10 minutes and ends
 * below 5. Judged on the loaded page only. */
export function floodState(alarms: readonly Alarm[], now: Date, wasFlooding: boolean): { flooding: boolean; count: number } {
  const since = now.getTime() - 10 * 60_000;
  const count = alarms.filter((a) => new Date(a.raisedAt).getTime() >= since).length;
  return { flooding: wasFlooding ? count >= 5 : count > 10, count };
}

/** A stack of cursors that belongs to one list: a change of key starts it again from the newest
 * in the same render, so no request ever pairs a new filter with an old list's cursor. */
export function useCursors(key: string): [(string | null)[], (update: (s: (string | null)[]) => (string | null)[]) => void] {
  const [state, setState] = useState<{ key: string; cursors: (string | null)[] }>({ key, cursors: [null] });
  const cursors = state.key === key ? state.cursors : [null];
  const set = (update: (s: (string | null)[]) => (string | null)[]) =>
    setState((s) => ({ key, cursors: update(s.key === key ? s.cursors : [null]) }));
  return [cursors, set];
}
