# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 21 Dec 2026, HF deck polish, on `claude/hf-deck-polish`.

---

## Hey Fundraiser! deck, on main behind the flag

Merged and live behind `?clouddeck=1`, not yet piloted. Steps 1-6 of
`SWITCHING_A_BRAND.md` are done; it has only ever seen synthetic data.

- **No real client file yet.** Until there is one, the client is synthetic:
  `test/alford/fixtures/Synthetic Arts Center - Development Data File.xlsx`,
  written by `hfdeck.js --write-upload`. `hfbrowser.js` runs it through the
  real mapper and checks the deck handed back. When a real HF upload exists,
  run `node test/alford/hfdeck.js <upload.xlsx> --event "<appeal>=<event>:Gift" ...`
  on it, and the deck its pilot run produced with `--deck`.
- **"Donor Lifetime Value" was relabelled "Median Donor Lifetime Value"** on
  the takeaways slide, because the figure is a median. A design decision made
  in code; confirm with HF's designer.
- **Donor Spotlight shows up to ten years** where the design shows five. That
  is the shared compute's behaviour (it matches the macro). HF now labels them
  FY17-style like its other charts (plain years for a January client);
  Alford's does too since 20 Dec (FY17-style, as all of Alford's deck).
- **Mary's three changes (20 Dec), done:** a short-history client's charts and
  table start at its first year, with no blank years in front (the journey
  still shows from two years, as Duke decided); a January fiscal year reads
  2025 instead of FY25 everywhere; and the download panel lists her two
  walkthrough videos. **The video URLs are placeholders** on example.com:
  swap them in `HF_VIDEOS` in `mapper.js` when Mary sends the real ones, or
  blank one to drop its line. Mary asked for them in "the email that sends
  each client's deck"; there is no such email in this code, so they went in
  the panel instead, as Duke chose.

- **Upload templates split (20 Dec).** SW, Databasey, and Alford and HF
  without the flag now download an Analytics template with neither pilot
  column; Alford's pilot gets both, HF's pilot Lifetime Giving only, and HF
  no longer shows the Relationship Managers step. sector-selection.js picks
  the template from `clouddeck=1` on its own page; when the mapper runs in the
  GHL form's iframe, the flag now goes with it as well (20 Dec), and
  `pilotgating.js` checks that brand by brand. **The live pages do not use
  the iframe, though:** read on 20 Dec, getdatabasey.com/heyfundraiser and
  /alfordanalytics load `sector-selection.js` and `mapper.js` straight into
  the page, so the mapper reads `?clouddeck=1` from the page's own address
  and the pilot already worked there. The iframe change only matters if a
  page goes back to embedding the form.

---

## Found in one brand, needs the other

A fault one brand's thread found and fixed in its own files that another
brand's files have too. HF's fill map and build script were ported from
Alford's, so they share mistakes. The thread that found it fixes only its own
brand and adds an entry here; the other brand's thread picks it up when it
starts, does its half, and deletes the entry. Shared code is not for this
list: a fault in the mapper, the compute, the deck engine or the pipeline
goes to the shared-layer thread, which fixes it once for every brand.

Each entry says: found in which brand, which brand still needs it, the file,
what is wrong, and how the fix was checked (the test that now covers it).

- **Sample average gifts in every deck.** Found in HF, Alford still needs it,
  and it is wrong for every client, not only a short one. Slide 25's panel
  says "$500 Recovered, $250 Retained, $88 New" under the client's own
  fiscal year; they are the template's figures. In `alford_deck_fill.js` take
  the panel off (group 'Group 3', and the slide 25 chart can take its width)
  until the compute has the averages - `averageGiftPanel` in
  `hf_deck_fill.js` is the pattern. Remove it, not hide it, or "$500" stays in the
  file. `hfdeck.js` checks nothing of it is left ("no average gift panel").
- **Text on a short history.** Found in HF, Alford still needs it, in
  `alford_deck_fill.js`. '5 Year Donors' prints " Donors" with no number when
  there are none, which is every client with under five years, already
  accepted today; HF takes the row off under five years and prints "0 Donors"
  otherwise. The other three show only at two years: a bare "+" under each
  retention dial with no rate the year before (HF leaves it blank), "Over the
  next 1 years" on the journey, and a Recovered line at zero on New, Retained
  and Recovered, when recovering takes three years (HF drops it). All four seen
  on an Alford deck built from FY24. `hfdeck.js` checks each on HF, and
  `firstyear.js` runs it at two years and at four.
- **Journey timeline runs past the last year.** Alford only, seen while
  building the above. On slide 17 onwards the timeline keeps its six-year
  spacing for a shorter history, so the line carries on past the client's
  last year - at four years as well as two. HF spreads the years so the line
  ends on the last one (`hf_deck_fill.js`, the timeline in `journeyOps`).
