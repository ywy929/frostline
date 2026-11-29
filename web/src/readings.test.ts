// The reading rules (§3.11), one by one, each from both sides.
import { formatNumber, leadChannels, readingView, type ChannelDecl, type ReadingContext } from "./readings";

const NOW = new Date("2026-11-29T14:20:00Z"); // London is on UTC in November
const at = (iso: string) => iso;

function ctx(latest: Record<string, { ts: string | null; value: number | boolean | string | null }>, more: Partial<ReadingContext> = {}): ReadingContext {
  return {
    zone: "Europe/London",
    now: NOW,
    silent: false,
    flags: [],
    latest: new Map(Object.entries(latest).map(([key, r]) => [key, { key, ...r }])),
    ...more,
  };
}

const temp: ChannelDecl = { key: "temp.air", dataType: "number", unit: "°C", label: "Air" };
const door: ChannelDecl = { key: "door.open", dataType: "boolean", kind: "state", stateWords: ["closed", "open"], label: "Door" };

describe("a state reads as its declared words", () => {
  test("true and false read as the declared words", () => {
    expect(readingView(door, ctx({ "door.open": { ts: at("2026-11-29T14:19:00Z"), value: true } })).text).toBe("open");
    expect(readingView(door, ctx({ "door.open": { ts: at("2026-11-29T14:19:00Z"), value: false } })).text).toBe("closed");
  });

  test("without words a state reads no and yes", () => {
    const bare: ChannelDecl = { key: "defrost.active", dataType: "boolean" };
    expect(readingView(bare, ctx({ "defrost.active": { ts: at("2026-11-29T14:19:00Z"), value: true } })).text).toBe("yes");
    expect(readingView(bare, ctx({ "defrost.active": { ts: at("2026-11-29T14:19:00Z"), value: false } })).text).toBe("no");
  });

  test("a numeric state reads any non-zero as the second word", () => {
    const compressor: ChannelDecl = { key: "compressor.running", dataType: "integer", kind: "state", stateWords: ["idle", "running"] };
    expect(readingView(compressor, ctx({ "compressor.running": { ts: at("2026-11-29T14:19:00Z"), value: 1 } })).text).toBe("running");
    expect(readingView(compressor, ctx({ "compressor.running": { ts: at("2026-11-29T14:19:00Z"), value: 0 } })).text).toBe("idle");
  });

  test("a measurement is a number with its unit, never a word", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T14:19:00Z"), value: -18.25 } }));
    expect([v.text, v.unit, v.label]).toEqual(["-18.3", "°C", "Air"]);
  });
});

describe("a reading with a declared total reads n of m", () => {
  const open: ChannelDecl = { key: "doors.open", dataType: "integer", outOf: "doors.total", label: "Doors open" };
  test("with its partner it reads as a count of the total", () => {
    const v = readingView(open, ctx({ "doors.open": { ts: at("2026-11-29T14:19:00Z"), value: 3 }, "doors.total": { ts: at("2026-11-29T14:19:00Z"), value: 12 } }));
    expect(v.text).toBe("3 of 12");
  });

  test("without its partner it reads as the count alone", () => {
    expect(readingView(open, ctx({ "doors.open": { ts: at("2026-11-29T14:19:00Z"), value: 3 } })).text).toBe("3");
  });
});

describe("a figure for a period says which period", () => {
  const hourly: ChannelDecl = { key: "energy.hour", dataType: "number", unit: "kWh", period: "hour" };
  const daily: ChannelDecl = { key: "energy.day", dataType: "number", unit: "kWh", period: "day" };

  test("an hour today names the hour span", () => {
    expect(readingView(hourly, ctx({ "energy.hour": { ts: at("2026-11-29T13:00:00Z"), value: 2 } })).when).toBe("13:00–14:00");
  });

  test("an hour on another day names the day too", () => {
    expect(readingView(hourly, ctx({ "energy.hour": { ts: at("2026-11-28T22:00:00Z"), value: 2 } })).when).toBe("28 Nov 22:00–23:00");
  });

  test("a day reads today, or its date", () => {
    expect(readingView(daily, ctx({ "energy.day": { ts: at("2026-11-29T00:00:00Z"), value: 40 } })).when).toBe("today");
    expect(readingView(daily, ctx({ "energy.day": { ts: at("2026-11-28T00:00:00Z"), value: 40 } })).when).toBe("28 Nov");
  });

  test("a period figure is not marked stale for being old", () => {
    expect(readingView(daily, ctx({ "energy.day": { ts: at("2026-11-28T00:00:00Z"), value: 40 } })).stale).toBe(false);
  });
});

