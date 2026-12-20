# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 20 Dec 2026, Alford fill fixes on `claude/alford-fill-fixes`.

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
  Alford's still reads 2017, 2018...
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
  GHL form's iframe, that iframe's address does not carry the flag on, which
  is worth checking before the pilot runs from a live brand page.

## Found in the mapper, every brand, not fixed

Shared code that production runs use, so noted rather than changed. Found
driving the synthetic HF upload through the page, 20 Dec.

- **A quick double-click on a mapping answer skips the next card.** Each click
  schedules its own move to the next card, so two clicks inside half a second
  move two cards and the one between is never answered - its appeal simply
  maps to nothing, and the step still reports that everything was mapped.
  Seen on the event step; the spotlight, constituent and gift-type steps are
  written the same way.
- **The step tracker leaves out Spotlight Mapping** for an Arts & Culture run,
  although the step itself runs. Cosmetic.

## Found in Alford's template, not fixed

- **Estate bar labels show unformatted figures** ("409664", no $ or comma) on
  the constituency slides. The template's Estate series caches its values as
  `General` where every other series has `"$"#,##0`, and the labels take
  their format from that. In the template itself, so in every Alford deck
  whose client has estate gifts. The fix belongs in
  `tools/build_deck_2_0.js`. Seen rendering the synthetic client, 20 Dec.
- **A short-history client's first constituency bar sits over a blank year**
  with a "$0" total, as the macro did. HF starts its charts at the client's
  first year instead (Mary's call); Alford's design has not been asked.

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
