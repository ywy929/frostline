// A small neutral pictogram per kind (§3.7), never a status colour, always with the kind in
// words beside it. An unknown kind gets a generic mark and its key spelled out.
import type { ReactElement } from "react";

const PATHS: Record<string, string> = {
  controller: "M3 3h10v10H3z M6 6h4v4H6z",
  probe: "M8 2v8 M5.5 12.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  door: "M4 2h8v12H4z M10 8h.01",
  meter: "M2 12a6 6 0 0 1 12 0 M8 12l3-4",
  "zone meter": "M2 12a6 6 0 0 1 12 0 M8 12l3-4 M2 14h12",
  camera: "M2 5h9v7H2z M11 7l3-2v7l-3-2",
};
const GENERIC = "M3 3h10v10H3z";

/** The mark for a kind, from the words in it ("Room probe" → probe): sentrel leaves kinds as
 * free text. Order matters: a door camera is a camera, a zone meter is not just a meter. */
export function markOf(kind: string | null): string | null {
  if (!kind) return null;
  const k = kind.toLowerCase();
  const has = (word: string) => new RegExp(`\\b${word}\\b`).test(k);
  if (has("camera")) return "camera";
  if (has("zone meter")) return "zone meter";
  if (has("meter")) return "meter";
  if (has("controller")) return "controller";
  if (has("door")) return "door";
  if (has("probe") || has("sensor")) return "probe";
  return null;
}

/** "zone meter" → "Zone meter"; a missing kind reads as "Device". */
export function kindWords(kind: string | null): string {
  if (!kind) return "Device";
  const words = kind.replace(/[_.-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function KindMark({ kind, quiet }: { kind: string | null; quiet?: boolean }): ReactElement {
  return (
    <svg className="kind-mark" data-quiet={quiet ? "true" : undefined} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={PATHS[markOf(kind) ?? ""] ?? GENERIC} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
