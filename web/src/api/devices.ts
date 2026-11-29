// The project read (§3.1): one fetch of the whole project feeds the tiles, the table and the
// floor plan. sentrel's site status read gives every device with its liveness; the tenant's
// types give the declarations; latest readings come in batches of 100; the zone schedules say
// when a controller should be defrosting.
import { useQuery } from "@tanstack/react-query";
import type { DeviceRow } from "../devices/derive";
import type { ChannelDecl, Flag, Latest } from "../readings";
import { useSession, useSessionStore } from "../session/SessionProvider";
import type { Api } from "./client";
import { INTERVALS } from "./queries";

export interface StatusDevice {
  id: string;
  name: string;
  externalId: string;
  zone: { id: string; name: string } | null;
  type: string;
  typeId: string;
  inService: boolean;
  lastReportAt: string | null;
  secondsSinceLastReport: number | null;
  liveness: "reporting" | "silent" | "unknown";
  livenessReason: string | null;
  plan: { x: number; y: number } | null;
  flags: Flag[];
  intervalSeconds: number | null;
  thresholdSeconds: number | null;
  thresholdFrom: "type" | "interval" | "vendor_feed" | null;
  consecutivePullFailures: number | null;
}

export interface StatusAlarm {
  id: string;
  ruleKey: string;
  severity: string;
  state: string;
  raisedAt: string;
  openForSeconds: number;
  device: { id: string; name: string } | null;
  zone: { id: string; name: string } | null;
}

export interface SiteStatus {
  serverNow: string;
  site: { id: string; name: string; timezone: string };
  devices: StatusDevice[];
  alarms: StatusAlarm[];
  truncated: boolean;
}

export interface DeviceType {
  id: string;
  name: string;
  kind: string | null;
  service: string | null;
  lead: string[];
  channels: ChannelDecl[];
  reportingIntervalSeconds: number | null;
  staleAfterSeconds: number | null;
  alarmRules?: { key: string; condition: string; severity?: string }[];
  commands?: CommandSpec[];
}

export interface CommandSpec {
  name: string;
  params: { key: string; dataType: "number" | "integer" | "boolean"; min?: number | null; max?: number | null }[];
  description?: string | null;
}

interface Step {
  at: string;
  command: string;
  params: Record<string, unknown>;
}

interface Profile {
  id: string;
  deviceTypeId: string;
  steps: Step[];
}

interface Schedule {
  zoneId: string;
  profileId: string;
  enabled: boolean;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export const DEFROST_KEY = "defrost.active";
const DEFROST_MINUTES = 30;
const BATCH = 100;

/** Every page of a list; one failed page fails the whole read (§11.4). */
export async function fetchAllPages<T>(api: Api, path: string, params: Record<string, string> = {}): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<T> = await api.get<Page<T>>(path, { ...params, limit: 200, cursor });
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/** The latest readings of every device, 100 at a time, by device then channel key. */
export async function fetchLatest(api: Api, ids: readonly string[]): Promise<Map<string, Map<string, Latest>>> {
  const out = new Map<string, Map<string, Latest>>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const page = await api.get<{ items: { deviceId: string; readings: Latest[] }[] }>("/api/v1/telemetry/latest", {
      deviceId: ids.slice(i, i + BATCH),
    });
    for (const d of page.items) out.set(d.deviceId, new Map(d.readings.map((r) => [r.key, r])));
  }
  return out;
}

const localMinute = new Map<string, Intl.DateTimeFormat>();

function minuteOfDay(now: Date, zone: string): number {
  let f = localMinute.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
    localMinute.set(zone, f);
  }
  const [h, m] = f.format(now).split(":").map(Number);
  return h! * 60 + m!;
}

/** Whether a day's steps say the controller should be defrosting now, in the project's zone. */
export function expectedDefrost(steps: readonly Step[], zone: string, now: Date): boolean {
  const minute = minuteOfDay(now, zone);
  return steps.some((s) => {
    if (s.command !== "start_defrost") return false;
    const [h, m] = s.at.split(":").map(Number);
    const minutes = typeof s.params.minutes === "number" ? s.params.minutes : DEFROST_MINUTES;
    const since = (minute - (h! * 60 + m!) + 1440) % 1440;
    return since < minutes;
  });
}

/** The page's rows: each device with its type's kind and service, flags, and both defrost sides. */
export function rowsOf(
  status: SiteStatus,
  types: ReadonlyMap<string, DeviceType>,
  latest: ReadonlyMap<string, ReadonlyMap<string, Latest>>,
  expectedByZone: ReadonlyMap<string, boolean>,
): DeviceRow[] {
  return status.devices.map((d) => {
    const type = types.get(d.typeId);
    const defrosts = type?.channels.some((c) => c.key === DEFROST_KEY) ?? false;
    const measured = latest.get(d.id)?.get(DEFROST_KEY)?.value;
    return {
      id: d.id,
      name: d.name,
      externalId: d.externalId,
      zone: d.zone,
      typeId: d.typeId,
      typeName: d.type,
      kind: type?.kind ?? null,
      service: type?.service ?? null,
      inService: d.inService,
      liveness: d.liveness,
      livenessReason: d.livenessReason,
      lastReportAt: d.lastReportAt,
      plan: d.plan,
      flags: d.flags,
      settings: {
        intervalSeconds: d.intervalSeconds,
        thresholdSeconds: d.thresholdSeconds,
        thresholdFrom: d.thresholdFrom,
        pullFailures: d.consecutivePullFailures,
      },
      expected: defrosts && d.zone ? (expectedByZone.get(d.zone.id) ?? null) : null,
      measured: defrosts && typeof measured === "boolean" ? measured : null,
    };
  });
}

