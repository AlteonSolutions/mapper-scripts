# Checking the Alford deck against a real one

These scripts compare what `alford_ppt_compute.js` + `alford_deck.js` +
`alford_deck_fill.js` build against a deck the Excel/VBA pipeline actually
produced for a client, so the port can be judged on its output rather than on
inspection.

They need client files, which are **not in this repository** and must not be.
Run them from a working directory holding:

```
in/Alford_Macro.xlsm          the macro workbook the pipeline uses
in/Alford_Template.pptx       the deck template it fills
ref/<run>/<Client> Analytics.xlsm    the workbook that run left behind
ref/<run>/<Client> Analytics.pptx    the deck that run produced
ref/<run>/Donor Maps/*.png           the maps it placed
```

The paths at the top of each script name the reference run; change them for a
different client. `node` must be able to reach this repository's `node_modules`
for `xlsx`.

| script | what it checks |
| --- | --- |
| `verify.js` | every named value the macro reads, against the workbook that run produced |
| `chartverify.js` | every chart data block, against the "For PPT" cells the run left behind |
| `buildfull.js` | builds the deck end to end and writes `built.pptx` |
| `decktest.js` | diffs the built deck against the delivered one, shape by shape and chart by chart |
| `prospectingtest.js` | diffs the prospecting workbook against the delivered one, cell by cell |
| `packagecheck.js` | checks any .pptx or .xlsx against the structural rules Office enforces |
| `charthygiene.js` | checks any deck for the chart faults only PowerPoint shows — hidden series, a point labelled twice, a series name on a label that was not moved, a zero still labelled |
| `brandprofile.js` | checks each brand's deck profile against the filesystem — the template and macro it names are there, its brand colour is its deck theme's accent 1, its fill module sets the global the pipeline looks for, it has a Prospect Dashboard that builds (colours, typeface and a logo module the pipeline can load), and a brand with no profile is refused rather than quietly served Alford's deck |
| `suite.js` | not a test — the list of which tests CI runs and why the others cannot; `--check` fails if a test file is in neither list |
| `giftpair.js` | checks that slide 12's Average and Median Gift are still a mirror pair — same chart widths, the type labels centred between them, each heading and note in its chart's column, the two notes level with their accent lines |
| `managerstep.js` | drives the Relationship Managers step in a real browser, on a fixture it writes itself, and reads the submitted workbook to see that a stood-down manager's name actually left the file |
| `structurediff.py` | lists element structures our output has that no known-good file does |
| `browsertest.js` | drives `test-alford-pipeline.html` in a real browser and writes out what it produced |
| `seconddeck.js` | diffs a second client's deck against its original, skipping the four map slides |
| `hfdeck.js` | builds the Hey Fundraiser! deck from a seeded synthetic client, or a real upload given as an argument, derives its figures a second time from the raw rows and reads them back out of the finished slides and charts; builds it again without logo, board size, expenses or maps to check what comes off. `--fy January` checks a calendar-year client (2025, never FY25, anywhere in the deck); a real or made-up upload with under five years checks that charts start at its first year. Checks slide 24's average gift panel, per donor, with a dash for a group nobody is in. Checks slide 10's donor labels are readable where the line crosses a column, and that every colour tab's fold is darker than its tab. `--dump-values <file>` writes the computed values as JSON. Needs no client files |
| `hfcompare.js` | the slide "How [client] compares" in Hey Fundraiser!'s deck, against made-up peer groups: every verdict, dot, tick and band checked against positions worked out by hand; three figures leave three evenly spaced rows; no group, or fewer than three rows, no slide; the wording at every level names only what the group shares; a one-year client's slide (four rows, no retention or new donors); retention and cost to raise a dollar the same as on the rest of the deck. `--out <dir>` keeps the decks for rendering. Needs no client files |
| `hftheatre.js` | a second synthetic HF client, Synthetic Theatre Co in `fixtures/`, run through `hfdeck.js`: a different seed, city, state and zip, mixed gift types, and a donor line that runs into its revenue columns, which the Arts Center's never does - so slide 10's label colouring is exercised. `--write-fixture` writes the fixture again from its seed. Needs no client files |
| `hfbrowser.js` | runs the synthetic HF upload in `fixtures/` through the real mapper in a browser - every mapping card answered where a person clicks, the form with board size, expenses and a logo - then checks the mapper's Data File kept every event row, every file handed over is sound, and `hfdeck.js --deck` finds nothing wrong with the deck. Needs no client files |
| `modelingbrand.js` | builds each brand's modeling workbook from the synthetic client through the macro its profile names, and checks HF's carries HF plum (56153C) and no Alford teal (006D63) anywhere, Alford's still carries its teal, and the two differ in `xl/styles.xml` alone with the same formulas on both model sheets. `--out <dir>` keeps the workbooks. Needs no client files |
| `mappingclicks.js` | answers every event and spotlight card with a double-click, for a production brand and for the pilot, and checks no card was skipped; uploads before the sector is recorded, and checks the step tracker still lists the spotlight step. Needs no client files |
| `deckchecks.js` | builds every deck `hfdeck.js` and `alfordfill.js` build, and runs `packagecheck.js` and `charthygiene.js` on each, which CI otherwise never ran on a built deck. A brand added to the pilot adds its build here. Needs no client files |
| `chartworkbook.js` | builds every deck `hfdeck.js` and `alfordfill.js` build and checks, chart by chart, that the embedded workbook PowerPoint opens on Edit Data holds what the chart shows at the cells the chart names - each series' name, categories, values and number format. It reads the files itself rather than calling the code that wrote them. A brand added to the pilot adds its build here, as in `deckchecks.js` |
| `firstyear.js` | for every brand with a deck profile, builds a deck for a client whose data starts in FY22 - and, for HF, one with only two years, from FY24 - and scans every chart and table header for an earlier year - every cloud deck starts at the client's first year. Knows nothing about any brand's slides; a brand with a profile and no short-history build in its `BUILDS` fails |
| `lastfullyear.js` | runs the synthetic upload on 19 Dec 2025 with FY26 - the unfinished year - added: large gifts from existing donors, event and spotlight gifts, and forty donors who gave only in FY26. Checks every table the compute hands on, and for every brand with a deck profile every deck value, is identical with and without FY26; that Median Donor Lifetime Value matches a second derivation under the rule; and that no deck, chart workbook, prospecting or modeling workbook carries an FY26 label. Also checks the data would show a leak without the rule. `--out <dir>` keeps the files. Needs no client files |
| `shorthistory.js` | how much gift history a run asks for, in a browser, for Alford and HF. Production still refuses a file with under six years at upload. A cloud run takes it, and counts full fiscal years against `CLOUD_MIN_FULL_FY` (two, in `mapper.js`): at upload when the fiscal year start month is already chosen, turning a one-year file away before the mapping steps, and again at submit, where a one-year file uploaded before the month stops before anything is sent. Both say the same thing: the years found and the years needed. Two years finishes. Files are written relative to today. Needs no client files; and that no "Still working" note follows a file turned away at upload, for too little history or a missing Gift Data sheet |
| `averagegifts.js` | the three figures for the average gift panel on Analysis of New, Retained and Recovered Donors (`LYAverageGiftNew`, `LYAverageGiftRetained`, `LYAverageGiftRecovered` in `alford_ppt_compute.js`): the average per donor, not per gift, in the last full fiscal year, for each group. Works them out again from the gift rows alone - giving by year, the client's First Gift Date or else the earliest gift - on the synthetic client whole and cut to two years, where Recovered is blank. Needs no client files |
| `benchmarkrecord.js` | the benchmark record a cloud run sends (`benchmarkYears` in `alford_ppt_compute.js`, `benchmarkRecord` in `mapper.js`, the `benchmark` handler in `run_monitor.js`): the synthetic client's last-year figures are the deck's own, every year's revenue, donors and gifts again from the gift rows, nothing past the last full fiscal year; a real pilot run sends one record after `finished`, with the sector, the state most donors live in (full names counted) and the year end, flagged a test, with nothing from the file or the client's name or email; `validateBenchmark` accepts it, and the real receiver takes and stages it as a client's run. The same run fetches the published percentiles once and is handed its own brand's peer group, never Alford's though Alford's fit better. Also run for a monitor-only change |
| `benchmarkchoice.js` | which peer group the pipeline hands a cloud deck as `values.benchmark`, from a made-up `benchmarks.json` with groups for two brands: the narrowest that exists (sector, size and region, then sector and size, then sector, then all the brand's clients), a level with an unknown key skipped, another brand's group never chosen, the last full year then the year before once; the client's figures with it, new-donor share and cost to raise a dollar worked out as the monitor does; the size bands and regions the same as `monitor/server/lib/bench.js`; a failed, slow or wrong fetch gives `null`. Also run for a monitor-only change |
| `alfordfill.js` | builds Alford's deck from the synthetic upload in `fixtures/` - the full nine years, the last four, the last two, and a client ending FY24 - and reads back every gift-level legend (fiscal years, all three slides) and constituency change box (blank, not the template's sample figure, where the year before raised nothing), that every constituency series labels in whole dollars, that a four-year client's constituency charts, boxes and table start at its first year with each box under its bar, that slide 26's average gift panel (25 in a deck with no comparison slide) carries the compute's per-donor figures (a dash where nobody is in a group) and not the designer's samples, that the revenue chart's donor labels are white wherever they fall on a column, that every colour tab's fold is darker than its tab, and the short-history text and series: no '5 Year Donors' row under five years, no year before the first on the per-year charts or legends (nor the first itself on Retention by Gift Level), no Recovered line at two years, no bare sign on a retention tab, a journey timeline spread along its whole line, and on the closing slides a readable ATTENTION pill and takeaway numbers that cannot wrap. `--out <dir>` keeps the decks for rendering. Needs no client files |
| `alfordcompare.js` | the slide "How [client] compares" in Alford's deck (slide 25, after Retention by Gift Level), against made-up peer groups: every verdict, dot, tick and band checked against positions worked out by hand; three figures leave three evenly spaced rows; no group, or fewer than three rows, no slide; the wording at every level names only what the group shares, FY26-style for every client; a long name takes a smaller size, never a second line; a one-year client's slide (four rows, no retention or new donors, and nothing for `leadYears` to trim, since the slide holds one year); retention and cost to raise a dollar the same as on the rest of the deck. `--out <dir>` keeps the decks for rendering. Needs no client files |
| `shapenames.js` | checks every brand's template carries each shape its fill map writes, exactly once; `node shapenames.js hf` for one brand |
| `pilotgating.js` | drives the mapper brand by brand, flag and no flag, and checks that only a brand on the pilot sees any of it - and that the deck a pilot brand is handed is built on its own template, and that only a pilot run loads the run monitor's script or sends it anything, even with a monitor named in the address |
| `cloudprogress.js` | drives a Hey Fundraiser! pilot run with the map service faked and watches the steps and progress bar a cloud run shows: every step in order, the bar only moving forward and ending full, a time left while the maps are out, the run's maps time remembered; no maps step without addresses; "Taking longer than usual" past the estimate; a failed build following the fallback to "Submitted". Needs no client files |
| `runmonitor.js` | drives pilot runs with the page pointed at the real run-monitor receiver (`monitor/server`, in-memory store) and checks the events against `monitor/EVENTS.md`: a Hey Fundraiser! run with maps (every stage, the map timing, the files and report on `finished`), an Alford run with no maps, a failed build that falls back to the analytics flow (outcome `fallback`) and one whose fallback post is refused (`failed`, with the error and report), a tab closed while the maps are out (`abandoned`, at its stage), a receiver answering 500 to everything (the run unchanged), and a run on `localhost` with no monitor named, which must not load or reach the deployed one. On every run, that nothing from the client's file - donor names, street addresses - reached the receiver. Needs no client files |
| `runmonitorserver.js` | the run monitor's receiver and portal API on their own: what `/ingest` refuses (events outside the contract, a foreign or missing origin, over 64 KB, rate limits by address, by new runs and by run), duplicates and out-of-order beacons, a real ending winning over "abandoned", the timeout marking a quiet run abandoned, the portal and API refusing anyone not signed in and allowed, and the dashboard's figures. Needs no client files |
| `prospectingstyle.js` | for every brand with a deck profile, builds the prospecting workbook the way the pipeline does and checks it is styled in the profile's colour - white bold headers on the brand colour, frozen, wrapped; columns sized to their contents; taller rows - that every cell reads back as it was written, and that `packagecheck.js` passes it. A run with no brand colour stops. Every brand's opens on the Prospect Dashboard, whose eight circles, one per list, are checked for the count each shows and the list it opens, and that no list is without one; and it is in the brand's own colours, typeface and logo, with no colour, typeface or logo of another brand's. `--out <dir>` keeps the files. Needs no client files |
| `prospectlists.js` | takes the synthetic upload in `fixtures/` through a real pilot run of every brand with a deck profile, mapped the same way, and checks the eight prospect lists each hands over are the same, cell for cell, as the first brand's - the lists are meant to be one set of rules for every brand. Also that every Planned Giving prospect is a consecutive giving donor and the ones left out are deceased or had a year not above $0, which is why the two often show the same count. `--keep <dir>` keeps the workbooks. Needs no client files |
| `modelingtest.js` | builds the Interactive Modeling workbook and checks its sheets, Setup values, table and surviving names against the delivered one |

