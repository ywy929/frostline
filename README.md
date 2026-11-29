# frostline

An operations console for cold-chain warehouses. Operators, field crews and the person who signs off the monthly service figures use it to:
- watch a fleet of a few hundred devices;
- work its alarms;
- change what the equipment does;
- account for its energy month by month.

frostline has no backend of its own. It is a pure client of sentrel, an IoT platform by the same author. Where the console needed something sentrel did not have, sentrel gained it on its `dashboard-api` branch, with its own tests:
- presentation declarations on device types;
- aggregated history;
- plan coordinates;
- a change history with sensor flags;
- a cadence read;
- a large demo site, Eastgate, with a simulator that stages its incidents.

The aim is a console that tells the truth:
- **about liveness:** overdue, with its reason, never guessed;
- **about energy:** each room counted once, and "no reading" never shown as zero;
- **about commands:** ones that confirm slowly or never are shown as such;
- **about permissions:** what the signed-in person may do.

![Eastgate's devices on the floor plan](docs/screenshots/floor-plan.png)

## Run it

frostline runs beside sentrel's demo. Both listen on 127.0.0.1 only.

```sh
# 1. sentrel, from its own checkout on the dashboard-api branch: the demo with Eastgate,
#    then a year of Eastgate's history (about two minutes).
SENTREL_SEED_EASTGATE=true docker compose --profile demo up -d --build
docker compose --profile demo exec api sentrel backfill --eastgate --days 365

# 2. frostline, from this checkout: the console only.
docker compose up -d --build
```

Open http://127.0.0.1:8650 and sign in as `admin@northwind-cold.example` with the password `demo-password` (sentrel's `SENTREL_SEED_PASSWORD`). The console's container serves the built app and passes `/api/` to sentrel on port 8000.

For development, run `npm --prefix web ci`, then `npm --prefix web run dev`. Vite serves on the same port and proxies `/api/` the same way.

## The pages

Navigation is scoped by route. A *project* is one of sentrel's sites (a warehouse, with a time zone and a write lock). A *site* inside it is one of sentrel's zones (a freezer room, a chiller hall, a dock). Everything worth sharing lives in the address bar.

| Page | What it is |
| --- | --- |
| Overview | The project by service: freezing, chilling, docks and energy. Each figure links to the filtered list it summarises. |
| Sites | The project's zones with combined figures. A zone's summary meter is counted once. |
| Devices | Four tiles that filter, then kind chips, search, sort and 50 a page. Shown as a table or a floor plan in metres. Each row opens a side panel; each panel opens a full page with live and historical charts. |
| Events | Alarms in tabs. Acknowledge, clear and shelve, singly or in bulk. A silent gateway gathers the alarms behind it, and a flood is named as one. An activity view lists who changed what. |
| Energy | A month of metered energy by site. Flagged meters are left out and named, days with no reading are said rather than zeroed, and today is kept apart and projected. Exports as CSV. |
| Monthly report | Six tiles and a 12-month trend:<br>• energy, with a projection for a running month;<br>• the change against last month;<br>• hours inside the temperature band;<br>• median time to restore;<br>• devices reporting;<br>• open alarms. |
| Scheduling | sentrel runs each zone's schedule itself. The page shows each zone's profile, the last boundary sentrel crossed and the next step. A change that would run a step on equipment asks first. |
| Vendors | Each vendor integration and the pull health of the gateways behind it. |
| Device models | Each device type's declarations and reporting thresholds. A proposed threshold is previewed against how the devices actually report. |

**Controls on a device:**
- setpoint and defrost commands;
- the project's write lock;
- the in-service switch, with a note;
- sensor flags;
- edits;
- a bulk setpoint job, which sends four at a time and stops early when too many fail.

Each control is shaped by the person's permissions. A disabled control says which access it needs.

## How it tells the truth

- **A command is confirmed by its effect.** sentrel's lifecycle says whether a command was refused, is waiting on a vendor, or was sent. The console then watches the device's own reading. It says "confirmed" only when the device reports the new value. After three reporting intervals without that, it says the device never showed the change.
- **A refusal is shown in sentrel's words.** For example, a locked project refuses with its own message, and so does a vendor that takes no commands.
- **Energy is counted once.** A room's summary meter replaces its compressor meters on the days it has a figure, and only then. Its first figure after a gap carries the gap's energy, so those days are not filled in from the compressor meters as well. Reads respect sentrel's 92-day limit across clock changes.
- **Failed reads are not "none".** A tile, list or panel whose read failed says so, keeps the last good data where it has some, and offers a retry. With sentrel stopped mid-session, the console stays signed in, keeps what it last read and says so. It recovers when sentrel returns.
- **Polling, never pushed:**
  - every 2 s for a command in flight;
  - every 5 s for the live chart;
  - every 10 s for an open device;
  - every 30 s for lists;
  - every 60 s for slow reads;
  - nothing while the tab is hidden.

## Beyond the console it rebuilds

- **Shelving.** sentrel can set an alarm aside until a time, and the console shows and uses it.
- **Confirmation by effect,** as above, instead of a fixed timeout in the browser.
- **A floor plan** with a worst-of status per mounting point and the legend as its filter, instead of a map where a whole warehouse would be one dot.
- **Real-browser tests** against sentrel's simulator. They cover every incident it stages:
  - a silent probe;
  - a failing vendor feed;
  - a warming room;
  - a controller defrosting off its schedule;
  - a flood of door alarms;
  - a command refused;
  - a command that never confirms;
  - a sensor reading nonsense.

## Tests

```sh
bash scripts/gate.sh          # unit and page tests, type check, build, leak check
npm --prefix web run e2e      # real-browser tests; needs both stacks running as above
```

The page tests run against a fake sentrel in the test process. They include:
- an accessibility check on each page;
- rule tests that scan the source, for example "colours only from tokens" and "requests only through the client".

The browser tests use Playwright. They check every page at 390, 1024 and 1280 px, in light and dark, with no sideways scroll.

## Decisions

Short records in [docs/decisions](docs/decisions).
