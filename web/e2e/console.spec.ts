// The console against the real thing: sentrel's demo with Eastgate and its simulator, through
// frostline's container. Each test signs in as the seeded admin.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const EMAIL = "admin@northwind-cold.example";
const PASSWORD = process.env.SENTREL_SEED_PASSWORD ?? "demo-password";

interface StatusDevice {
  id: string;
  name: string;
  externalId: string;
}

async function token(request: APIRequestContext): Promise<string> {
  const r = await request.post("/api/v1/auth/login", { data: { email: EMAIL, password: PASSWORD } });
  expect(r.ok()).toBeTruthy();
  return (await r.json()).accessToken;
}

async function eastgate(request: APIRequestContext): Promise<{ id: string; devices: StatusDevice[]; auth: Record<string, string> }> {
  const auth = { authorization: `Bearer ${await token(request)}` };
  const sites = await (await request.get("/api/v1/sites?limit=200", { headers: auth })).json();
  const site = sites.items.find((s: { slug: string }) => s.slug === "eastgate");
  const status = await (await request.get(`/api/v1/sites/${site.id}/status`, { headers: auth })).json();
  return { id: site.id, devices: status.devices, auth };
}

async function signIn(page: Page, path = "/p/eastgate/devices"): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: /Account/ })).toBeVisible();
  await page.goto(path);
}

test("Eastgate's devices, fifty a page, as a table and a floor plan", async ({ page }) => {
  await signIn(page);
  const table = page.getByRole("region", { name: "Devices" });
  await expect(table.getByRole("row")).toHaveCount(51); // the header and fifty devices
  await expect(page.getByText(/Page 1 of [56] · \d+ devices/)).toBeVisible();
  await page.getByRole("button", { name: "Floor plan" }).click();
  const plan = page.getByRole("group", { name: /Floor plan of Eastgate/ });
  await expect(plan).toBeVisible();
  expect(await plan.locator(".marker").count()).toBeGreaterThan(150);
  await expect(page.getByText(/devices have no place on the plan/)).toBeVisible();
});

test("a probe's live chart has readings from the last thirty minutes", async ({ page, request }) => {
  const { devices } = await eastgate(request);
  const probe = devices.find((d) => d.externalId === "eastgate-f2-rs-01")!;
  await signIn(page, `/p/eastgate/devices/${probe.id}?range=30m`);
  const chart = page.getByRole("figure", { name: /· 30 minutes/ });
  await expect(chart.locator("path.series")).toBeVisible({ timeout: 90_000 });
});

test("a setpoint is sent and confirmed by the controller", async ({ page, request }) => {
  const { id, devices, auth } = await eastgate(request);
  await request.put(`/api/v1/sites/${id}/write-lock`, { headers: auth, data: { locked: false } });
  const controller = devices.find((d) => d.externalId === "eastgate-c1-rc")!;
  // A value the controller does not already hold, so the confirmation is the command's doing.
  const latest = await (await request.get(`/api/v1/devices/${controller.id}/telemetry/latest`, { headers: auth })).json();
  const held = latest.readings.find((r: { key: string }) => r.key === "control.setpoint")?.value;
  const value = held === -19 ? "-21" : "-19";
  await signIn(page, `/p/eastgate/devices?device=${controller.id}`);
  const card = page.getByRole("region", { name: "Commands" });
  await card.getByRole("spinbutton").fill(value);
  await card.getByRole("button", { name: "Set the setpoint" }).click();
  await expect(card.getByText(/Sent; not confirmed yet|Sent and confirmed/)).toBeVisible();
  await expect(card.getByText(/Sent and confirmed by the device/)).toBeVisible({ timeout: 200_000 });
});

test("a locked project refuses commands in its own words, then unlocks", async ({ page, request }) => {
  const { id, devices, auth } = await eastgate(request);
  // Start unlocked, whatever an earlier run left.
  await request.put(`/api/v1/sites/${id}/write-lock`, { headers: auth, data: { locked: false } });
  const controller = devices.find((d) => d.externalId === "eastgate-c2-rc")!;
  await signIn(page, `/p/eastgate/devices?device=${controller.id}`);
  const bar = page.getByRole("region", { name: "Project" });
  await expect(bar.locator(".lock")).toHaveText("Unlocked");
  await bar.getByRole("button", { name: "Lock", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lock the project", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(bar.locator(".lock")).toHaveText("Locked", { timeout: 30_000 });
  await expect(page.getByRole("region", { name: "Commands" }).getByText(/This project is locked/)).toBeVisible();
  await bar.getByRole("button", { name: "Unlock", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Unlock the project", exact: true }).click();
  await expect(bar.locator(".lock")).toHaveText("Unlocked", { timeout: 30_000 });
});

test("the incidents reach the events page", async ({ page, request }) => {
  const { devices } = await eastgate(request);
  const nonsense = devices.find((d) => d.externalId === "eastgate-f1-rs-07")!;
  await signIn(page, "/p/eastgate/events");
  const alarms = page.getByRole("list", { name: "Alarms" });
  await expect(alarms).toBeVisible({ timeout: 120_000 });
  await expect(alarms.getByRole("link", { name: nonsense.name })).toBeVisible({ timeout: 180_000 });
});

test("energy and the monthly report read the backfilled meters", async ({ page }) => {
  await signIn(page, "/p/eastgate/energy");
  const table = page.getByRole("table", { name: "Energy by site" });
  await expect(table).toBeVisible({ timeout: 60_000 });
  await expect(table.getByRole("row", { name: /Freezer 1/ })).toContainText(/\d/);
  await page.getByRole("link", { name: "Monthly report" }).click();
  await expect(page.getByRole("img", { name: /12 months of metered energy/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("group", { name: "Report" })).toContainText("kWh");
});

for (const width of [390, 1024, 1280]) {
  test(`every page fits ${width} px without sideways scroll`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, "/p/eastgate/overview");
    for (const path of ["/p/eastgate/overview", "/p/eastgate/sites", "/p/eastgate/devices", "/p/eastgate/devices?view=plan", "/p/eastgate/energy", "/p/eastgate/events", "/p/eastgate/scheduling", "/p/eastgate/report", "/vendors", "/models"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const [scroll, viewport] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(scroll, path).toBeLessThanOrEqual(viewport);
    }
  });
}
