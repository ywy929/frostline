// The spec's eight incidents (§15.5), each lighting its surface in the console. sentrel's
// simulator stages them on its schedule; here each is started on demand through the simulator's
// control endpoint (loopback inside its container), or by stopping a fake vendor, so a run does
// not wait hours for the schedule. Needs sentrel's demo compose with Eastgate.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const EMAIL = "admin@northwind-cold.example";
const PASSWORD = process.env.SENTREL_SEED_PASSWORD ?? "demo-password";
// sentrel's checkout: SENTREL_DIR, else a sibling of this repository (Playwright runs from web/).
const SENTREL = process.env.SENTREL_DIR ?? resolve(process.cwd(), "../../sentrel");

test.describe.configure({ mode: "serial" });

function compose(...args: string[]): string {
  return execFileSync("docker", ["compose", "--project-directory", SENTREL, "-f", join(SENTREL, "compose.yaml"), "--profile", "demo", ...args], { encoding: "utf8" });
}

/** Start a simulator scenario now, for ``minutes``; one already running (sentrel's schedule
 * may have started it) is just as good. */
function scenario(name: string, target: string, minutes: number): void {
  const body = JSON.stringify({ name, target, minutes });
  const script = [
    "import urllib.request as u, urllib.error as e",
    "try:",
    `    print(u.urlopen(u.Request("http://127.0.0.1:8765/scenarios", data=${JSON.stringify(body)}.encode(), headers={"content-type": "application/json"})).status)`,
    "except e.HTTPError as x:",
    "    print(x.code, x.read().decode())",
  ].join("\n");
  const out = compose("exec", "-T", "simulator", "python", "-c", script).trim();
  expect(out === "201" || out.includes("is already running"), out).toBeTruthy();
}

interface Device {
  id: string;
  name: string;
  externalId: string;
  zone: { id: string; name: string } | null;
}

async function eastgate(request: APIRequestContext) {
  const login = await request.post("/api/v1/auth/login", { data: { email: EMAIL, password: PASSWORD } });
  const auth = { authorization: `Bearer ${(await login.json()).accessToken}` };
  const sites = await (await request.get("/api/v1/sites?limit=200", { headers: auth })).json();
  const site = sites.items.find((s: { slug: string }) => s.slug === "eastgate");
  const status = await (await request.get(`/api/v1/sites/${site.id}/status`, { headers: auth })).json();
  const devices: Device[] = status.devices;
  const by = (externalId: string) => devices.find((d) => d.externalId === externalId)!;
  return { site, auth, devices, by };
}

async function signIn(page: Page, path: string): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: /Account/ })).toBeVisible();
  await page.goto(path);
}

const anyOf = (names: string[]) => new RegExp(`^(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`);

test("a silence: the silent probe reads as overdue", async ({ page, request }) => {
  const { by } = await eastgate(request);
  const probe = by("eastgate-c2-rs-05");
  await signIn(page, `/p/eastgate/devices?device=${probe.id}`);
  await expect(page.locator("aside").getByText("Overdue").first()).toBeVisible({ timeout: 60_000 });
});

test("a vendor feed failure: its pulls are counted as failing", async ({ page }) => {
  test.setTimeout(420_000);
  compose("stop", "fakevendor-polarbase");
  try {
    await signIn(page, "/vendors");
    await expect(page.getByText(/\d+ pulls failed in a row/).first()).toBeVisible({ timeout: 300_000 });
  } finally {
    compose("start", "fakevendor-polarbase");
  }
});

