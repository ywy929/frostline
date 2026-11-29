// A reading against its limits (§3.14): a thin track with a tick at each threshold and a marker
// at the value, ink inside the limits and the worst breached severity's colour beyond one.
import type { ReactElement } from "react";
import { limitState, type Limit } from "./charts";

export function LimitBar({ value, limits }: { value: number; limits: Limit[] }): ReactElement | null {
  if (limits.length === 0) return null;
  const state = limitState(value, limits);
  const all = [value, ...limits.map((l) => l.value)];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = Math.max((hi - lo) * 0.15, 0.5);
  const x = (v: number) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  return (
    <svg className="limit-bar" viewBox="0 0 100 12" preserveAspectRatio="none" role="img" aria-label={state.sentence}>
      <line className="limit-track" x1="0" y1="6" x2="100" y2="6" />
      {limits.map((l) => (
        <line key={`${l.op}${l.value}`} className={`limit-tick sev-${l.severity}`} x1={x(l.value)} y1="2" x2={x(l.value)} y2="10" />
      ))}
      <line className={`limit-value ${state.breached ? `sev-${state.breached}` : "inside"}`} x1={x(value)} y1="0" x2={x(value)} y2="12" />
    </svg>
  );
}
