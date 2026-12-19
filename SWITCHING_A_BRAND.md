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
- `alford_pipeline.js:153` — the template path, currently hardcoded
- `alford_ppt_compute.js` — mostly brand-neutral: it computes the values a
  development analytics deck shows. A brand wanting a figure nobody else shows
  adds it here; it does not get its own copy.

---

## Before the second brand: make the pipeline brand-aware

Do this once. It is small, and skipping it means copying a thousand-line fill
map per brand and fixing every future bug four times.

1. Give the pipeline a **brand profile**: `{ template, fill, macro }`, in place
   of the hardcoded paths.
2. Have `mapper.js` choose the profile from the brand it already knows, rather
   than from `isAlford`.
3. Move Alford's existing paths into an Alford profile. Nothing about Alford's
   output may change — `decktest.js` is the proof, and it should stay silent.

## Then, per brand

**1. Collect two things before writing any code.** That brand's current deck
template, and a finished deck the macro produced for a real client, with the
data file behind it. The second is what makes this tractable: the whole Alford
effort was driven by diffing the browser's build against the known-good one
for the same input, shape by shape and chart by chart. Without a known-good
output you are reviewing slides by eye, which is how the first six defects got
to a client.

**2. Name the shapes.** `tools/build_deck_2_0.js` is the pattern: a script that
takes the designed deck and renames what the fill map needs to address,
asserting what it is about to touch and failing loudly if the designer has
moved it. Do not rename by hand in PowerPoint — names drift the moment a shape
is copied or grouped. `shapenames.js` catches that drift later.

**3. Write the fill map.** The per-brand work. Start from
`alford_deck_fill.js`: for Databasey and HeyFundraiser, whose decks carry
similar charts, most entries survive a change of shape name. For Schultz &
Williams, whose slides are mostly different, expect to write more of it — but
the values it draws on already exist.

**4. Add any brand-only figures** to `alford_ppt_compute.js`. Shared file,
guarded the way `BTT*` is: a value nobody's deck asks for costs nothing.

**5. Diff against the known-good deck** with `decktest.js` until the only
differences left are ones with a stated cause. That list is the deliverable,
not an empty diff.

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
