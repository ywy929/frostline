# 1. sentrel is the backend

**Context.** The console needed a platform that holds devices, readings, alarms and commands for several tenants. sentrel, by the same author, already did, and it had no client of its own beyond a small demo page.

**Decision.** frostline has no backend. Everything it shows comes from sentrel's public API, through one request client. Where the console needed more, sentrel gained it (first on a branch, since merged), each addition with its own tests and permission refusals:
- presentation declarations;
- aggregated history;
- plan coordinates;
- the caller's permissions;
- a change history with sensor flags;
- a cadence read;
- the Eastgate site with its incidents.

**Consequences.** One author built the platform and its first real client. Every gap the console found became a feature of the platform, and no endpoint exists only for the console's convenience. The console's container is a static site and a proxy.