`decktest.js` carries a list of differences with a known cause. It prints
`UNEXPLAINED differences` separately, and that number is the one to watch: a new
difference cannot hide among the known ones.

`browsertest.js` is the one that proves the browser path rather than the Node
one. Serve the repository (`node serve.js 8077`), point it at a workbook the
mapper produced, and it drives the page with Playwright and saves the three
files it got back. Its output matches the Node build's page for page, which is
what says the two are the same code doing the same thing.

## Checking a file will actually open

LibreOffice, SheetJS, openpyxl and python-pptx all open files Office refuses.
A deck and a workbook rendered perfectly to PDF through four rounds while
PowerPoint and Excel offered to repair them both, so **a clean render says
nothing about whether a file is sound.** Two tools, in this order:

```
node packagecheck.js built.pptx modeling.xlsx prospecting.xlsx
python3 structurediff.py built.pptx in/Alford_Template.pptx ref/<run>/<Client>.pptx
```

`packagecheck.js` is the rules: every part typed, every content-type entry
real, every relationship resolving, the package still naming its own document,
nothing stranded, and the handful of element orders that are easy to break by
appending. It only finds what someone thought to write a rule for, and
everything in it was written after Office rejected a file for it.

`structurediff.py` is the one that finds what no rule anticipated. It lists,
for every element, the sequence of its direct children, and reports any
sequence our output has that neither the template nor a delivered file ever
shows. That is a short list, and the faults have been in it every time -
including two invalid paragraph structures that three rounds of reading the
code had missed. **Reach for it first, not last.**

