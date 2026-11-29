// Findings from the phase 5 review, each pinned before its fix.
import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRoutes, Providers } from "../App";
import { SessionStore } from "../session/session";
import { memoryStorage } from "../session/storage";
import { lifecycle } from "./lifecycle";

const ALL = ["alarms:read", "hierarchy:read", "telemetry:read", "commands:write", "hierarchy:write", "control:arm"];
const CTL = {
  id: "t-ctl", name: "Refrigeration controller", kind: "Controller", service: "Refrigeration", lead: ["air.temperature"],
  channels: [{ key: "air.temperature", dataType: "number", unit: "°C", label: "Air" }, { key: "control.setpoint", dataType: "number", unit: "°C", label: "Setpoint" }],
  commands: [{ name: "set_setpoint", params: [{ key: "value", dataType: "number", min: -30, max: 10 }] }, { name: "start_defrost", params: [] }],
  reportingIntervalSeconds: 60, staleAfterSeconds: null,
};

function dev(id: string, over: Record<string, unknown> = {}) {
  return {
    id, name: `Device ${id}`, externalId: `e-${id}`, zone: { id: "z1", name: "Freezer 1" }, type: "t", typeId: "t-ctl", inService: true,
    lastReportAt: new Date().toISOString(), secondsSinceLastReport: 5, liveness: "reporting", livenessReason: null, plan: { x: 1, y: 1 }, flags: [],
    intervalSeconds: 60, thresholdSeconds: 180, thresholdFrom: "interval", consecutivePullFailures: null, ...over,
  };
}

interface Server {
  answer?: (id: string, n: number) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;
  devices?: Record<string, unknown>[];
  locked?: () => boolean;
  commandsList?: () => unknown[];
}

function rig(server: Server = {}) {
  const posts: { path: string; body: unknown }[] = [];
  const state = { devices: server.devices ?? Array.from({ length: 12 }, (_, i) => dev(`c${i}`)) };
  const ok = (b: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(b), { status });
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url), "http://x");
    const path = u.pathname;
    const m = /^\/api\/v1\/devices\/([^/]+)\/commands$/.exec(path);
    if (m && init?.method === "POST") {
      posts.push({ path, body: JSON.parse(String(init.body)) });
      const a = server.answer ? await server.answer(m[1]!, posts.length) : { status: 201, body: { status: "dispatched" } };
      return ok({ id: `cmd${posts.length}`, name: (posts.at(-1)!.body as { name: string }).name, params: {}, retryable: null, error: null, createdAt: new Date().toISOString(), ...(a.body as object) }, a.status);
    }
    if (init?.method && init.method !== "GET") {
      posts.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
      return ok({});
    }
    if (path === "/api/v1/auth/me") return ok({ kind: "user", id: "u1", tenant: { id: "t1", slug: "northwind" }, scopes: ALL, platformAdmin: false, role: "admin", tenants: [{ id: "t1", slug: "northwind", name: "Northwind", role: "admin" }] });
    if (path === "/api/v1/sites") return ok({ items: [
      { id: "s1", slug: "eastgate", name: "Eastgate", timezone: "Europe/London", writeLocked: server.locked?.() ?? false, plan: { width: 120, height: 80 } },
      { id: "s2", slug: "westgate", name: "Westgate", timezone: "Europe/London", writeLocked: false, plan: null },
    ], nextCursor: null });
    if (path === "/api/v1/sites/s1/status") return ok({ serverNow: new Date().toISOString(), site: { id: "s1", name: "Eastgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: state.devices });
    if (path === "/api/v1/sites/s2/status") return ok({ serverNow: new Date().toISOString(), site: { id: "s2", name: "Westgate", timezone: "Europe/London" }, alarms: [], truncated: false, devices: [] });
    if (path === "/api/v1/sites/s1/zones") return ok({ items: [{ id: "z1", name: "Freezer 1", plan: null }, { id: "z2", name: "Freezer 2", plan: null }], nextCursor: null });
    if (path === "/api/v1/device-types") return ok({ items: [CTL], nextCursor: null });
    if (path === "/api/v1/commands") return ok({ items: server.commandsList?.() ?? [], nextCursor: null });
    return ok({ items: [], nextCursor: null });
  }) as typeof fetch;
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const store = new SessionStore({ fetchImpl, storage: memoryStorage({ "frostline.token": "tok" }), queries });
  return { store, queries, posts, state };
}

