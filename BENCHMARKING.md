# Benchmarking – design

Status (25 Dec 2026): the receiver, the store, the percentiles and the
portal's Benchmarks area are built in `monitor/`; the record's contract is
"Benchmark records" in `monitor/EVENTS.md`. **Not built:** the sender in
`mapper.js` (the shared layer's), any deck slide (the brand threads'), merging
two keys by hand in the portal, and the SharePoint backfill. Where the built
version differs from the design below: the nightly job is not a scheduled
Container Apps Job but the app itself, settling staged records at most every
four hours when anything uses it (the retention works the same way), and
there is no quarantine for Duke to tick records through.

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
| brand | the page | Alford, HF, later others. Every peer group is within one brand (decision 7) |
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

- **Every peer group is within one brand** (decision 7). A brand's deck
  benchmarks its client only against that brand's own clients, because the
  consultant presenting it has to be able to speak to every organisation in
  the comparison. If a slide says "arts organisations like you" and 14 of the
  15 were another firm's, the first question ("how did you help them?") has
  no answer.
- **Peer groups narrow until they are too small.** Within the brand: sector ×
  size band × region, then sector × size band, then sector, then all of the
  brand's clients. The deck uses the narrowest with at least 10
  organisations. Below 10 even across all of the brand's clients, the deck
  shows no benchmark; it never borrows another brand's clients to make up
  the number.
- **It always says where the figures come from, and how many.** "Among 14
  arts and culture organisations Alford has worked with", never an unsourced
  "organisations like you". The count is what lets the consultant stand
  behind it.
- **Wording from the percentile**: top 10%, top 25%, above the middle, and so
  on. Below the middle is shown as room to grow, not as a ranking.
- **A slide or callout per brand** is the brand threads' work, once groups are
  big enough. Until then nothing in any deck changes.

## Backfill

The archive in SharePoint holds every past upload. Running the record over
those would give a starting sample now rather than in a year. With pools per
brand it matters more: a brand reaching 10 clients in a sector from new
runs alone could take years. The archive is filed by brand
(`Analytics/<brand>/<client>/...`), so each record gets its brand from where
the upload sits. It is the same
consent question as above, and it would be a one-off script Duke runs, not
part of the site.

## Who builds what

- **Shared layer:** the record in `mapper.js` (pilot only), the receiver's
  `/ingest/benchmark`, the benchmarks table, the exclusions, the tests, the
  nightly job and `benchmarks.json`.
- **The portal's thread:** the Benchmarks area of the portal, and the move of
  the monitor onto main and into Azure.
- **Brand threads, later:** a benchmark slide or callout in each deck.

## Decisions for Duke – decided 23 Dec 2026

1. **Consent:** current client agreements cover it. Every cloud run is
   recorded, with no consent line on the intake form, and the SharePoint
   archive may be backfilled by a one-off script Duke runs.
2. **Pseudonymous key:** an HMAC of brand and client name, so reruns replace
   and organisations can be followed year to year. Normalise the name before
   hashing, and keep a copy of the secret outside the Container App (see the
   review below).
3. **Storage:** Table Storage, browsed, filtered and exported from the
   portal. No Azure SQL.
4. **Intake fields:** none. The form does not change; state is derived from
   where most of the client's donors live. No budget band, subsector or data
   system.
5. **Minimum group size:** 10.
6. **Order:** deploy the run monitor and set `RUN_MONITOR_URL` first, then
   build benchmarks on it.

## Decided 29 Dec 2026