Two rules of thumb earned the hard way:

- A rule that fails a known-good file is a bad rule, not a finding. Both
  originals and the template are the definition of correct here; any check
  that flags them needs fixing before it is believed.
- The same fault usually exists in both writers. `docProps` claiming sheets
  or slides that were deleted was fixed in the workbook two rounds before
  anyone thought to look for it in the deck.

For a visual check, convert both decks to PDF and compare page images:

```
soffice --headless --convert-to pdf --outdir out built.pptx
pdftoppm -r 72 out/built.pdf a/p
pdftoppm -r 72 delivered.pdf b/p
```

The modeling workbook can be compared the same way, and as of the last run all
twenty of its pages render identically to the delivered one.

As of the last run, thirteen of the deck's twenty pages are pixel for pixel
identical to the delivered one and the whole deck differs by 19,671 pixels out
of 7,776,000. Most of that is deliberate: data labels are capped at 11pt here,
where the macro grew them to 15pt on slide 4 and 18pt on the event spotlights.
The rest is the differences `decktest.js` already lists.

A second client's deck, checked the same way: 254 of 255 text shapes identical
(the one is the date, which comes from the clock), every category axis
identical, and the only chart differences the ones that list already covers.

All three deliverables open in Office without a repair prompt, confirmed on
the second client's data.
