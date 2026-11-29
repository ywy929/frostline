// What sentrel answers for a project with no devices, for tests whose fake server knows nothing
// else about devices.
export const EMPTY_STATUS = (path: string) => ({
  serverNow: "2026-11-29T14:00:00Z",
  site: { id: path.split("/")[4] ?? "s", name: "Project", timezone: "Europe/London" },
  devices: [],
  alarms: [],
  truncated: false,
});
