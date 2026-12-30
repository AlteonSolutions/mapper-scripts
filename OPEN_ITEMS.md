# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 30 Dec 2026, Hey Fundraiser!'s comparison slide built.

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
- **Donor Spotlight shows up to ten years** where the design shows five, and
  stays that way: Duke's decision, 23 Dec. It is the shared compute's
  behaviour, and matches the macro. HF now labels them
  FY17-style like its other charts (plain years for a January client);
  Alford's does too since 20 Dec (FY17-style, as all of Alford's deck).
- **Mary's three changes (20 Dec), done:** a short-history client's charts and
  table start at its first year, with no blank years in front (the journey
  still shows from two years, as Duke decided); a January fiscal year reads
  2025 instead of FY25 everywhere; and the download panel lists her two
  walkthrough videos. **Hidden since 28 Dec** at Duke's request, until he has
  the real links: put them in `HF_VIDEOS` in `mapper.js` and the section comes
  back. Mary asked for them in "the email that sends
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

Nothing listed today.

---

## Shared code, for the platform thread

Faults in the mapper, the compute, the deck engine or the pipeline, which every
brand runs. Fixed once, by the shared-layer thread, and never in a brand's.

Nothing listed today.

---

## The run monitor, deployed 24 Dec 2026

A private portal of cloud runs, live and over time (`monitor/`,
`run_monitor.js`), at the address in `RUN_MONITOR_URL` in `mapper.js`, behind
Microsoft sign-in for Duke only. Duke ran `monitor/infra/deploy.sh` into
`rg-donormaps`, beside donormaps, and a pilot run of each brand reported end
to end. After 90 days a run is stripped of the client's details and kept, so
the dashboard can count all time. Still open: the sign-in app's client secret
expires in two years (re-run step 5 of `deploy.sh` to renew it).

---

## Benchmarking, decided, next

`BENCHMARKING.md` (23 Dec 2026): storing each cloud run's top-level figures,
unattributed, so a deck can say where a client stands among organisations
like it. Duke decided its six questions on 23 Dec 2026, and decision 7 (pools
are per brand) on 29 Dec. The receiver, store, percentiles and portal tab are
built, the percentiles are worked out within each brand only, and since s513
every cloud run that hands its files over sends its record
(`benchmarkrecord.js`). Still to do: a real pilot run to watch it arrive in the
portal's Benchmarks tab, and the comparison slide below. Whether a
cross-brand pool is allowed at all is still Duke's to decide; until then there
is none, anywhere.

### The comparison slide (Duke, 29 Dec 2026)

One new slide in each brand's cloud deck, "How [client] compares": the
client's key figures against its peers, that brand's own clients only. Duke
chose this layout from three mockups; he has the mockup image (it is not in
the repo, because Pages would publish it). Three threads, **in this order**:

1. **Shared layer, first.** Done, s526 (see below).
2. **Hey Fundraiser!**: done. `comparisonOps` in `hf_deck_fill.js`, the slide
   itself at the end of `tools/build_hf_deck.js`, checks in
   `test/alford/hfcompare.js`.
3. **Alford**, its own deck: still to do, below.

Each thread deletes its part below when it is merged.

#### 1. Shared layer: done

Every cloud run's deck values now carry `values.benchmark`: the narrowest of
the brand's own groups for the client's last full fiscal year (or the year
before, once), or `null`. `alford_pipeline.js` fetches `/benchmarks.json`
from the run monitor once per run, with a 5-second limit, and a failure is
`null`, never a failed run. The shape:

```js
{ brand: 'alford', fy: 2026, level: 'sector_size', sector: 'arts_culture',
  size: '1m_5m', region: '', orgs: 14,
  figures: { retentionRate: { n, p10, p25, p50, p75, p90 }, ... },  // from the file
  client: { retentionRate: 0.58, medianGift: 118, newDonorShare: 0.21,
            costToRaiseDollar: 0.15, ... } }                          // the client's own, that fy
```

