# 5. Energy is counted once, and "no reading" is never zero

**Context.** Some rooms have a summary meter as well as a meter on each compressor. Adding both counts the room twice. A meter that stopped reporting is not a room that used nothing.

**Decision.**
- **A room's day** is its summary meter's figure where it has one, else the sum of its compressor meters' figures; never both.
- **A summary meter's first figure after a gap** carries the gap's energy (sentrel's growth steps across it), so the days it lacked are marked "counted later" rather than filled in from the compressor meters.
- **A flagged meter** is left out and named.
- **A day with no figure** says so.
- **Today** is kept apart and projected.
- **The CSV** marks each replaced meter so that a spreadsheet sum agrees with the page.
- **Reads** are cut into windows of at most 92 days of real hours, each ending on a local midnight, so a clock change neither breaks sentrel's limit nor loses an hour.

**Consequences.** The month's figure is one a contract officer can sign. Where it lacks data, it says where.
