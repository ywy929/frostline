// Kind marks follow the words in a type's kind, which sentrel leaves as free text.
import { markOf } from "./marks";

test("a kind's words pick its mark", () => {
  expect(markOf("Room probe")).toBe("probe");
  expect(markOf("Refrigeration controller")).toBe("controller");
  expect(markOf("Door sensor")).toBe("door");
  expect(markOf("Door camera")).toBe("camera");
  expect(markOf("Energy meter")).toBe("meter");
  expect(markOf("Zone meter")).toBe("zone meter");
  expect(markOf("Weather station")).toBeNull();
  expect(markOf(null)).toBeNull();
});