async function open(url: string, server?: Server) {
  const r = rig(server);
  window.history.replaceState({}, "", url);
  await act(() => r.store.restore());
  render(<Providers store={r.store} queries={r.queries}><AppRoutes /></Providers>);
  return r;
}

async function startJob(ids: string[], value = "-21") {
  await screen.findByRole("region", { name: "Devices" });
  await waitFor(() => expect(screen.getByRole("row", { name: "Device c0" })).toHaveTextContent("Controller"));
  for (const id of ids) await userEvent.click(screen.getByRole("checkbox", { name: `Select Device ${id}` }));
  await userEvent.click(screen.getByRole("button", { name: "Set the setpoint…" }));
  const job = screen.getByRole("dialog");
  await userEvent.type(within(job).getByRole("spinbutton"), value);
  await userEvent.click(within(job).getByRole("button", { name: "Start" }));
  return job;
}

describe("the bulk job reads sentrel's answer (C1)", () => {
  test("a command sentrel rejected counts as failed, and enough of them stop the job", async () => {
    await open("/p/eastgate/devices", { answer: () => ({ status: 201, body: { status: "rejected", retryable: false, error: { class: "permanent", message: "Refused" } } }) });
    const job = await startJob(Array.from({ length: 12 }, (_, i) => `c${i}`));
    expect(await within(job).findByText(/Stopped: more than one in five attempts failed\. 0 sent, 12 failed/)).toBeInTheDocument();
  });

  test("a rejection because the lock landed at send time skips the rest as locked", async () => {
    await open("/p/eastgate/devices", { answer: (_id, n) => (n >= 3 ? { status: 201, body: { status: "rejected", retryable: false, error: { class: "write_locked", message: "Locked" } } } : { status: 201, body: { status: "dispatched" } }) });
    const job = await startJob(["c0", "c1", "c2", "c3", "c4", "c5"]);
    expect(await within(job).findByText(/Stopped: the project was locked/)).toBeInTheDocument();
    expect(within(job).getByText(/0 failed/)).toBeInTheDocument();
  });
});

describe("a stopped job accounts for every device (I2)", () => {
  test("devices never started are listed as not run", async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await open("/p/eastgate/devices", { answer: async () => { await gate; return { status: 201, body: { status: "dispatched" } }; } });
    const job = await startJob(["c0", "c1", "c2", "c3", "c4", "c5"]);
    await userEvent.click(within(job).getByRole("button", { name: "Stop" }));
    release();
    expect(await within(job).findByText(/Stopped\. 4 sent, 0 failed, 0 skipped, 2 not run\./)).toBeInTheDocument();
    expect(within(job).getByText("Device c5: not run")).toBeInTheDocument();
  });
});