`client` is `benchmarkYears`' row for that `fy`, with `newDonorShare` and
`costToRaiseDollar` (only where expenses were entered) worked out as the
monitor does. `level` is `sector_size_region`, `sector_size`, `sector` or
`brand`. A brand thread can build against a fixture of it;
`test/alford/benchmarkchoice.js` has a made-up file to copy. A local test
page has no run monitor, so its runs get `null` unless the test names one
with `?runmonitor=`.

#### 3. Alford: the slide

The same slide as Hey Fundraiser!'s, in Alford's own palette and type, built
by Alford's thread in Alford's files. Three things settled in building HF's:
the footer says "in the same sector and size" only at that level (region added
or size left off to match, nothing at `brand`); past p10 or p90 the verdict is
"Ahead of" or "Behind more than 90% of peers"; and the slide spells it
"organizations", as the rest of the deck does.

- **Title:** "How [client] compares".
- **Subtitle, always naming the source and the count:** "FY2026, among 14
  arts and culture organisations raising $1–5M that [Alford / Hey
  Fundraiser!] has worked with". The wording follows the group's level:
  `sector_size_region` adds "in the West" (or the region);
  `sector_size` names the size; `sector` names only the sector; `brand` is
  "among 31 organisations [brand] has worked with". Never "organisations
  like you" without the source.
- **Up to six rows,** in this order, each shown only when the group has the
  figure (`values.benchmark.figures[key]`) **and** the client has it:

  | row | figure key | better is |
  | --- | --- | --- |
  | Donor retention | `retentionRate` | higher |
  | Median gift | `medianGift` | higher |
  | New donors (share of donors) | `newDonorShare` | higher |
  | Revenue per donor | `avgGiftPerDonor` | higher |
  | Top 1% share | `top1PctShare` | lower (less concentrated) |
  | Cost to raise $1 | `costToRaiseDollar` | lower |

- **Each row:**
  - a track, with the middle 80% of peers (p10–p90) in a light tint, the
    middle half (p25–p75) darker, and a tick at the median (p50);
  - the client as a dot, with its value;
  - on the right, the value and a verdict: "Ahead of N% of peers" when
    outside the middle half on the better side, "Behind N% of peers" on the
    worse side, otherwise "In line with peers". N is interpolated between
    the published percentiles, and capped at "more than 90%" or "fewer
    than 10%" past p10 and p90: the file holds nothing beyond them.
- **Footer:** "Peers are other organisations [brand] has worked with in the
  same sector and size. None is named or identifiable; a group is shown
  only with 10 or more."
- **Left out:** with `values.benchmark` `null`, or fewer than three rows to
  show, the slide is deleted, never left empty, through the existing
  `deleteSlides` pass.
- **Where it goes: right after the retention slides** (Duke, 30 Dec 2026),
  in both decks. That is after the deck's last slide about donor retention
  (retention rate by year, and retention by gift level). If it is unclear
  which slide that is in your deck, ask Duke rather than guess.
- **Every figure is the client's last full fiscal year,** the same `fy` as
  the group's.

**How, per brand:**

- **Alford:** the slide goes into the template through
  `tools/build_deck_2_0.js` or a new script on its pattern; the fill in
  `alford_deck_fill.js`. Six fixed rows of named shapes; rows not shown are
  hidden and the rest reflowed, as `reflow()` does on the retention slide.
- Never hand-edit the template in PowerPoint (CLAUDE.md).

**Tests and checks, per brand:**

- `shapenames.js` covers the new shapes.
- A fill test with three fixtures: a full group, where every row, verdict
  and dot position is checked against numbers worked out by hand; a group
  with only three figures (three rows); and `null` (slide deleted).
- `firstyear.js` / `shorthistory.js`: a one-year client still gets a correct
  slide. The slide is single-year, so `leadYears` does not apply; say so in
  the test rather than leaving it out.
- `pilotgating.js` stays green.
- Render it and look, for each fixture: LibreOffice to PDF, `pdftoppm` to
  PNG.
- Stamp last.
- A fault found in both brands' slides: fix your own and add it under
  "Found in one brand, needs the other".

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
