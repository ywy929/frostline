# 3. A floor plan, not a map

**Context.** All of a project's devices are in one building. On a geographic map they would be one dot.

**Decision.** sentrel holds plan coordinates in metres: a rectangle per zone and a point per gateway and device. The console draws the warehouse with:
- zones as rooms;
- one marker per mounting point, showing the worst status there;
- a fan-out that places the same devices the same way every time;
- the legend as the filter.

A device without a place is counted and listed, not dropped.

**Consequences.** The plan answers "where is the problem in this building". Placing devices is a data task in sentrel, not a console feature.
