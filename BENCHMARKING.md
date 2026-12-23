# Benchmarking – design

Status: a proposal for Duke to mark up (23 Dec 2026). Nothing here is built.

## What it is for

To tell a client where it stands among organisations like it: "in the top
25% of arts and culture organisations for retention", "raising more per donor
than most human services organisations your size". To say that, we need a
store of every cloud run's top-level figures, kept so that no record can be
traced back to the organisation it came from, large enough per peer group to
be worth comparing against.

Collecting starts as soon as it is built; showing a comparison waits until a
peer group is big enough (see *Reporting*). The sooner it starts, the sooner
the first slide can.

## Where it lives: the admin portal

The run monitor (`monitor/`, on `claude/nice-mendel-iws90c`, not yet merged or
deployed) is a Container App in Alteon's Azure, behind Microsoft sign-in for
named users only, writing to Azure Table Storage through its managed identity.
Benchmarks belong in the same app, which becomes Alteon's admin portal:

```
client's browser                  Azure (Alteon)
mapper.js ──run events──────────► /ingest            ─► runs table        (named: client, email)
          └─benchmark record────► /ingest/benchmark  ─► benchmarks table  (no name, no email)
                                                         │
Duke ── Entra sign-in ──► portal:  Runs │ Dashboard │ Benchmarks (browse, filter, export)
                                                         │
                    nightly job ──► percentile table ──► benchmarks.json (published, aggregates only)
```

- **One portal, two areas**, both behind the existing sign-in. Runs and their
  diagnostics as built; Benchmarks to browse, filter by peer group and
  download as CSV or Excel for any question the screens don't answer.
- **Separate table, separate rules.** The runs table holds the client's name
  and email and can be cleared out after a while. The benchmarks table never
  holds either, and is kept for good. Neither refers to the other: no run id
  in a benchmark row, so the two cannot be joined back together.
- **Querying.** At our volume (hundreds of rows a year) the portal's filters
  and the export cover most questions. If Duke wants to write real queries,
  Azure SQL Database (serverless, pauses when idle) instead of Table Storage
  for this one table is the upgrade; see *Decisions for Duke*.

## What a record holds

One **organisation row** per organisation and one **year row** per organisation
per fiscal year, both keyed by the organisation key (below). A rerun replaces
that organisation's rows rather than adding to them, so an organisation that
runs every year counts once per year and can be followed over time.

### Context – who to compare with

| Field | From | Note |
| --- | --- | --- |
| sector | the sector picker (`arts_culture`, `education`, `healthcare`, `human_services`, `environmental`, `religion`, `associations`, `family_foundation`) | the primary peer group |
| subsector | a new optional intake field | only if Duke wants finer groups |
| state, region | a new intake field; until then, the state most of the client's donors live in | region = Census region, for when a state alone is too few |
| size band | from the file: last full year's revenue raised and donor count, banded | bands, not the figure, decide peer groups; the figure is kept for the bands to be redrawn |
| organisation budget band | a new optional intake field | the file sees only donated revenue |
| years of history | the file | at least two, as the run already requires |
| fiscal year end | the intake | so years line up across clients |
| brand | the page | Alford, HF, later others |
| data system | a new optional intake field (Raiser's Edge, Bloomerang, ...) | lets a skewed export be spotted |
| recorded | the run | month only, and the mapper serial |

### Figures – one row per fiscal year in the file

Most are already worked out for the deck in `alford_ppt_compute.js`, so storing
them is reading them, not computing anything new:

- revenue raised, unique donors, gifts, median gift, average gift per donor
- retention rate; new, retained and recovered donor counts and the average
  gift per donor of each (`LYAverageGift*`); retention by constituent type
- donors who increased or decreased their giving, and by how much
- the top 1% of donors' share of revenue; the share of gifts under $250
- major donors and their revenue, at the client's own threshold, and at a fixed
  one so different thresholds compare
- 5-year consecutive donors; board giving where the board list was given
- revenue by constituent type (individuals, foundations, corporations, ...)
- fundraising expenses, and so cost to raise a dollar (intake; last year only)

Keeping every year, not only the last, means every comparison can be on the
*same* fiscal year, and that growth can be benchmarked too ("top quarter for
retention improvement").

## Keeping it unattributed

- **Nothing that names.** No organisation name, email, logo, contact, file name
  or donor-level figure is stored. `test/alford/runmonitor.js` already looks for
  the upload's donor names in what the receiver stored; a benchmark test does
  the same for the client's name and email in the benchmarks table.
- **The organisation key** is a keyed hash (HMAC) of brand and client name,
  made by the receiver with a secret held only in the Container App. It lets a
  rerun replace its rows without the name being stored. Without the secret
  nobody can work out which key is whose; with it, Alteon could, so it is
  pseudonymous rather than anonymous. That trade is Duke's call (below).
- **Small groups are the real risk.** "Arts, Vermont, $4M raised" may be one
  organisation. The store keeps state and size, but nothing ever *shows* a
  comparison drawn from fewer than **10** organisations (see *Reporting*).
- **Consent.** Whether client agreements, or the intake form, cover using
  de-identified figures for benchmarks is a question for whoever owns them,
  settled before collecting. If a line on the intake form is the answer, the
  record carries whether it was agreed, and nothing is stored without it.

## What is not recorded

- **Test runs**: the synthetic client, the demo harness and CI. Each says so
  when it runs, and the receiver drops it.
- **Production runs.** Cloud runs only, behind `CLOUD_DECK`, and
  `pilotgating.js` holds a production run to sending nothing, as with the run
  monitor.
- **A failed run**: the record is sent only when the files are ready.

Sending it is fire and forget, like the run monitor: a receiver that is down
leaves the client's run exactly as it was.

## Reporting

A nightly job in the portal works out, for every peer group and fiscal year,
the percentiles of each figure, and writes **only those** to a small published
file, `benchmarks.json`. A deck reads that file; no deck ever queries the
store, and nothing in the file belongs to one organisation.

- **Peer groups narrow until they are too small.** Sector × size band × region,
  then sector × size band, then sector, then everyone. The deck uses the
  narrowest with at least 10 organisations, and says which it used ("among
  arts and culture organisations raising $1–5M").
- **Wording from the percentile**: top 10%, top 25%, above the middle, and so
  on. Below the middle is shown as room to grow, not as a ranking.
- **A slide or callout per brand** is the brand threads' work, once groups are
  big enough. Until then nothing in any deck changes.

## Backfill

The archive in SharePoint holds every past upload. Running the record over
those would give a starting sample now rather than in a year. It is the same
consent question as above, and it would be a one-off script Duke runs, not
part of the site.

## Who builds what

- **Shared layer:** the record in `mapper.js` (pilot only), the receiver's
  `/ingest/benchmark`, the benchmarks table, the exclusions, the tests, the
  nightly job and `benchmarks.json`.
- **The portal's thread:** the Benchmarks area of the portal, and the move of
  the monitor onto main and into Azure.
- **Brand threads, later:** a benchmark slide or callout in each deck.

## Decisions for Duke

1. **Consent:** do current agreements cover it, or does the intake form need a
   line? Does that decide backfill too?
2. **Pseudonymous key**, so reruns replace and organisations can be followed
   year to year, or fully anonymous rows that cannot be?
3. **Storage:** Table Storage, browsed and exported from the portal; or Azure
   SQL serverless, for writing queries directly.
4. **Intake fields:** state (or derive it from donors), budget band, subsector,
   data system: which are worth asking a client for?
5. **Minimum group size:** 10, or more?
6. **Order:** the run monitor has to be deployed first. Merge and deploy it,
   then build this on it?
