# Switching a brand to cloud runs

Alford went first, over about six weeks and thirty-six merged changes. This is
what that turned out to involve, written down so the next brand costs a
fraction of it.

The headline: **the plumbing is finished and shared. What repeats per brand is
the deck.** Every brand's analytics asks the same questions of the data — the
difference is which slide the answer lands on.

---

## What is already done, for every brand

None of this needs revisiting when a brand moves:

- the submission path, the mapping steps, the intake panel
- `analytics_compute.js` and the Data File it produces, with `computemirror.js`
  holding it identical to the macro's own output
- the download panel, the archive headers and folder convention, the
  diagnostics panel
- skipping the Power Automate analytics webhook on a cloud run
- `alford_deck.js`, which despite its name is a general OOXML engine — charts,
  labels, shapes, groups, package hygiene. Nothing in it knows about Alford.
- the deploy loop: `tools/stamp_version.js`, GitHub Pages, and a byte-compare
  of the served file against `main`
- `pilotgating.js`, which proves brand by brand that a brand which has *not*
  moved sees none of the above

## What is Alford's, and will need a counterpart

- `templates/alford/Alford_Analytics_Deck_2.0.pptx` — the design itself
- `alford_deck_fill.js` — the map from computed values to that deck's slide and
  shape names. This is the brand-specific artefact.
- its entry in `PROFILES` in `alford_pipeline.js` (deck, macro, fill module
  and brand colour), and the fill module's global in `GLOBALS` beside it
- `templates/alford/Alford_Analytics_Macro.xlsm` – the macro workbook the
  Interactive Modeling file is built from. It names no brand, but its cell
  styles are Alford teal, so every brand needs its own copy in its own
  colours (step 2)
- `alford_ppt_compute.js` — mostly brand-neutral: it computes the values a
  development analytics deck shows. A brand wanting a figure nobody else shows
  adds it here; it does not get its own copy.
- `templates/Alford-Cloud-Data-Upload-Template.xlsx` — the upload template a
  cloud-deck run offers. Each template asks only for the columns its run reads:
  Alford's deck reads Lifetime Giving and Relationship Manager, HF's Lifetime
  Giving alone (`HF-Cloud-...`), and everyone else shares
  `Analytics-Data-Upload-Template.xlsx` with neither. Build a new brand's from
  the original with `tools/add_upload_columns.js --columns ...`, and name it
  in `templateUrl()` in both `mapper.js` and `sector-selection.js`. A brand
  whose deck shows no portfolio figure also keeps the Relationship Managers
  step off (see the `uRM` gate in `mapper.js`).

---

## The pipeline is already brand-aware

Done, 19 Dec. `alford_pipeline.js` holds a `PROFILES` registry: a profile is a
deck design, the macro workbook the modeling file is built from, and the name
of the fill module. `SHARED` is everything else — the OOXML engine, the
computations, the workbooks, the maps — and no brand gets a copy of it.

Adding a brand is therefore an entry in `PROFILES` and a fill module of its
own. `mapper.js` passes the real brand, so one whose profile has not been
built yet stops with a reason instead of being handed Alford's deck.
`brandprofile.js` checks the registry against the filesystem.

## Then, per brand

**1. Decide which kind of verification you have.** This differs by brand and
decides how the rest of the work is checked.

*The deck is staying as it is.* Get a finished deck the macro produced for a
real client, with the data behind it, and diff against it. But be clear what
that proves: it is a **regression oracle, not a correctness oracle**. It tells
you what your build changed, which is worth a great deal for catching drift
you did not intend. It does not tell you the figure was right, because the
macro's output is not a specification — it is the behaviour of a program
nobody has audited either. A difference is a question, not a bug, and a match
is not a pass.

*The deck is new.* There is nothing to diff against, and inventing a
known-good copy by hand would only encode somebody's arithmetic as truth.
Verify the other way instead, which is the stronger way: compute every figure
independently from the source data and check the deck against that.
`verify.js`, `chartverify.js` and `branches.js` are that pattern — the value
is derived a second time, by different code, and compared.

Do the independent computation even where an old deck exists. A total can be
right while the halves behind it are wrong, and a diff against the old output
will say nothing at all about it.

**2. Name the shapes.** `tools/build_deck_2_0.js` is the pattern: a script that
takes the designed deck and renames what the fill map needs to address,
asserting what it is about to touch and failing loudly if the designer has
moved it. Do not rename by hand in PowerPoint — names drift the moment a shape
is copied or grouped. `shapenames.js` catches that drift later.

