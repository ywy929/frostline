// The project read (§3.1): the site status read, the tenant's types and the latest readings
// in batches of 100, assembled into the devices page's rows.
import type { Api } from "./client";
import { expectedDefrost, fetchAllPages, fetchLatest, rowsOf, type DeviceType, type SiteStatus } from "./devices";

const TYPE: DeviceType = {
  id: "t-ctl",
  name: "Refrigeration controller",
  kind: "controller",
  service: "freezing",
  lead: ["air.temperature"],
  channels: [
    { key: "air.temperature", dataType: "number", unit: "°C" },
    { key: "defrost.active", dataType: "boolean", kind: "state", stateWords: ["off", "defrosting"] },
  ],
  reportingIntervalSeconds: 60,
  staleAfterSeconds: null,
};

function status(devices: Partial<SiteStatus["devices"][number]>[]): SiteStatus {
  return {
    serverNow: "2026-11-29T14:00:00Z",
    site: { id: "s1", name: "Eastgate", timezone: "Europe/London" },
    truncated: false,
    alarms: [],
    devices: devices.map((d, i) => ({
      id: `d${i}`,
      name: `Device ${i}`,
      externalId: `ext-${i}`,
      zone: { id: "z1", name: "Freezer 1" },
      type: "Refrigeration controller",
      typeId: "t-ctl",
      inService: true,
      lastReportAt: "2026-11-29T13:59:00Z",
      secondsSinceLastReport: 60,
      liveness: "reporting",
      livenessReason: null,
      plan: null,
      flags: [],
      intervalSeconds: 60,
      thresholdSeconds: 180,
      thresholdFrom: "interval",
      consecutivePullFailures: null,
      ...d,
    })),
  };
}

describe("fetching", () => {
  test("latest readings go in batches of 100", async () => {
    const calls: string[][] = [];
    const api = {
      get: async (_path: string, params?: Record<string, unknown>) => {
        const ids = params!.deviceId as string[];
        calls.push(ids);
        return { items: ids.map((id) => ({ deviceId: id, readings: [] })), missing: [] };
      },
    } as unknown as Api;
    const ids = Array.from({ length: 250 }, (_, i) => `d${i}`);
    const out = await fetchLatest(api, ids);
    expect(calls.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(out.size).toBe(250);
  });

  test("no devices, no request", async () => {
    const api = { get: async () => { throw new Error("no"); } } as unknown as Api;
    expect((await fetchLatest(api, [])).size).toBe(0);
  });

  test("every page of a list is walked, and a failed page fails the whole", async () => {
    const pages: Record<string, { items: number[]; nextCursor: string | null }> = {
      "": { items: [1, 2], nextCursor: "c2" },
      c2: { items: [3], nextCursor: null },
    };
    const api = { get: async (_p: string, q?: Record<string, unknown>) => pages[(q?.cursor as string) ?? ""] } as unknown as Api;
    expect(await fetchAllPages<number>(api, "/api/v1/device-types")).toEqual([1, 2, 3]);
    const broken = { get: async (_p: string, q?: Record<string, unknown>) => (q?.cursor ? Promise.reject(new Error("x")) : pages[""]) } as unknown as Api;
    await expect(fetchAllPages(broken, "/api/v1/device-types")).rejects.toThrow("x");
  });
});

describe("rows", () => {
  test("each device takes its type's kind and service, and its own measured defrost", () => {
    const latest = new Map([["d0", new Map([["defrost.active", { key: "defrost.active", ts: "2026-11-29T13:59:00Z", value: true }]])]]);
    const [row] = rowsOf(status([{}]), new Map([[TYPE.id, TYPE]]), latest, new Map([["z1", false]]));
    expect(row).toMatchObject({ id: "d0", kind: "controller", service: "freezing", measured: true, expected: false, typeName: "Refrigeration controller" });
  });

  test("a type that declares no defrost has neither side", () => {
    const plain: DeviceType = { ...TYPE, id: "t-probe", kind: "probe", channels: [{ key: "air.temperature", dataType: "number" }] };
    const [row] = rowsOf(status([{ typeId: "t-probe" }]), new Map([[plain.id, plain]]), new Map(), new Map([["z1", true]]));
    expect([row!.expected, row!.measured]).toEqual([null, null]);
  });

  test("a type not loaded yet leaves kind and service unknown, not wrong", () => {
    const [row] = rowsOf(status([{}]), new Map(), new Map(), new Map());
    expect([row!.kind, row!.service]).toEqual([null, null]);
  });
});

describe("the schedule's expected defrost", () => {
  const steps = [
    { at: "06:00", command: "set_setpoint", params: { value: -20 } },
    { at: "14:00", command: "start_defrost", params: { minutes: 45 } },
    { at: "22:00", command: "start_defrost", params: {} },
  ];
  const at = (iso: string) => new Date(iso);

  test("inside a defrost step's minutes: defrosting", () => {
    expect(expectedDefrost(steps, "Europe/London", at("2026-11-29T14:30:00Z"))).toBe(true);
  });

  test("after its minutes, or before any: not", () => {
    expect(expectedDefrost(steps, "Europe/London", at("2026-11-29T14:45:00Z"))).toBe(false);
    expect(expectedDefrost(steps, "Europe/London", at("2026-11-29T05:00:00Z"))).toBe(false);
  });

  test("a step without minutes lasts 30, and runs past midnight", () => {
    expect(expectedDefrost(steps, "Europe/London", at("2026-11-29T22:29:00Z"))).toBe(true);
    expect(expectedDefrost(steps, "Europe/London", at("2026-11-29T22:31:00Z"))).toBe(false);
    const late = [{ at: "23:50", command: "start_defrost", params: {} }];
    expect(expectedDefrost(late, "Europe/London", at("2026-11-30T00:10:00Z"))).toBe(true);
  });

  test("steps are in the project's local time", () => {
    // 14:00 in Singapore is 06:00Z.
    expect(expectedDefrost(steps, "Asia/Singapore", at("2026-11-29T06:10:00Z"))).toBe(true);
  });
});