test("a flood burst: the events page names the flood, and the doors behind it", async ({ page, request }) => {
  test.setTimeout(600_000);
  const { site, devices } = await eastgate(request);
  scenario("door-flood", site.id, 10);
  // Eastgate's doors stay shut unless an incident opens them, so a door sensor's alarm is the flood's.
  const doors = devices.filter((d) => d.externalId.includes("-door-")).map((d) => d.name);
  await signIn(page, "/p/eastgate/events");
  // The door sensors' alarms first: the banner alone can be lit by gateway C's hourly silence.
  await expect(page.getByRole("list", { name: "Alarms" }).getByRole("link", { name: anyOf(doors) }).first()).toBeVisible({ timeout: 540_000 });
  await expect(page.getByText(/\d+ new alarms in the last 10 minutes/)).toBeVisible({ timeout: 120_000 });
});

test("a defrost mismatch: a controller defrosting off its schedule says so", async ({ page, request }) => {
  test.setTimeout(300_000);
  const { by } = await eastgate(request);
  const controller = by("eastgate-f2-rc");
  scenario("defrost-off-schedule", "eastgate-f2-rc", 5);
  await signIn(page, `/p/eastgate/devices?device=${controller.id}`);
  await expect(page.getByText("Defrosting when its schedule says it should not.")).toBeVisible({ timeout: 240_000 });
});

test("a breach: a warming room raises its probes' temperature alarms", async ({ page, request }) => {
  test.setTimeout(720_000);
  const { devices } = await eastgate(request);
  const room = devices.find((d) => d.zone?.name === "Freezer 3")!.zone!;
  scenario("room-warming", room.id, 12);
  const names = devices.filter((d) => d.zone?.id === room.id).map((d) => d.name);
  await signIn(page, "/p/eastgate/events");
  const alarms = page.getByRole("list", { name: "Alarms" });
  const breach = alarms.getByRole("listitem").filter({ hasText: "Temp high" }).filter({ has: page.getByRole("link", { name: anyOf(names) }) });
  await expect(breach.first()).toBeVisible({ timeout: 600_000 });
});

test("a rejected command: sentrel's refusal in its own words", async ({ page, request }) => {
  const { site, auth, by } = await eastgate(request);
  await request.put(`/api/v1/sites/${site.id}/write-lock`, { headers: auth, data: { locked: false } });
  const controller = by("pb-eastgate-1");
  await signIn(page, `/p/eastgate/devices?device=${controller.id}`);
  const card = page.getByRole("region", { name: "Commands" });
  await card.getByRole("spinbutton").fill("-20");
  await card.getByRole("button", { name: "Set the setpoint" }).click();
  await expect(card.getByText("Not sent: The device's vendor does not take commands")).toBeVisible();
});

test("a command that never confirms: sent, and the device never shows the change", async ({ page, request }) => {
  test.setTimeout(480_000);
  const { site, auth, by } = await eastgate(request);
  await request.put(`/api/v1/sites/${site.id}/write-lock`, { headers: auth, data: { locked: false } });
  const controller = by("eastgate-c3-rc");
  const device = await (await request.get(`/api/v1/devices/${controller.id}`, { headers: auth })).json();
  scenario("gateway-silent", device.gatewayId, 6);
  await signIn(page, `/p/eastgate/devices?device=${controller.id}`);
  const card = page.getByRole("region", { name: "Commands" });
  await card.getByRole("spinbutton").fill("-22");
  await card.getByRole("button", { name: "Set the setpoint" }).click();
  await expect(card.getByText("Sent; not confirmed yet.")).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("Sent, but the device never showed the change.")).toBeVisible({ timeout: 300_000 });
});

test("a nonsense sensor: its impossible reading raises an alarm", async ({ page, request }) => {
  test.setTimeout(300_000);
  const { by } = await eastgate(request);
  const probe = by("eastgate-f1-rs-07");
  // Filtered to the probe: after a flood its alarm is far down the open list.
  await signIn(page, `/p/eastgate/events?device=${probe.id}`);
  const alarms = page.getByRole("list", { name: "Alarms" });
  await expect(alarms.getByRole("link", { name: probe.name }).first()).toBeVisible({ timeout: 240_000 });
  await expect(alarms).toContainText("Temp low");
});
