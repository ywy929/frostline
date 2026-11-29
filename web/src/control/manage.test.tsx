// Taking a device in or out of service, flagging its sensors and editing it (phase 5, §3.16, §3.17).
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";

const ALL = ["alarms:read", "hierarchy:read", "telemetry:read", "commands:write", "hierarchy:write", "control:arm"];
const TYPE = {
  id: "t-ctl", name: "Refrigeration controller", kind: "controller", service: "freezing", lead: ["air.temperature"],
  channels: [
    { key: "air.temperature", dataType: "number", unit: "°C", label: "Air" },
    { key: "evaporator.temperature", dataType: "number", unit: "°C", label: "Coil" },
  ],
  reportingIntervalSeconds: 60, staleAfterSeconds: null,
};

interface Knobs {
  scopes?: string[];
  inService?: boolean;
  flags?: unknown[];
  failWrites?: number;
}

function rig(k: Knobs = {}) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  let inService = k.inService ?? true;
  const ok = (b: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(b), { status });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url), "http://x").pathname;
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      writes.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (k.failWrites) return new Response(JSON.stringify({ error: { code: "x", message: "x" } }), { status: k.failWrites });
      if (method === "DELETE") return ok(null, 204);
      if (path.includes("/flags/")) return ok({ channelKey: path.split("/").at(-1), ...(JSON.parse(String(init!.body)) as object), setBy: { id: "u1", kind: "user" }, setAt: new Date().toISOString() });
      const body = JSON.parse(String(init!.body));
      if (typeof body.inService === "boolean") inService = body.inService;
      return ok({});
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: k.scopes ?? ALL, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [{ id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: true, plan: { width: 120, height: 80 } }], nextCursor: null });
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: null }, { id: "z2", name: "Freezer 2", plan: null }], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") {
      return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [{
        id: "c1", name: "Freezer 1 controller", externalId: "eastgate-f1-rc", zone: { id: "z1", name: "Freezer 1" }, type: TYPE.name, typeId: TYPE.id, inService,
        lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: inService ? "reporting" : "unknown", livenessReason: inService ? null : "out_of_service",
        plan: { x: 10, y: 10 }, flags: k.flags ?? [], intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null,
      }] });
    }
    if (path === "/api/v1/device-types") return ok({ items: [TYPE], nextCursor: null });
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, writes, flip: () => (inService = !inService) };
}

