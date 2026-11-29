# 6. Scheduling around sentrel's tick

**Context.** sentrel runs each zone's schedule itself, with a tick that crosses a profile's boundaries in the site's time zone. There is nothing to push to a device and no push state to show.

**Decision.** The scheduling page shows each zone's profile, whether its schedule is enabled, the last boundary sentrel crossed and the next step. Re-pointing a schedule clears sentrel's boundary, and enabling one resumes the tick, so either can run a step on equipment within a minute. Both ask first, naming the step and how many devices it reaches.

**Consequences.** The page describes what the platform will actually do. The confirmation is the console's only defence against a change of profile at 14:00 firing that morning's defrost.
