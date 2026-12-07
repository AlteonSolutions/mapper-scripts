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
| `browsertest.js` | drives `test-alford-pipeline.html` in a real browser and writes out what it produced |
| `seconddeck.js` | diffs a second client's deck against its original, skipping the four map slides |
| `modelingtest.js` | builds the Interactive Modeling workbook and checks its sheets, Setup values, table and surviving names against the delivered one |

`decktest.js` carries a list of differences with a known cause. It prints
`UNEXPLAINED differences` separately, and that number is the one to watch: a new
difference cannot hide among the known ones.

`browsertest.js` is the one that proves the browser path rather than the Node
one. Serve the repository (`node serve.js 8077`), point it at a workbook the
mapper produced, and it drives the page with Playwright and saves the three
files it got back. Its output matches the Node build's page for page, which is
what says the two are the same code doing the same thing.

**Run `packagecheck.js` on anything before calling it good.** LibreOffice opens
packages that Office refuses - it rendered a deck and a workbook perfectly while
PowerPoint and Excel were both offering to repair them - so a clean PDF says
nothing about whether the file is sound. It takes any number of files:

```
node packagecheck.js built.pptx modeling.xlsx prospecting.xlsx
```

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