describe("a live reading older than two hours shows its age", () => {
  test("older than two hours: its age, and stale", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T11:00:00Z"), value: -18 } }));
    expect([v.when, v.stale]).toEqual(["3 h ago", true]);
  });

  test("within two hours: no age, not stale", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T12:30:00Z"), value: -18 } }));
    expect([v.when, v.stale]).toEqual([null, false]);
  });
});

describe("a running figure taken before its last reset is no data", () => {
  const today: ChannelDecl = { key: "energy.today", dataType: "number", unit: "kWh", resets: "daily" };
  const month: ChannelDecl = { key: "energy.month", dataType: "number", unit: "kWh", resets: "monthly" };

  test("a daily figure from yesterday is a dash; from today, a figure", () => {
    expect(readingView(today, ctx({ "energy.today": { ts: at("2026-11-28T23:59:00Z"), value: 80 } })).text).toBe("–");
    expect(readingView(today, ctx({ "energy.today": { ts: at("2026-11-29T00:01:00Z"), value: 1 } })).text).toBe("1");
  });

  test("a monthly figure from last month is a dash; from this month, a figure", () => {
    expect(readingView(month, ctx({ "energy.month": { ts: at("2026-10-31T23:00:00Z"), value: 900 } })).noData).toBe(true);
    expect(readingView(month, ctx({ "energy.month": { ts: at("2026-11-01T00:30:00Z"), value: 5 } })).noData).toBe(false);
  });

  test("the reset is the project's local midnight, not UTC's", () => {
    // 23:30Z on the 28th is already the 29th in Singapore.
    const v = readingView(today, ctx({ "energy.today": { ts: at("2026-11-28T23:30:00Z"), value: 3 } }, { zone: "Asia/Singapore" }));
    expect(v.text).toBe("3");
  });
});

describe("no data is a dash, never zero", () => {
  test("no reading, or a null value, is a dash", () => {
    expect(readingView(temp, ctx({})).text).toBe("–");
    expect(readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T14:00:00Z"), value: null } })).noData).toBe(true);
  });

  test("a zero is a zero", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T14:00:00Z"), value: 0 } }));
    expect([v.text, v.noData]).toEqual(["0", false]);
  });
});

describe("a silent device's readings are muted", () => {
  test("silent: muted; reporting: not", () => {
    const latest = { "temp.air": { ts: at("2026-11-29T14:00:00Z"), value: -18 } };
    expect(readingView(temp, ctx(latest, { silent: true })).muted).toBe(true);
    expect(readingView(temp, ctx(latest)).muted).toBe(false);
  });
});

describe("a flagged sensor is muted with its reason", () => {
  test("flagged: muted, with the flag and its note", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T14:00:00Z"), value: -200 } }, { flags: [{ channelKey: "temp.air", state: "faulty", note: "probe cable cut" }] }));
    expect([v.muted, v.flag]).toEqual([true, { state: "faulty", note: "probe cable cut" }]);
  });

  test("a flag on another channel leaves this one alone", () => {
    const v = readingView(temp, ctx({ "temp.air": { ts: at("2026-11-29T14:00:00Z"), value: -18 } }, { flags: [{ channelKey: "door.open", state: "faulty", note: null }] }));
    expect([v.muted, v.flag]).toEqual([false, null]);
  });
});

describe("which readings lead", () => {
  const channels: ChannelDecl[] = [temp, door, { key: "a", dataType: "number" }, { key: "b", dataType: "number" }];
  test("the declared lead, in its order", () => {
    expect(leadChannels({ lead: ["door.open", "temp.air"], channels }).map((c) => c.key)).toEqual(["door.open", "temp.air"]);
  });

  test("no lead declared: the first three channels", () => {
    expect(leadChannels({ lead: [], channels }).map((c) => c.key)).toEqual(["temp.air", "door.open", "a"]);
  });

  test("a lead naming a channel the type no longer has is skipped", () => {
    expect(leadChannels({ lead: ["gone", "temp.air"], channels }).map((c) => c.key)).toEqual(["temp.air"]);
  });

  test("a label falls back to the key", () => {
    expect(readingView({ key: "a", dataType: "number" }, ctx({})).label).toBe("a");
  });
});

describe("numbers", () => {
  test("precision follows size", () => {
    expect([formatNumber(1234.56), formatNumber(42.25), formatNumber(3.14159), formatNumber(-0.004)]).toEqual(["1,235", "42.3", "3.14", "0"]);
  });
});
