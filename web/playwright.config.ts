// Browser tests against both stacks: sentrel's demo compose (with Eastgate) on 127.0.0.1:8000
// and frostline's console on 127.0.0.1:8650. Run with `npm run e2e` once both are up.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 240_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8650",
    viewport: { width: 1280, height: 1000 },
  },
});