async function open(url: string, k?: Knobs) {
  const r = rig(k);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

describe("the in-service switch", () => {
  test("taking a device out asks first, explains, and sends the note", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    await userEvent.click(within(panel).getByRole("button", { name: "Take out of service" }));
    const ask = screen.getByRole("dialog", { name: "Take Freezer 1 controller out of service?" });
    expect(within(ask).getByText(/raises no silence alarms/)).toBeInTheDocument();
    await userEvent.type(within(ask).getByRole("textbox", { name: "Note (optional)" }), "Compressor swap");
    await userEvent.click(within(ask).getByRole("button", { name: "Take out of service" }));
    expect(r.writes).toEqual([{ method: "PATCH", path: "/api/v1/devices/c1", body: { inService: false, note: "Compressor swap" } }]);
  });

  test("returning to service asks too, and sends no empty note", async () => {
    const r = await open("/p/eastgate/devices?device=c1&in=all", { inService: false });
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    await userEvent.click(within(panel).getByRole("button", { name: "Return to service" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Return to service" }));
    expect(r.writes.map((w) => w.body)).toEqual([{ inService: true }]);
  });

  test("a note is at most 500 characters, counted as sentrel counts them", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    await userEvent.click(within(panel).getByRole("button", { name: "Take out of service" }));
    const ask = screen.getByRole("dialog");
    const box = within(ask).getByRole("textbox", { name: "Note (optional)" });
    await userEvent.click(box);
    await userEvent.paste("👍🏽".repeat(250)); // two code points each: what sentrel's limit counts
    expect(within(ask).getByText("500 of 500")).toBeInTheDocument();
    await userEvent.paste("x");
    expect(within(ask).getByText("The note is 1 character too long.")).toBeInTheDocument();
    expect(within(ask).getByRole("button", { name: "Take out of service" })).toBeDisabled();
    expect(r.writes).toEqual([]);
  });

  test("a poll that flips the device closes the form", async () => {
    const r = await open("/p/eastgate/devices?device=c1");
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    await userEvent.click(within(panel).getByRole("button", { name: "Take out of service" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    r.flip();
    await act(() => r.queries.refetchQueries({ queryKey: ["site-status"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("without the permission it says which access it needs", async () => {
    await open("/p/eastgate/devices?device=c1", { scopes: ["alarms:read", "hierarchy:read", "telemetry:read"] });
    const panel = await screen.findByRole("complementary", { name: "Freezer 1 controller" });
    expect(within(panel).getByRole("button", { name: "Take out of service" })).toBeDisabled();
    expect(within(panel).getByText("Needs permission to change devices.")).toBeInTheDocument();
  });
});

describe("sensor flags", () => {
  test("a sensor is flagged with a note and cleared", async () => {
    const r = await open("/p/eastgate/devices/c1");
    const quality = await screen.findByRole("region", { name: "Sensor quality" });
    const air = within(quality).getByRole("row", { name: /Air/ });
    await userEvent.click(within(air).getByRole("button", { name: "Flag" }));
    await userEvent.selectOptions(within(air).getByRole("combobox", { name: "State" }), "uncalibrated");
    await userEvent.type(within(air).getByRole("textbox", { name: "Note" }), "Drifts 2 °C");
    await userEvent.click(within(air).getByRole("button", { name: "Save" }));
    expect(r.writes).toEqual([{ method: "PUT", path: "/api/v1/devices/c1/flags/air.temperature", body: { state: "uncalibrated", note: "Drifts 2 °C" } }]);
  });

  test("a flag on a sensor the model no longer declares is listed and can be cleared", async () => {
    const r = await open("/p/eastgate/devices/c1", { flags: [{ channelKey: "old.probe", state: "faulty", note: "gone", setBy: { id: "u1", kind: "user" }, setAt: new Date().toISOString() }] });
    const quality = await screen.findByRole("region", { name: "Sensor quality" });
    const old = within(quality).getByRole("row", { name: /no longer declared/ });
    await userEvent.click(within(old).getByRole("button", { name: "Clear" }));
    expect(r.writes).toEqual([{ method: "DELETE", path: "/api/v1/devices/c1/flags/old.probe", body: null }]);
  });

  test("a failed save shows on its own row", async () => {
    await open("/p/eastgate/devices/c1", { failWrites: 503 });
    const quality = await screen.findByRole("region", { name: "Sensor quality" });
    const coil = within(quality).getByRole("row", { name: /Coil/ });
    await userEvent.click(within(coil).getByRole("button", { name: "Flag" }));
    await userEvent.click(within(coil).getByRole("button", { name: "Save" }));
    expect(await within(coil).findByText("The flag could not be saved. Try again.")).toBeInTheDocument();
  });
});

describe("the edit form", () => {
  async function form(k?: Knobs) {
    const r = await open("/p/eastgate/devices/c1", k);
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    return { r, f: screen.getByRole("form", { name: "Edit details" }) };
  }

  test("only what changed is sent", async () => {
    const { r, f } = await form();
    const name = within(f).getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Freezer 1 main controller");
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(r.writes).toEqual([{ method: "PATCH", path: "/api/v1/devices/c1", body: { name: "Freezer 1 main controller" } }]);
  });

  test("a place on the plan is both coordinates or neither, inside the plan", async () => {
    const { r, f } = await form();
    await userEvent.clear(within(f).getByRole("spinbutton", { name: "x (m)" }));
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(within(f).getByText("Give both coordinates, or clear both.")).toBeInTheDocument();
    await userEvent.type(within(f).getByRole("spinbutton", { name: "x (m)" }), "500");
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(within(f).getByText("The place must be inside the plan: x 0 to 120, y 0 to 80.")).toBeInTheDocument();
    await userEvent.clear(within(f).getByRole("spinbutton", { name: "x (m)" }));
    await userEvent.clear(within(f).getByRole("spinbutton", { name: "y (m)" }));
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(r.writes.map((w) => w.body)).toEqual([{ plan: null }]);
  });

  test("a locked project does not block an edit", async () => {
    const { r, f } = await form();
    await userEvent.selectOptions(within(f).getByRole("combobox", { name: "Site" }), "z2");
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(r.writes.map((w) => w.body)).toEqual([{ zoneId: "z2" }]);
  });

  test("a refusal is worded by its cause", async () => {
    const { f } = await form({ failWrites: 422 });
    const name = within(f).getByRole("textbox", { name: "Name" });
    await userEvent.type(name, "x");
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(await within(f).findByText("The details were not accepted. Check them and try again.")).toBeInTheDocument();
  });
});