/** A short key for a list of ids: any change of membership or order changes it. */
function idsKey(ids: readonly string[]): string {
  let h = 2166136261;
  for (const id of ids) for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return `${ids.length}:${(h >>> 0).toString(36)}`;
}

function useTenant(): string {
  return useSession().tenant?.slug ?? "unknown";
}

export function useSiteStatus(projectId: string | undefined) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["site-status", tenant, projectId],
    queryFn: () => api.get<SiteStatus>(`/api/v1/sites/${projectId}/status`),
    enabled: projectId !== undefined,
    refetchInterval: INTERVALS.list,
  });
}

export function useDeviceTypes() {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["device-types", tenant],
    queryFn: async () => new Map((await fetchAllPages<DeviceType>(api, "/api/v1/device-types")).map((t) => [t.id, t])),
    refetchInterval: INTERVALS.slow,
  });
}

export function useLatest(projectId: string | undefined, ids: readonly string[]) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["latest", tenant, projectId, idsKey(ids)],
    queryFn: () => fetchLatest(api, ids),
    enabled: projectId !== undefined && ids.length > 0,
    refetchInterval: INTERVALS.list,
  });
}

/** Per zone, whether its enabled schedule says its controllers should be defrosting now. */
export function useExpectedDefrost(zone: string | undefined) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["expected-defrost", tenant, zone],
    queryFn: async () => {
      const [schedules, profiles] = await Promise.all([
        fetchAllPages<Schedule>(api, "/api/v1/zone-schedules"),
        fetchAllPages<Profile>(api, "/api/v1/control-profiles"),
      ]);
      const byId = new Map(profiles.map((p) => [p.id, p]));
      const now = new Date();
      return new Map(
        schedules
          .filter((s) => s.enabled && byId.has(s.profileId))
          .map((s) => [s.zoneId, expectedDefrost(byId.get(s.profileId)!.steps, zone ?? "UTC", now)]),
      );
    },
    enabled: zone !== undefined,
    refetchInterval: INTERVALS.list,
  });
}

export interface ZonePlan {
  id: string;
  name: string;
  plan: { x: number; y: number; width: number; height: number } | null;
}

/** The project's zones (the console's sites) with their rectangles on the plan. */
export function useZones(projectId: string | undefined) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["zones", tenant, projectId],
    queryFn: () => fetchAllPages<ZonePlan>(api, `/api/v1/sites/${projectId}/zones`),
    enabled: projectId !== undefined,
    refetchInterval: INTERVALS.slow,
  });
}

export interface Point {
  t: string;
  v: number;
}

/** One device's latest readings, every 10 s while its panel or page is open. */
export function useDeviceLatest(deviceId: string | undefined) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["device-latest", tenant, deviceId],
    queryFn: async () => {
      const r = await api.get<{ readings: Latest[] }>(`/api/v1/devices/${deviceId}/telemetry/latest`);
      return new Map(r.readings.map((x) => [x.key, x]));
    },
    enabled: deviceId !== undefined,
    refetchInterval: INTERVALS.entity,
  });
}

/** Raw samples of one channel over the last ``minutes`` (the 30-minute view and the sparkline),
 * polled every 5 s. The window is taken when each read starts, so every poll moves it. */
export function useHistory(deviceId: string, key: string, minutes: number, enabled = true) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["history", tenant, deviceId, key, minutes],
    queryFn: async () => {
      const to = new Date();
      const from = new Date(to.getTime() - minutes * 60_000);
      const r = await api.get<{ items: { ts: string; value: unknown }[] }>(`/api/v1/devices/${deviceId}/telemetry`, {
        key,
        from: from.toISOString(),
        to: to.toISOString(),
        limit: 1000,
      });
      return r.items.flatMap((p): Point[] => (typeof p.value === "number" ? [{ t: p.ts, v: p.value }] : []));
    },
    enabled,
    refetchInterval: INTERVALS.live,
  });
}

/** Hourly or daily averages of one channel of one device, cut at the project's local day. */
export function useAggregate(siteId: string, deviceId: string, key: string, bucket: "hour" | "day", from: string, to: string, enabled = true) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["aggregate", tenant, siteId, deviceId, key, bucket, from],
    queryFn: async () => {
      const r = await api.get<{ series: { deviceId: string; points: { start: string; value: number }[] }[] }>(
        `/api/v1/sites/${siteId}/telemetry/aggregate`,
        { channel: key, bucket, fn: "avg", from, to, deviceId },
      );
      return (r.series.find((x) => x.deviceId === deviceId)?.points ?? []).map((p): Point => ({ t: p.start, v: p.value }));
    },
    enabled,
    refetchInterval: INTERVALS.slow,
  });
}

export interface ChangeRow {
  id: string;
  entity: "device" | "device_type" | "site" | "channel_flag";
  entityId: string;
  field: string;
  before: unknown;
  after: unknown;
  note: string | null;
  actor: { id: string; kind: "user" | "service" };
  at: string;
}

/** A device's change history, newest first, fifty a page. */
export function useChanges(deviceId: string, cursor: string | null) {
  const api = useSessionStore().api;
  const tenant = useTenant();
  return useQuery({
    queryKey: ["changes", tenant, deviceId, cursor],
    queryFn: () => api.get<{ items: ChangeRow[]; nextCursor: string | null }>("/api/v1/changes", { deviceId, cursor }),
    refetchInterval: INTERVALS.list,
  });
}
