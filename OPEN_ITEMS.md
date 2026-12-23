# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 23 Dec 2026, Alford's short-history fixes, on `claude/alford-short-history`.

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

- **"ATTENTION" cannot be read on the findings slide.** Alford's template,
  slide 34 (30 in a deck without the optional slides): white on pale yellow,
  on findings 1 and 3. "BEHIND" and "ON TRACK" are fine. The build script
  should set those two labels dark. Seen on `alfordfill.js`'s full deck,
  23 Dec 2026, as was the next.
- **"03" breaks over two lines in its circle.** Alford's template, slide 35:
  "0" above "3" in the third takeaway's circle, while 01 and 02 fit. Seen in
  LibreOffice; look in PowerPoint before fixing. All three
  circles have the same settings, "03" is only the widest; if it breaks there
  too, the build script should take the side margins off all three.

---

## Shared code, for the platform thread

Faults in the mapper, the compute, the deck engine or the pipeline, which every
brand runs. Fixed once, by the shared-layer thread, and never in a brand's.

- **"Still working..." after a file is turned away.** Five seconds after an
  upload is rejected, the note "Still working - a large file can take a minute
  or two to read and prepare" appears under the red list of what to fix, and
  stays until another file is chosen, so a client may wait instead of fixing
  the file. In `mapper.js`, `startFileUpload` starts the five-second clock
  (`startSlowWatch`); a good read and a removed file both call
  `clearSlowWatch`, but `showUploadValidationError` does not. Calling it there
  should be the fix. No test covers it: upload a file with Gift Date renamed,
  wait six seconds, and check `#mapperSlowNote` is not showing. Found while
  recording HF's how-to video, 23 Dec 2026.

---

## Average gift panel: the figures exist, the decks do not show them yet

On Analysis of New, Retained and Recovered Donors (Alford slide 25, HF 23)
the template's panel reads "$500 Recovered, $250 Retained, $88 New", the
designer's samples. Both brands take it off today (`averageGiftPanel` in each
fill map: Alford's 'Group 3', HF's 'Google Shape;1919;p24') and widen the
AnalysisofDonors chart into its place. Duke wants it back (23 Dec 2026, for
every brand), with these rules:

- **Per donor, not per gift:** the slide is about donors.
- **Recovered is a donor who missed one year or more** and gave again: the
  compute's rule, and the chart's beside the panel.

The compute has the three figures for the last full fiscal year since s500:
`LYAverageGiftNew`, `LYAverageGiftRetained` and `LYAverageGiftRecovered` in
`alford_ppt_compute.js`, blank for a group nobody is in (at two years, nobody
is Recovered). `averagegifts.js` works them out a second way from the gift
rows; on the synthetic client they are about $1,650 New, $3,626 Retained and
$2,874 Recovered. What is left is each brand's, in its own files:

**Both brands**

1. Stop removing the panel; the chart goes back to its template width.
2. Write the three figures into the panel as whole dollars, in the deck's
   money format, by shape name. The heading carries the last full fiscal
   year ("FY25 Average Gift"). A blank figure shows a dash, never "$0".
3. Turn the fill test's "the panel is gone" check around: the panel is there
   with the compute's figures on the full deck, and a dash for Recovered on
   the two-year deck.
4. Render the full and two-year decks and look at the slide: the figures fit
   their boxes, nothing overlaps, the chart is back to its width.
5. Run the whole suite and `suite.js --check`; delete your brand's bullet
   below when done, and this entry when both are gone.

**Alford** (`alford_deck_fill.js`, checked in `alfordfill.js`): the steps
above.

**HF** (`hf_deck_fill.js`, checked in `hfdeck.js`): the steps above, and

- the slide's footnote, "Recovered donors are lapsed for 2+ years and come
  back to give. New Donors are first-time donors.", describes a rule nothing
  uses. Its first sentence should say they lapsed for a year or more, for
  example "Recovered donors gave nothing for a year or more and came back to
  give." It is template text, so it goes through `tools/build_hf_deck.js`,
  asserting the old text before it replaces it, not by hand;
- the commentary beside it ("Retained donors have the highest average gift;
  Recovered have the second highest; New donors have the lowest") is a sign
  of health to look for, not a claim about the client: check it still reads
  that way beside real figures;
- `hfdeck.js` checks the panel against its own derivation, the footnote's
  new text, and the dash on a two-year build.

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
