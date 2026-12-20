# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 20 Dec 2026, Alford's Donor Spotlight years, on `claude/alford-spotlight-fy`.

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
- **The modeling workbook is Alford's.** HF has no macro, so its profile builds
  the modeling file from Alford's, which names no brand but colours about a
  dozen cell styles Alford teal (006D63). Needs HF's own colours, or a
  decision that it does not matter.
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
- **`hfdeck.js` crashes on a real upload given without `--expenses`.** For
  an upload, `EXPENSES` defaults to none (line 79), so the full build has no
  cost-to-raise figure either. The sparse-build checks then read that
  figure's position off the full deck (`BTT_CostToRaiseDollar_Metric`,
  around line 571), get nothing, and stop with `TypeError: Cannot read
  properties of null (reading 'y')` before the summary - so the run reports
  nothing at all. The command in the first bullet above for a real HF upload
  hits this unless it adds `--expenses <n>`. `firstyear.js` passes
  `--expenses 250000` to get past it. Fix in `hfdeck.js`: skip or adapt the
  "steps up into the slot" checks when the full build has no expenses, and
  check that a real-upload run without `--expenses` reaches its summary.
  Found 20 Dec while writing `firstyear.js`; no deck is affected.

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

*None open.* (Checked 20 Dec: the Estate label format fault on Alford's
constituency slides is not in HF's template, whose Estate series is already
`"$"#,##0`.)

---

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
