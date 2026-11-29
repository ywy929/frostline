// The bulk setpoint job's scheduler (phase 5): four in flight, skips told apart from failures,
// and a stop after 10 attempts when more than 20% failed.
import { begin, finished, settle, start, stop, type JobItem } from "./job";

const items = (n: number, over: Partial<JobItem> = {}): JobItem[] =>
  Array.from({ length: n }, (_, i) => ({ id: `d${i}`, name: `Device ${i}`, reporting: true, inService: true, capable: true, ...over }));

describe("planning", () => {
  test("devices that cannot take the command are skipped, each with its reason", () => {
    const job = begin(
      [
        ...items(1),
        { id: "o", name: "O", reporting: true, inService: false, capable: true },
        { id: "s", name: "S", reporting: false, inService: true, capable: true },
        { id: "n", name: "N", reporting: true, inService: true, capable: false },
      ],
      { locked: false },
    );
    expect(job.queue.map((i) => i.id)).toEqual(["d0"]);
    expect(job.skipped).toEqual([
      { id: "o", name: "O", reason: "out of service" },
      { id: "s", name: "S", reason: "not reporting" },
      { id: "n", name: "N", reason: "cannot take this command" },
    ]);
  });

  test("a locked project skips everything as locked", () => {
    const job = begin(items(3), { locked: true });
    expect(job.queue).toEqual([]);
    expect(job.skipped.map((s) => s.reason)).toEqual(["project locked", "project locked", "project locked"]);
    expect(finished(job)).toBe(true);
  });
});

describe("running", () => {
  test("four at a time", () => {
    let job = begin(items(6), { locked: false });
    const first = start(job);
    job = first.job;
    expect(first.started.map((i) => i.id)).toEqual(["d0", "d1", "d2", "d3"]);
    expect(start(job).started).toEqual([]);
    job = settle(job, "d1", "sent");
    expect(start(job).started.map((i) => i.id)).toEqual(["d4"]);
  });

  function run(failures: number[]) {
    let job = begin(items(12), { locked: false });
    for (let i = 0; i < 12 && !job.stopped; i++) {
      job = start(job).job;
      job = settle(job, `d${i}`, failures.includes(i) ? "failed" : "sent");
    }
    return job;
  }

  test("two failures in ten carries on", () => {
    const job = run([0, 1]);
    expect(job.stopped).toBeNull();
    expect(job.results.filter((r) => r.outcome === "failed")).toHaveLength(2);
  });

  test("three failures in ten stops at the tenth attempt", () => {
    const job = run([0, 1, 2]);
    expect(job.stopped).toBe("too many failures");
    expect(job.results).toHaveLength(10);
    expect(start(job).started).toEqual([]);
  });

  test("failures before ten attempts do not stop it", () => {
    let job = begin(items(12), { locked: false });
    for (let i = 0; i < 5; i++) job = settle(start(job).job, `d${i}`, "failed");
    expect(job.stopped).toBeNull();
  });

  test("a lock that lands mid-job skips the rest as locked, not failed", () => {
    let job = begin(items(6), { locked: false });
    job = start(job).job;
    job = settle(job, "d0", "sent");
    job = settle(job, "d1", "locked");
    expect(job.stopped).toBe("project locked");
    expect(job.results.filter((r) => r.outcome === "failed")).toHaveLength(0);
    expect(job.skipped.map((s) => s.id)).toEqual(["d1", "d4", "d5"]);
    expect(start(job).started).toEqual([]);
  });

  test("a person can stop it; what is in flight still settles", () => {
    let job = begin(items(6), { locked: false });
    job = start(job).job;
    job = stop(job, "stopped");
    expect(job.notRun.map((i) => i.id)).toEqual(["d4", "d5"]);
    expect(start(job).started).toEqual([]);
    job = settle(job, "d0", "sent");
    expect(job.results).toHaveLength(1);
  });
});