describe("leaving stops a job (I1)", () => {
  test("nothing more is sent after the page is left", async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const r = await open("/p/eastgate/devices", { answer: async () => { await gate; return { status: 201, body: { status: "dispatched" } }; } });
    await startJob(Array.from({ length: 10 }, (_, i) => `c${i}`));
    expect(r.posts).toHaveLength(4);
    await userEvent.click(screen.getByRole("link", { name: "Overview" }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(r.posts).toHaveLength(4);
  });

  test("switching project closes the job and clears the selection", async () => {
    await open("/p/eastgate/devices", { answer: () => new Promise(() => {}) });
    await startJob(["c0"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Project" }), "westgate");
    await screen.findByRole("heading", { name: "Devices" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("region", { name: "Selection" })).toBeNull();
  });
});

describe("the panel belongs to its device (I3)", () => {
  test("another device's panel does not inherit the last command", async () => {
    await open("/p/eastgate/devices?device=c0", { devices: [dev("c0"), dev("c1")] });
    const card = await screen.findByRole("region", { name: "Commands" });
    await userEvent.click(within(card).getByRole("button", { name: "Start a defrost" }));
    await within(card).findByText(/Start a defrost:/);
    fireEvent.keyDown(screen.getByRole("row", { name: "Device c1" }), { key: " " });
    await screen.findByRole("complementary", { name: "Device c1" });
    expect(within(screen.getByRole("region", { name: "Commands" })).queryByText(/Start a defrost:/)).toBeNull();
  });
});

describe("edits compare with the form as it opened (I4, I8)", () => {
  test("a rename made elsewhere while the form is open is not undone", async () => {
    const r = await open("/p/eastgate/devices/c0", { devices: [dev("c0")] });
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    r.state.devices = [dev("c0", { name: "Renamed elsewhere" })];
    await act(() => r.queries.refetchQueries({ queryKey: ["site-status"] }));
    const f = screen.getByRole("form", { name: "Edit details" });
    await userEvent.selectOptions(within(f).getByRole("combobox", { name: "Site" }), "z2");
    await userEvent.click(within(f).getByRole("button", { name: "Save" }));
    expect(r.posts.map((p) => p.body)).toEqual([{ zoneId: "z2" }]);
  });

  test("editing a flag starts from the flag as it is now", async () => {
    const flag = (note: string, state: string) => ({ channelKey: "air.temperature", state, note, setBy: { id: "u1", kind: "user" }, setAt: new Date().toISOString() });
    const r = await open("/p/eastgate/devices/c0", { devices: [dev("c0", { flags: [flag("first", "faulty")] })] });
    await screen.findByRole("region", { name: "Sensor quality" });
    r.state.devices = [dev("c0", { flags: [flag("second", "uncalibrated")] })];
    await act(() => r.queries.refetchQueries({ queryKey: ["site-status"] }));
    const air = within(screen.getByRole("region", { name: "Sensor quality" })).getByRole("row", { name: /Air/ });
    await userEvent.click(within(air).getByRole("button", { name: "Edit" }));
    expect(within(air).getByRole("combobox", { name: "State" })).toHaveValue("uncalibrated");
    expect(within(air).getByRole("textbox", { name: "Note" })).toHaveValue("second");
  });
});

describe("dialogs hold focus and Escape (I5, I6)", () => {
  test("the in-service dialog takes focus; Escape closes it, not the panel", async () => {
    await open("/p/eastgate/devices?device=c0", { devices: [dev("c0")] });
    const panel = await screen.findByRole("complementary", { name: "Device c0" });
    const trigger = within(panel).getByRole("button", { name: "Take out of service" });
    await userEvent.click(trigger);
    const ask = screen.getByRole("dialog");
    expect(ask.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Device c0" })).toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  test("the lock dialog closes rather than reverse its meaning when the lock changes", async () => {
    let locked = false;
    const r = await open("/p/eastgate/overview", { locked: () => locked });
    const bar = await screen.findByRole("region", { name: "Project" });
    await userEvent.click(within(bar).getByRole("button", { name: "Lock" }));
    expect(screen.getByRole("dialog", { name: "Lock Eastgate?" })).toBeInTheDocument();
    locked = true;
    await act(() => r.queries.refetchQueries({ queryKey: ["projects"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("an unknown outcome is not 'not sent' (I7)", () => {
  test("a server error leaves the command possibly sent", () => {
    const s = lifecycle({ name: "start_defrost", params: {}, sendError: { status: 500, code: "internal", message: "x" } }, { now: new Date(), latest: new Map(), intervalSeconds: 60 });
    expect(s).toMatchObject({ phase: "unknown", live: true, sentence: "The server did not say whether it was sent. Checking…" });
  });

  test("the card settles an unknown outcome from the device's commands", async () => {
    const sentAt = new Date().toISOString();
    let listed: unknown[] = [];
    await open("/p/eastgate/devices?device=c0", {
      devices: [dev("c0")],
      answer: () => ({ status: 504, body: {} }),
      commandsList: () => listed,
    });
    const card = await screen.findByRole("region", { name: "Commands" });
    await userEvent.click(within(card).getByRole("button", { name: "Start a defrost" }));
    expect(await within(card).findByText(/did not say whether it was sent/)).toBeInTheDocument();
    listed = [{ id: "x", name: "start_defrost", params: {}, status: "dispatched", retryable: null, error: null, createdAt: sentAt, issuedByUserId: "u1", scheduleId: null }];
    expect(await within(card).findByText(/Sent; not confirmed yet/, {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