7. **Pools are per brand.** Percentiles are worked out within each brand only,
   and a brand's deck compares its client with that brand's clients alone,
   naming the source and the count. A brand without 10 clients in any group
   shows no benchmark. Nothing changes in what is collected: every record
   already carries its brand.

   **Still open, for Duke: a pool across brands.** Collecting the data is
   covered (decision 1). Using one firm's clients' figures to benchmark a
   different firm's clients is a separate question, even unattributed, and
   one for Duke or a lawyer. Until it is settled there is no cross-brand
   group anywhere: not in `benchmarks.json`, and not in any deck. If it is
   allowed later, it is shown only as its own thing ("across N organisations
   analysed on our platform"), never as a firm's clients.

   **What changes in code:** the portal thread's `aggregate` in
   `monitor/server/lib/bench.js` groups by brand first, so every group in
   `benchmarks.json` names its brand and no group mixes brands; the
   Benchmarks tab filters by brand; `test/alford/benchmarks.js` holds it to
   that. The sender (`run_monitor.js`, `mapper.js`) is unchanged.

---

## Review from the portal thread (23 Dec 2026)

Read against the run monitor as it is built (`monitor/`). For Duke, and for
the shared-layer thread. None of this is built. Duke has since decided the six
questions above.

### Who builds what – this section and Duke's brief disagree

*Who builds what* above gives the receiver endpoint, the benchmarks table and
the nightly job to the shared layer. Duke's brief for the portal thread gives
everything under `monitor/` to the portal thread: the `/ingest/benchmark`
endpoint, the table, the Benchmarks area, the nightly job and the deploy
changes. The shared layer owns the record `mapper.js` sends (pilot only,
behind `CLOUD_DECK`) and its tests; brand threads own any slide. The record's
shape is agreed in a new section of `monitor/EVENTS.md`, as the run events
were. This section should be corrected to match when it is next touched.

### 1. Anyone can write to it, and it is kept for good – the biggest gap

`/ingest` is open because browsers on clients' pages call it, and nothing in a
browser can prove a record is real. For run events that is acceptable: they
are telemetry, and a fake run is noise in a dashboard. A benchmark record is
different: it is kept for good, and it decides what a client is told about
itself ("top 25% for retention"). Anyone who reads `run_monitor.js` could post
records that move a peer group's percentiles, and nothing would show it.

What I would do, in this order:

- **Only a run the receiver saw finish counts.** The record carries the run's
  `submissionId`. The receiver accepts it only if that run exists, came from
  the same address, finished `ok` or `ok_with_warnings` within the last few
  minutes, and has not already sent a record. It then **drops the id**: it is
  used to check the record and never stored. That costs a forger a full fake
  run per record, from one address, under the rate limits already there.
- **Plausibility bounds** in the validation (a retention rate between 0 and 1,
  donors no more than gifts, years no later than the last full fiscal year),
  as `monitor/server/lib/validate.js` already does for run events.
- **Optionally, a quarantine.** At hundreds of records a year, new records
  could land as *pending* and count only after Duke ticks them in the portal.
  Cheap to build; Duke's call whether it is worth the clicks.

### 2. "Never joinable" is not quite true as designed

Storing no run id in a benchmark row is right, but it is not enough:

- **Table Storage stamps every row with the time it was written** (its
  `Timestamp` system property, which cannot be turned off). A benchmark row
  written seconds after a run's `finished` event can be matched to that run,
  and the run row holds the client's name. Azure SQL has no automatic
  timestamp, but the same matching works through the app's logs.
- **The organisation key can be recomputed.** The HMAC secret and the runs
  table (with names) sit in the same app, so the app, or anyone with its
  access, can rebuild any client's key. The doc says so (pseudonymous, not
  anonymous); it is worth Duke seeing the two points together.

What I would do: the receiver writes a checked record to a **staging** table,
and the nightly job moves every staged record into the benchmarks table at
once, so every row carries the job's time, not the run's. The run monitor
also gets a **retention period** for runs (90 days, say), purged by the same
nightly job. The doc mentions clearing the runs table "after a while"; nothing
does that yet. Once a run is gone, nothing links its record back to it.

### 3. The organisation key will not catch reruns as often as hoped

The key is an HMAC of brand and the client name **as typed on the form**.
"Riverside Arts", "Riverside Arts Center" and "riverside arts, inc." are three
keys, so a rerun often adds a second organisation rather than replacing the
first. Normalising before hashing (lower case, punctuation and spacing
collapsed, "inc", "the", "foundation for" and the like dropped) catches some.
The rest are better caught in the portal, where Duke can merge two keys he
recognises. Percentiles are not badly hurt by a few duplicates; a peer group
near the minimum size can be.

Losing or rotating the HMAC secret orphans every existing key for good, so it
needs keeping somewhere other than the Container App alone: Key Vault, or a
copy Duke keeps.

