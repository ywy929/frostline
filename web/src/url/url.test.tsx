import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { links } from "../links";
import { formatTime, clockText, zoneOf } from "../time";
import { useCleanParam, useUrlState } from "./useUrlState";

const DEFAULTS = { view: "table", sort: "name", page: "1", q: "" };

function Probe({ valid }: { valid?: boolean }) {
  const [state, patch] = useUrlState(DEFAULTS);
  useCleanParam("kind", valid);
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <p data-testid="search">{location.search}</p>
      <p data-testid="state">{JSON.stringify(state)}</p>
      <button type="button" onClick={() => { patch({ sort: "status" }); patch({ page: "3" }); }}>both</button>
      <button type="button" onClick={() => patch({ view: "table", q: "  " })}>defaults</button>
      <button type="button" onClick={() => patch({ view: "plan" })}>plan</button>
      <button type="button" onClick={() => navigate(-1)}>back</button>
    </div>
  );
}

function renderAt(url: string, valid?: boolean) {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/start", url]} initialIndex={1}>
      <Routes>
        <Route path="*" element={<Probe valid={valid} />} />
      </Routes>
    </MemoryRouter>,
  );
}

const search = () => screen.getByTestId("search").textContent;
const state = () => JSON.parse(screen.getByTestId("state").textContent ?? "{}") as typeof DEFAULTS;

describe("address-bar state", () => {
  test("patches in one handler compose", async () => {
    renderAt("/p/eastgate/devices");
    await act(() => userEvent.click(screen.getByRole("button", { name: "both" })));
    expect(state()).toMatchObject({ sort: "status", page: "3" });
    expect(search()).toBe("?sort=status&page=3");
  });

  test("defaults and blank values stay out of the address", async () => {
    renderAt("/p/eastgate/devices?view=plan&q=probe");
    await act(() => userEvent.click(screen.getByRole("button", { name: "defaults" })));
    expect(search()).toBe("");
    expect(state()).toEqual(DEFAULTS);
  });

  test("changes replace history", async () => {
    renderAt("/p/eastgate/devices?q=probe");
    await act(() => userEvent.click(screen.getByRole("button", { name: "plan" })));
    expect(search()).toBe("?q=probe&view=plan");
    // Back leaves the page (to /start), not to the address before the change.
    await act(() => userEvent.click(screen.getByRole("button", { name: "back" })));
    expect(search()).toBe("");
  });

  test("invalid values are cleaned only after data loads", () => {
    const { rerender } = render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/x?kind=nonsense&view=plan"]}>
        <Routes>
          <Route path="*" element={<Probe valid={undefined} />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(search()).toBe("?kind=nonsense&view=plan");
    rerender(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }} initialEntries={["/x?kind=nonsense&view=plan"]}>
        <Routes>
          <Route path="*" element={<Probe valid={false} />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(search()).toBe("?view=plan");
  });
});

describe("links", () => {
  test("entity links come from one module", () => {
    expect(links.device("eastgate", "d1")).toBe("/p/eastgate/devices/d1");
    expect(links.deviceInList("eastgate", "d1")).toBe("/p/eastgate/devices?device=d1");
    expect(links.site("eastgate", "z1")).toBe("/p/eastgate/sites?site=z1");
    expect(links.gateway("g1")).toBe("/vendors?gateway=g1");
    expect(links.model("t1")).toBe("/models?model=t1");
    expect(links.events("eastgate", { device: "d1" })).toBe("/p/eastgate/events?device=d1");
    expect(links.device("east gate", "a/b")).toBe("/p/east%20gate/devices/a%2Fb");
  });
});

describe("time", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  test("relative under 24 hours", () => {
    expect(formatTime("2026-11-30T11:59:30Z", "Europe/London", now).text).toBe("just now");
    expect(formatTime("2026-11-30T11:45:00Z", "Europe/London", now).text).toBe("15 min ago");
    expect(formatTime("2026-11-30T09:00:00Z", "Europe/London", now).text).toBe("3 h ago");
    expect(formatTime("2026-11-28T09:05:00Z", "Europe/London", now).text).toBe("28 Nov, 09:05");
    expect(formatTime("2026-11-28T09:05:00Z", "Asia/Singapore", now).text).toBe("28 Nov, 17:05");
  });

  test("the full timestamp names the zone", () => {
    expect(formatTime("2026-11-28T09:05:00Z", "Asia/Singapore", now).title).toMatch(/28 Nov 2026, 17:05:00 .*(GMT\+8|SGT)/);
  });

  test("a time in the future reads just now, never a negative age", () => {
    expect(formatTime("2026-11-30T12:10:00Z", "Europe/London", now).text).toBe("just now");
  });

  test("an unknown zone falls back to the browser's instead of throwing", () => {
    expect(() => formatTime("2026-11-28T09:05:00Z", "Mars/Olympus_Mons", now)).not.toThrow();
    expect(zoneOf("Mars/Olympus_Mons")).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(zoneOf("Europe/London")).toBe("Europe/London");
  });

  test("the clock is 24-hour without seconds, in the zone", () => {
    expect(clockText("Asia/Singapore", now)).toBe("20:00");
    expect(clockText("Europe/London", now)).toBe("12:00");
  });

  test("a missing time is a dash", () => {
    expect(formatTime(null, "Europe/London", now)).toEqual({ text: "–", title: "" });
  });
});
