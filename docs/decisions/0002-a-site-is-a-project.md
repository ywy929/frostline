# 2. A sentrel site is a project; a zone is a site

**Context.** Operators think in warehouses, and in the rooms inside them. sentrel's hierarchy is tenant, site and zone, and a site carries the time zone and the write lock.

**Decision.** In the console a *project* is a sentrel site, and a *site* is a sentrel zone. Routes are scoped by project (`/p/<slug>/…`). The project's time zone sets the clock, the day boundaries of energy and the schedules.

**Consequences.** The console's words match how the work is organised. The mapping is stated once, in the README and the shell, and the API's own names stay in the request layer.
