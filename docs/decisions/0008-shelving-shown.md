# 8. Shelving is shown

**Context.** sentrel can shelve an alarm: set it aside until a time, so a known fault does not bury new ones. The console this rebuilds had no such state.

**Decision.** Shelved alarms have their own tab. Shelving is one of the alarm actions, singly and in bulk, with a time within the next seven days (in the project's zone) and an optional note. The report's open alarms leave shelved ones out.

**Consequences.** The console goes beyond its model here, and says so in the README.