Both workbooks a client is handed are in the brand's colours (Duke, December
2026, for every brand). The prospecting workbook needs only a `colour` in the
brand's `PROFILES` entry: its deck theme's accent 1, six hex digits.
`alford_workbooks.js` styles the headers in it - white bold on the brand
colour, frozen - and sizes the columns and rows; `brandprofile.js` fails a
profile without one, or with one that is not its deck's accent 1.

Every cloud deck brand's prospecting workbook opens on the Prospect
Dashboard (Duke, 29 Dec 2026): eight circles, each a list's count that links to
the list, under the brand's logo. There is one design, `prospect_dashboard.js`,
the designer's (who drew it for Hey Fundraiser!), made from `hf_money_map.js`
by `tools/build_prospect_dashboard.js`. Layout, circles, order and links are
the same for every brand. A brand supplies a `dashboard` in its `PROFILES`
entry, and `brandprofile.js` fails a profile without one:

- `colours`: six hex digits each for `page` (behind everything), `ink` (every
  word and number), `ring` (the circle's line), `fill` (the circle) and `dash`
  (the dashed outer ring). Take them from the deck design, as Alford's are:
  the circle in its brand colour (accent 1), outlined in a darker shade of
  it, and accent 2 at 35% on white for the words. Words on the circle should
  read at 4.5:1 or better. Leave `dash` out: the dashed ring round the
  circles is a Hey Fundraiser! design element only (Duke, 29 Dec 2026), and
  `brandprofile.js` fails any other brand that has one.
- `font`: the deck's typeface, with its `panose` and `pitchFamily` copied from
  a `<a:latin>` in the deck's slides.
- `logo`: the name of a module holding the logo as a PNG, written by
  `tools/build_dashboard_logo.js <brand>` from the logo in the brand's deck.
  Add the brand there (where its logo is in the deck), add the module to
  `GLOBALS` in `alford_pipeline.js` and to `tools/served_files.js`.

Then render it and look, and check that `prospectingstyle.js` finds nothing of
another brand's in it. The lists themselves are the same for every brand, and
`prospectlists.js` holds them to that. Hey Fundraiser! alone calls the
workbook its Money Map (`prospectingName`, and `mapper.js` names the file);
every other brand keeps the prospecting name.

The modeling workbook takes more: no client opens a modeling file in Alford
teal.
`tools/build_hf_macro.js` is the pattern. It copies Alford's macro to
`templates/<brand>/`, swaps the teal for the brand's colours in
`xl/styles.xml` and nothing else, and fails if the colours it expects have
moved. Take the colours from the brand's deck design rather than inventing
them, point the brand's `PROFILES` entry `macro` at the new file, check that
Alford's modeling output is unchanged, and render both sheets to look at them.

**3. Write the fill map.** The per-brand work. Start from
`alford_deck_fill.js`: for Databasey and HeyFundraiser, whose decks carry
similar charts, most entries survive a change of shape name. For Schultz &
Williams, whose slides are mostly different, expect to write more of it — but
the values it draws on already exist.

Every chart and table starts at the client's first year (Duke, December
2026, for every brand): fewer bars or columns for a short history, never
blank years with "$0" in front. Take `leadYears`, `constituencyBoxes` and
`dropTableColumns` from either fill map, and add a short-history build for
the brand to `BUILDS` in `test/alford/firstyear.js`, which fails until it is
there. Cloud runs take a client with only two full fiscal years
(`CLOUD_MIN_FULL_FY` in `mapper.js`), so build it at two years as well as
four: list 2024 in the brand's `FIRSTS`, which `firstyear.js` also insists
on. Two years is where a deck shows what it does not handle: a year series
before the client's first (`beforeFirst` in `hf_deck_fill.js`), a retention
rate with no year before it, a Recovered line nobody can be on yet.

**4. Add any brand-only figures** to `alford_ppt_compute.js`. Shared file,
guarded the way `BTT*` is: a value nobody's deck asks for costs nothing.

**5. Check it, by whichever route step 1 gave you.** Where there is an old
deck, `decktest.js` diffs against it until every remaining difference has a
stated cause — that list is the deliverable, not an empty diff, and each entry
should say whether the old deck or the new one is right. Where there is not,
and for any figure that matters either way, derive it a second time from the
source data and compare. Then render the deck and read it: LibreOffice to PDF,
`pdftoppm` to PNG. Several Alford defects were only ever visible that way.

**6. Gate it.** Add the brand to `CLOUD_DECK` *behind the flag*, add a case for
it in `pilotgating.js`, and confirm the brand still behaves exactly as it does
today without `?clouddeck=1`.

**7. Pilot it.** Real clients, flag in the URL, alongside the existing process
rather than in place of it, so both outputs exist for the same upload. Alford
found eleven defects this way that no test had.