### 4. Table Storage or Azure SQL serverless, for "see it and query it"

| | Table Storage (as the run monitor) | Azure SQL serverless |
| --- | --- | --- |
| See the rows | the portal's Benchmarks area; also the Azure portal's Storage browser or Azure Storage Explorer, signed in with Entra once Duke has the *Storage Table Data Reader* role | the portal's area; the Azure portal's query editor; Excel (*Get Data → Azure SQL Database*, Microsoft sign-in) |
| Ask a question | filters on single columns only: no group by, no averages, no joins. Anything else is the portal's export into Excel | real SQL: "median retention of arts orgs raising $1–5M, by year" is one query |
| Cost | pennies a month | free within the [free offer](https://learn.microsoft.com/en-us/azure/azure-sql/database/free-offer): 100,000 vCore-seconds of compute, 32 GB data and 32 GB backup a month per database, up to 10 databases per subscription; set to pause rather than bill when the allowance runs out. This workload, written once a night and queried now and then, should stay well inside it. [Serverless rates](https://azure.microsoft.com/en-us/pricing/details/azure-sql-database/single/) apply past it. Check the calculator before relying on this. |
| Wake-up | none | a paused database takes up to a minute to answer. Writes come only from the nightly job (staging stays in Table Storage), so no client's run ever waits on it |
| Added to `deploy.sh` | about four lines: generate the HMAC secret into the Container App's secrets and pass it in as an environment variable. The tables are created by the app, and its identity already has the role | about 25 lines and one new tool: create a SQL server with Entra-only sign-in and Duke as admin, the database (serverless, free offer, pause when exhausted), a firewall rule for Azure services (and Duke's own address for Excel), then `sqlcmd` (go-sqlcmd, signed in as Duke) to create the app's managed identity as a database user and the schema |
| Added to the code | a second store beside `monitor/server/lib/store.js`, same pattern | a SQL store (the `mssql` package with a managed-identity token), a schema, and a way to change the schema later |

**My recommendation:** keep the staging table and the runs in Table Storage
either way, and **choose by whether Duke will write queries himself.** If the
portal's filters and the Excel export answer his questions, Table Storage
alone is less to run. If he wants to ask new questions without asking for a
screen, the nightly job writing into an SQL database on the free offer is the
better tool, at almost no running cost, for about a day's extra work and a
heavier deploy.

### 5. The nightly job and benchmarks.json

- **The job cannot live inside the app.** The app scales to zero, so a timer
  in it never fires. It should be a Container Apps **Job** on a schedule,
  running the same image with another command and the same managed identity:
  about eight lines in `deploy.sh`. It also needs pull access to the registry
  `az containerapp up` made.
- **benchmarks.json has to be public.** A deck reads it from the client's
  browser, and the storage account has public blob access switched off on
  purpose. The simplest home is the same app, at `/benchmarks.json`, excluded
  from sign-in like `/ingest`, and holding only groups of at least the minimum
  size. No new resource is needed.
- **Every year row stops at the client's last full fiscal year** (Duke's rule
  for every figure). The receiver should refuse a year past it, worked out
  from the record's fiscal year end and its recorded month, rather than trust
  the sender.

### 6. Smaller things

- **Sign-in exclusions.** `deploy.sh` excludes `/ingest` and `/healthz`
  from sign-in. Add `/ingest/benchmark` and `/benchmarks.json` explicitly;
  don't count on a prefix match.
- **Rate limits.** The benchmark endpoint needs its own limits (one record per
  run, a few per address per hour) rather than sharing the run events'
  budget.
- **Test runs** should be dropped by the receiver from what it can check (the
  synthetic fixture's client name, the CI origin) as well as from a flag the
  sender sets, since anyone can leave a flag out.
- **Export to Excel.** CSV is trivial. Real `.xlsx` from the portal means
  adding SheetJS to the server, pinned to the same tarball as the root
  `package.json`.
- **Volume.** At hundreds of rows a year, browsing in the portal and
  computing percentiles over the whole table each night is fine on either
  store for years. Nothing needs indexing beyond the organisation key.
