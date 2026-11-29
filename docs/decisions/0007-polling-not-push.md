# 7. Polling, never pushed

**Context.** An operations console is left open for hours, often in a background tab. sentrel serves reads, not streams, to its clients.

**Decision.** Every read polls, at an interval set by how fast its answer changes:
- 2 s for a command in flight;
- 5 s for the live chart;
- 10 s for an open device;
- 30 s for lists;
- 60 s for slow reads.

Nothing polls while the tab is hidden. A failed poll after a good one keeps the last good data and says so.

**Consequences.** Load on sentrel is predictable, and an outage shows as stale data with a notice, not a blank page. Updates arrive within one interval, never instantly.