- **Donor labels unreadable on revenue columns.** Found in HF, Alford still
  needs it. The revenue-and-donors chart (HF slide 10, Alford slide 11,
  `TotalRevenueandDonorChart`) puts each donor count just above its point,
  and where the line runs inside a column the label is dark grey on the
  column. Alford's columns are dark teal (006E63), so the same thing happens.
  HF's fix is `contrastLineLabels` in `hf_deck_fill.js`, switched on by
  `lineLabelContrast` on the chart: both axes are fixed, each label is placed
  against the column behind it, and it turns white there (or moves below its
  point if it would straddle the column's top). Checked by `hfdeck.js`
  ("labels plainly on a column are white") and exercised by `hftheatre.js`,
  whose donor line does cross a column. The function is the same for any
  brand and could move into the deck engine; that is the shared layer's call.
- **Colour tab folds.** Found in HF, for Duke to decide for Alford. HF's
  colour tabs (slides 3 and 21) fold over the card's edge, and most folds
  were drawn in the tab's own colour, so Duke had them made a shade darker
  (`tools/build_hf_deck.js`, "polish"; checked by `hfdeck.js`, "every fold
  darker than its tab"). Alford's template has fold shapes on slides 3, 23
  and 31-34; nobody has looked at their colours.

---

## Alford's deck, at two years of history

Cloud runs take a client with three full fiscal years (`CLOUD_MIN_FULL_FY`
in `mapper.js`; the six-year minimum is production's alone, and
`shorthistory.js` checks both). Retention needs only two. HF's deck is clean
at two; Alford's still draws an empty third year on the charts that compare
the last three years with each year as a series, because the fill trims years
off a chart's categories (`leadYears`) but never drops a year's series:

- Transactions per Month (slide 13): a flat line at zero.
- Distribution by Gift Level, all three (14-16), and Retention by Gift Level
  (20): the year in the legend with nothing drawn.

Alford is clean there at three years. Its thread fixes `alford_deck_fill.js`:
`beforeFirst` in `hf_deck_fill.js` is the pattern - the year's series is
dropped in place, so the other years keep their template colours, and
`giftLevelLegend` takes the year off the drawn legend. A retention rate needs
the year before as well, so the client's own first year is dropped from
Retention by Gift Level too. To see it, in `alfordfill.js` change
`build('four years', 2022)` to 2024 and in `firstyear.js` add 2024 to
Alford's `FIRSTS`. When it passes, the shared-layer thread lowers
`CLOUD_MIN_FULL_FY` to 2 and moves `shorthistory.js` with it.

## Average gifts by kind of donor are not worked out

On Analysis of New, Retained and Recovered Donors (Alford slide 25, HF 23),
the template draws a panel reading "$500 Recovered, $250 Retained, $88 New".
Those are the designer's sample figures. The compute has no such values, and
the fill maps wrote only the panel's heading, with the client's own fiscal
year, so every deck built carried the samples as if they were the client's.

HF now takes the panel off (`averageGiftPanel` in `hf_deck_fill.js`) and
widens the chart into its place. **Alford still sends the samples**: see "Found in
one brand, needs the other". To bring the panel back, the shared-layer thread
adds the three averages to `alford_ppt_compute.js`; each brand's fill then
writes them, with a test that derives them a second way. Recovered is blank
where nobody recovered, and at two years nobody can.

## One Power Automate change, waiting on Duke

It blocks nothing today — the code is live and behaves as it did before
until the flow exists.

**The diagnostics email.** A new flow — *When an HTTP request is received* →
*Send an email (V2)*:

| field | value |
| --- | --- |
| To | `duke@getdatabasey.com` |
| Subject | `decodeUriComponent(triggerOutputs()['headers']?['x-subject'])` |
| Body | `concat('<pre>', string(triggerBody()), '</pre>')` |

The `<pre>` is what stops the report collapsing into one paragraph. Then set
`PA_DIAG_URL` in `mapper.js`, which is `''` today, and re-stamp. While it is
empty the Send diagnostics button copies the report and opens a mail draft, so
nothing is lost in the meantime; `test/alford/downloadpanel.js` already covers
the posting path by serving a patched copy with a URL filled in.

---

## Settled, in case it comes back

**OpenStreetMap blocking the interactive map** (16 Dec, deployed 17 Dec as
`donormaps:v2`). The page carries its own basemap now instead of fetching
tiles from the client's browser, which is the thing OSM refuses. If blank or
grey tiles ever reappear, start at `test/README.md` in DonorHeatMaps — and
remember that a refusing tile server answers 200 with a picture saying so,
so "an image arrived" proves nothing.

**The archive folder** (19 Dec, mapper.js s346). Cloud runs file under
`<analysis type>/<brand>/<client>/<run>/` with the upload beneath in
`Uploaded Data`, matching how the old flow already filed two years of runs.
Production runs send no folder header at all, so they file exactly where they
did — a folder from them as well would stand a second, near-identical run
folder beside the one their analytics flow already makes.

See `SWITCHING_A_BRAND.md` for what moving the next brand across involves.