**8. Switch it on.** Only now does the brand stop needing the flag. Decide
deliberately what `CLOUD_DECK` means at that point — it stops being "pilot" and
becomes "this brand is on cloud", and the name should change with it.

**9. Retire the old path.** A cloud run posts nothing to the analytics webhook,
so that brand's flow simply stops firing — but leave it in place until a few
runs have landed. Check the archive: a brand on cloud files under
`<analysis type>/<brand>/<client>/<run>/`, and nothing should be arriving in
its `Original Data Files` any more.

---

## Hey Fundraiser!, where it stands

Steps 1 to 6 done, 20 Dec, and merged behind the flag; waiting on step 7.

- **The deck is new**, so it is verified the second way. `test/alford/hfdeck.js`
  builds it from a seeded synthetic client (or a real upload given as an
  argument), derives the figures again from the raw rows, and reads them back
  out of the finished slide and chart XML. It builds twice, once without the
  optional inputs, so the arms that take things off the deck are checked too.
- With no real client file yet, the client is a synthetic upload in
  `test/alford/fixtures/`. `test/alford/hfbrowser.js` runs it through the real
  mapper in a browser and hands the deck it gets back to `hfdeck.js --deck`.
  That found what the Node build alone could not: on the pilot's event grid,
  the word "Sponsorship" in the middle of each button swallowed the click.
- `tools/build_hf_deck.js` names the shapes in the designed Google Slides
  export. Most names are carried from Alford 2.0 by exact geometry - the HF
  slides are Alford's re-skinned - and the rest renamed against their text.
- `hf_deck_fill.js` is the fill map, ported from Alford's.
- The modeling workbook is built from `templates/hf/HF_Analytics_Macro.xlsm`,
  which `tools/build_hf_macro.js` makes from Alford's macro by swapping Alford's
  theme colours for HF's in `xl/styles.xml` - the teal rules become plum - and
  nothing else. Run it again if Alford's macro changes.

---

## Order

Take **Databasey or HeyFundraiser second**. Their decks are closest to
Alford's, so the brand-profile refactor gets proved on an easy case and the
fill map mostly carries over.

Take **Schultz & Williams last**. Most of its slides are different, so it is
the one that needs real fill-map work — and by then the refactor, the runbook
and the test harness will have been exercised twice.

## What goes wrong

Collected from the Alford run, because all of these cost a round trip:

- **A chart that looks right is not right.** Hidden filtered series, a point
  labelled twice, a series name on a label nobody moved. `charthygiene.js`
  exists because each of those shipped once.
- **PowerPoint's repair prompt** means a part nothing lists, usually a layout
  dragged in by a cloned slide. `packagecheck.js`.
- **A grouped shape's position is in the group's coordinate space**, not the
  slide's. Moving one by slide coordinates puts it somewhere else entirely.
- **A deck that builds is not a deck that is correct.** Render it and look at
  it: LibreOffice to PDF, `pdftoppm` to PNG. Several defects were only ever
  visible that way.
- **Stale tests pass.** Twice a behaviour change left a test asserting the old
  behaviour and nobody noticed until the suite was run in full. Run all of it,
  not the two files you touched.
- **A designed deck hides choices at the point level.** A designer recolours a
  series' labels point by point and leaves the series default as it was; the
  fill rewrites the points, the point labels go, and the default shows - dark
  figures on dark bars. Promote the designer's choice to the series in the
  build script. `charthygiene.js` will not catch it; rendering will.
- **A re-skinned chart can be rewired underneath.** HF's gift-level charts
  look like Alford's but stack the years the other way up, with each year's
  label fields tied to its own rows. Alford's fill wrote the rows Alford's way
  and two years in three lost their labels. Compare the template's cached
  rows, not just its series names.
- **Google Slides exports icons beside their group, not in it.** Remove or
  move the group and the white glyph stays behind, invisible on white or
  sitting on the wrong circle. Name the glyph and take it with its group.
- **The Node build is not the page.** It shapes the mapper's rows itself, so
  it cannot see the mapper shaping them differently - or a step a person
  cannot get through. Drive the page with the same upload and check the deck
  it hands back (`hfbrowser.js`), clicking where a person clicks.
- **`String.replace` reads `$` in the replacement.** Chart XML is full of
  `"$"#,##0`; pass a function as the replacement, never a string built from
  file content.
- **Matching the old deck is not the same as being right.** Worth repeating
  here because it is the easiest mistake to make under time pressure: a clean
  diff against the macro's output means the two programs agree, and they can
  agree about something wrong. Anything a client will act on gets computed a
  second way.
