# Working in this repo

A browser-side pipeline that turns a client's donor export into an analytics
deck and two workbooks. It replaces a Power Automate flow and an Excel macro,
brand by brand. Alford and Hey Fundraiser! are on it; Schultz & Williams and
Databasey are not yet.

Read `SWITCHING_A_BRAND.md` before starting on a brand, `OPEN_ITEMS.md` for
what is parked, and `test/alford/README.md` for what each test covers.

## Several sessions work here at once

Usually one per brand, and they do not know about each other. That is fine for
code — git handles it — and not fine for two things:

**The build serial.** `MAPPER_VERSION` is a count of commits touching the
served files, and it is the cache-buster on a 4.4MB deck template. Two
branches cut from the same commit compute the same number, and two builds
sharing a serial means a browser keeps the older template and nothing reports
it. `tools/stamp_version.js` refuses to stamp a branch that does not contain
`origin/main`; **stamp last, immediately before merging**, and if main has
moved since, rebase and stamp again. Rebasing without stamping again is the
easy mistake — there is no prompt for it — so CI runs `tools/check_stamp.js`,
which fails a pull request that changes a served file without moving the
serial past main's.

**Shared files.** `mapper.js`, `alford_pipeline.js` and
`test/alford/pilotgating.js` are touched by every brand's work. Rebase onto
`origin/main` before you start, not only before you merge.

**A fault that is not only yours.** Fix only what your thread owns. If the
same fault is in another brand's fill module, template or build script, fix
your brand's and add an entry under "Found in one brand, needs the other" in
`OPEN_ITEMS.md`; read that section when you start, and do your brand's half
of anything listed there. If the fault is in shared code (`mapper.js`,
`alford_pipeline.js`, the compute, the deck engine, the archive and
diagnostics plumbing), do not fix it in a brand thread: describe it to Duke
so the shared-layer thread can fix it once for every brand, with both brands
verified. A rule Duke gives for every brand is saved to memory, not this list.

## Production safety

The single rule: **nothing changes for a brand that has not moved.** A brand
still on Power Automate must submit exactly what it submitted before, get its
files the same way, and never see a field or step built for the pilot.

`test/alford/pilotgating.js` asserts this brand by brand and must stay green.
It exists because the pilot once leaked onto the production form — clients of
a brand that had not moved were being asked for fundraising expenses.

`CLOUD_DECK` in `mapper.js` is the gate, and it is all-or-nothing per brand.
One boolean turns on the intake fields, the Relationship Managers step, two
extra Data File columns, the download panel, the archive folder convention,
and skipping the analytics webhook. Adding a brand to it is not a small
change.

## Decks

The template is data, not something to edit by hand. PowerPoint renames shapes
whenever one is copied, grouped or duplicated, and the fill map addresses
every shape by name, so a hand edit in PowerPoint is a write that silently
goes nowhere. Template changes go through a build script — `tools/build_deck_2_0.js`
is the pattern — which asserts what it is about to touch and fails if the
designer has moved it.

Every chart and table starts at the client's first year, on every brand's
cloud deck: a client with less history than a chart's window gets fewer bars
or columns, never blank years in front with "$0" under them. Years inside the
client's history that happen to be empty stay. `leadYears` in each fill map
does it, and `test/alford/firstyear.js` holds every brand with a deck profile
to it - a brand added without a short-history build there fails CI.

A deck that builds is not a deck that is right. Render it and look:
LibreOffice to PDF, `pdftoppm` to PNG. Several defects reached a client
because the build reported success.

## Testing

Every pull request runs the suite, scoped by what it changes: one that changes
only `.md` files runs nothing, and one that changes only `monitor/` (and
Markdown) runs the run monitor's tests (`MONITOR` in `suite.js`). CI still
reports "tests" for both. Anything else, `mapper.js` included, runs everything. Which tests
is `test/alford/suite.js`, not the workflow — add a test and put it in `STANDALONE` there, or in `NEEDS_MORE`
with the reason it cannot run unattended. CI fails on a test file in neither
list, because three were once added and silently skipped for a day.

Run the whole suite locally anyway, not the files you touched. Twice a behaviour change left
a test asserting the old behaviour, and both times it was found by running
everything rather than by noticing.

Where there is an older deck to compare against, it is a **regression oracle,
not a correctness one**: it says what your build changed, not whether the
figure was right, because the macro was never audited either. Anything a
client will act on gets computed a second way, from the source data.

## Deploying

GitHub Pages serves `main`. After merging, wait for the new serial to appear
and check the served file is byte-identical to `main` — pushing is not
deploying, and a Pages build can lag by minutes.

## Git

Branch `claude/<topic>`. **Never merge without asking.** Keep commit messages
about why rather than what; the diff already says what.
