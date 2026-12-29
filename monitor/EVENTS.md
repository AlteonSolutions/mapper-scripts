# Run monitoring – the event contract

What a cloud run tells the run monitor, and what the monitor makes of it.
Read this before changing `run_monitor.js` (the sender, served to clients'
browsers) or `monitor/server/` (the receiver and the portal). The two are
deployed separately and at different times, so this document is the thing
both sides keep to. A change that is not backwards compatible bumps `v`.

## Who sends, and when

Only a cloud run: a brand in `CLOUD_DECK` in `mapper.js`, which today means
Alford or Hey Fundraiser! with `?clouddeck=1` in the page address. A run on
Power Automate sends nothing – `test/alford/pilotgating.js` asserts that,
brand by brand. Power Automate runs may report later as `source: "pa"`; the
contract leaves room for it and nothing sends it yet.

Sending is fire and forget. `navigator.sendBeacon`, falling back to `fetch`
with `keepalive` and `mode: "no-cors"`, with a `text/plain` body so no CORS
preflight is needed. Nothing waits on the answer, no answer is read, and every
line of the sender is inside a `try`. A receiver that is down, slow or
refusing changes nothing about the run – `test/alford/runmonitor.js` runs one
against a receiver that answers 500 and checks the run is unchanged.

There is no key in the browser. Anyone can send to the receiver, so it
validates every event, rate-limits by address and by run, and treats what it
stores as unauthenticated telemetry.

## Transport

`POST <RUN_MONITOR_URL>/ingest`, one event per request, body a JSON object,
at most 64 KB.

| answer | meaning |
| --- | --- |
| 204 | stored (or a duplicate, ignored) |
| 400 | not a valid event; the body says which field |
| 403 | the `Origin` is not one of the brand sites |
| 413 | body over 64 KB |
| 429 | rate-limited |

## Fields every event carries

| field | type | rule |
| --- | --- | --- |
| `v` | number | contract version, `1` |
| `type` | string | `started`, `stage`, `warning`, `finished`, `failed`, `abandoned` |
| `submissionId` | string | `^\d{13}-[a-z0-9]{1,12}$` – `mapper.js` makes it from `Date.now()` and a random tail; it is also `x-submission-id` on the run's archive posts |
| `brand` | string | `alford`, `hf`, `sw`, `databasey` |
| `serial` | string | `MAPPER_VERSION`, e.g. `STANDALONE s468`; `^[A-Za-z0-9 ._-]{1,40}$` |
| `source` | string | `cloud` (`pa` reserved) |
| `ts` | string | the browser's clock, ISO 8601 |
| `at` | number | milliseconds since the run's submit click, from the page's monotonic clock; durations are taken from this, not from `ts` |
| `seq` | integer | 0, 1, 2… within the run. Beacons can arrive out of order; the receiver orders by `seq` and ignores a `seq` it has already stored |

The receiver adds `receivedAt` (its own clock) to everything it stores.

## The events

### `started`

Sent once, when the run has its submission id.

| field | type | rule |
| --- | --- | --- |
| `client.name` | string | ≤ 200 – the client name typed on the form |
| `client.email` | string | ≤ 254 – the contact email typed on the form |
| `analysisType` | string | ≤ 60 – `Analytics`, … |
| `archiveFolder` | string | ≤ 400 – where the run's files are filed, `<analysis type>/<brand>/<client>/<run>` |
| `page` | string | ≤ 300 – host and path of the page, no query string |
| `userAgent` | string | ≤ 300 |

Client name and contact email are the only personal data in any event (Duke's
decision, 21 Dec 2026). **Never** donor rows, donor names or addresses, or
anything else read from the client's file.

### `stage`

The run reached a step. `stage` is one of:

| stage | from | means |
| --- | --- | --- |
| `entries` | status line | checking the form |
| `datafile` | status line | building the processed data file |
| `numbers` | pipeline | computing the analytics |
| `prospecting` | pipeline | building the prospecting workbook |
| `template` | pipeline | fetching the deck template |
| `template-done` | pipeline | template in hand |
| `maps-sent` | pipeline | donors sent to the map service; `addresses` is how many |
| `maps-back` | pipeline | maps returned; `donors`, `seconds`, `estimateSeconds` |
| `maps-none` | pipeline | this run makes no maps |
| `deck` | pipeline | filling the deck |
| `modeling` | pipeline | building the modeling workbook |
| `fallback` | status line | the cloud build failed, and the run is posting to the analytics flow instead |

Optional numbers: `addresses`, `donors`, `seconds`, `estimateSeconds`, all
non-negative and finite.

### `warning`

A warning recorded in `MapperDiag` (`MapperDiag.warn`). `label` ≤ 200,
`detail` ≤ 1000. "No donor maps", "Pilot build failed", "Deck shapes not
found" and "No logo attached" are the usual ones. A warning does not end a
run.

### `finished`

The run ended and the client has what they came for.

| `outcome` | means |
| --- | --- |
| `ok` | files handed over on the page, no warnings |
| `ok_with_warnings` | files handed over, with at least one warning (no maps, missing shapes…) |
| `fallback` | the cloud build did not produce files, and the run submitted to the analytics flow instead – the client is served, but by the old path |

Also: `warnings` (count), `files` – up to 8 of `{ kind, bytes }` with `kind` one
of `deck`, `prospecting`, `modeling`, `map`, `datafile` – and `report`, the
full `MapperDiag` report as text, ≤ 30,000 characters.

### `failed`

The run stopped (`MapperDiag.fail`): the client is left without their files
and is looking at the "Send diagnostics" button. `label` ≤ 200, `detail` ≤ 1000,
`stage` – the last stage reached – and `report`, ≤ 30,000 characters.

The report is the same text the Send diagnostics button sends. It is built to
hold counts, sizes and timings only; the sender still cuts every line to 500
characters and the whole to 30,000 before it goes.

### `abandoned`

The tab closed (`pagehide`) after `started` and before `finished` or
`failed`. `stage` – the last stage reached – and `report`, as far as it got.
A run that has finished stays on the page with its files, so leaving it
afterwards sends nothing.

## What the receiver makes of them

One **run** per `submissionId`:

| field | from |
| --- | --- |
| `status` | `running` until a final event; then `ok`, `ok_with_warnings`, `fallback`, `failed` or `abandoned` |
| `stage` | the stage of the highest-`seq` `stage` event |
| `startedAt`, `lastEventAt` | receiver's clock |
| `durationMs` | `at` of the final event |
| `warnings` | count of `warning` events |
| `error` | label and detail of `failed` |
| `maps` | `donors`, `seconds`, `estimateSeconds` from `maps-back` |
| `brand`, `serial`, `client`, `archiveFolder`, … | from `started` |

Precedence, because beacons race and a guess can be wrong:

- `finished` or `failed` always settles the run, even over an `abandoned`.
- `abandoned` settles only a run that is still `running`.
- A run with no event for `STALE_MINUTES` (default 20 – the maps step alone
  can take several) is marked `abandoned` with `abandonedBy: "timeout"`. The
  sweep runs whenever the portal reads runs, so it needs no timer and works
  with the app scaled to zero.
- A `warning` after the end is stored and counted; it does not change `status`.
- At most 300 events are stored for one run; later ones are dropped.

Retention (Duke, 24 Dec 2026: strip, never delete, so the dashboard can show
all time):

- A run older than `RETAIN_DAYS` (default 90) is stripped of whose it was:
  `clientName`, `clientEmail`, `archiveFolder`, `page`, `userAgent`,
  `errorDetail` and `ipTag` are emptied and `strippedAt` is set. Its events, which hold
  the diagnostics report, are deleted. The row stays, with its brand, serial,
  times, outcome, stages and map timings, and keeps counting on the dashboard.
- Like the timeout, this is done when the portal reads, at most once an hour.

## Limits on the receiver

- `Origin` must be one of `ALLOWED_ORIGINS` (the brand sites). A browser always
  sends `Origin` on a POST; a request without one is refused.
- 120 events a minute from one address, 30 new runs an hour from one address,
  3,000 events a minute in all. These are per replica, and the app runs at most
  two.
- Strings are trimmed to their limits, control characters removed, unknown
  fields dropped.

## Benchmark records

One record per cloud run, sent once its files are handed over, after the
run's `finished` event. Why it is built this way is `BENCHMARKING.md`. The
receiver side is `monitor/server/lib/bench.js`. The sender is the shared
layer's: `benchmarkYears` in `alford_ppt_compute.js` works out the year rows,
`benchmarkRecord` in `mapper.js` adds sector, state and year end, and the
`benchmark` handler in `run_monitor.js` adds the run's id, brand and test
flag and posts it. Pilot only, behind `CLOUD_DECK`, fire and forget like the
run events, and held by `test/alford/pilotgating.js` to sending nothing on a
production run. `test/alford/benchmarkrecord.js` checks the record from a
real pilot run against `validateBenchmark` and the receiver.

`POST <RUN_MONITOR_URL>/ingest/benchmark`, a JSON object, at most 64 KB,
`text/plain` like the run events.

### What it carries

No name, email, file name or donor-level figure, ever. The receiver makes
the organisation key itself, from the run it already holds.

| field | type | rule |
| --- | --- | --- |
| `v` | number | `1` |
| `submissionId` | string | the run's, as on its events. Used to check the record, then dropped: never stored |
| `brand` | string | the run's brand |
| `sector` | string | the sector picker's key: `arts_culture`, `education`, `healthcare`, `human_services`, `environmental`, `religion`, `associations`, `family_foundation` |
| `state` | string | two-letter code of the state most of the client's donors live in; `""` if not known |
| `fyEndMonth` | integer | 1–12, the month the client's fiscal year ends |
| `test` | boolean | `true` for the synthetic client, the demo harness and CI. Optional; the receiver also drops known test clients by name |
| `years` | array | 1–15 year rows, below |

A year row: `fy`, the calendar year the fiscal year **ends** in (a July–June
year ending June 2026 is `2026`), and any of these, each a non-negative
number, left out where the run has no figure. Counts are whole numbers; rates
and shares are between 0 and 1; amounts are dollars.

Each is worked out the way the deck works out its own last-year figure, so a
client's last year is the number on its slides. Two names say "gift" but are
per donor, as on the deck: `medianGift` is the median of each donor's giving
that year (the deck's median gift), and `giftsUnder250Share` the share of
donors whose year's giving is under $250 (the deck's small-gift share). A
major donor is one whose year's giving reaches the threshold.

| figure | kind | figure | kind |
| --- | --- | --- | --- |
| `revenue` | amount | `donors` | count |
| `gifts` | count | `medianGift` | amount |
| `avgGiftPerDonor` | amount | `retentionRate` | rate |
| `newDonors` | count | `retainedDonors` | count |
| `recoveredDonors` | count | `avgGiftNew` | amount |
| `avgGiftRetained` | amount | `avgGiftRecovered` | amount |
| `upgradedDonors` | count | `downgradedDonors` | count |
| `top1PctShare` | rate | `giftsUnder250Share` | rate |
| `majorThreshold` | amount (the client's own) | `majorDonors` | count |
| `majorRevenue` | amount | `major10kDonors` | count (at a fixed $10,000) |
| `major10kRevenue` | amount | `consecutive5Donors` | count |
| `boardDonors` | count | `boardRevenue` | amount |
| `revenueIndividuals` | amount | `revenueFoundations` | amount |
| `revenueCorporations` | amount | `revenueOrganizations` | amount |
| `revenueOther` | amount | `fundraisingExpenses` | amount (latest year only) |

Most are already worked out for the deck in `alford_ppt_compute.js`; storing
them is reading them. Every year in the file up to the last full fiscal year
is sent, not only the last.

### What the receiver checks

| answer | meaning |
| --- | --- |
| 204 | taken (or a test run, acknowledged and dropped) |
| 400 | not a valid record; the body says which field |
| 403 | the `Origin` is not a brand site |
| 409 | not a run that has just finished: see below |
| 429 | rate-limited: 6 an hour from one address |
| 503 | `BENCH_KEY` is not set, so nothing is collected |

A record counts only for a run the receiver saw end `ok` or
`ok_with_warnings` in the last 15 minutes, of the same brand, sent from the
same address as the run's events, and only once per run. A year past the
client's last full fiscal year, worked out on the receiver's clock from
`fyEndMonth`, is refused. So are figures that disagree with each other
(more donors than gifts; new, retained and recovered donors over donors;
major donor revenue over revenue).

### What it keeps

- **The organisation key**: an HMAC, with `BENCH_KEY`, of the brand and the
  client's name from the run, the name first lowercased, punctuation
  collapsed and words like "the" and "inc" dropped. A rerun replaces the
  organisation's rows.
- **Staged**, then **moved**: a record waits at least 12 hours in
  `benchStaging`, then all ready records move together into `benchOrgs` (sector, state,
  region, year end, brand, serial, month updated) and `benchYears` (a row
  per fiscal year). Done by the app when anything uses it, at most every
  four hours.
- **Published**: `GET /benchmarks.json`, open to any page, holds, per brand
  and fiscal year, the 10th, 25th, 50th, 75th and 90th percentile of each
  figure for every peer group of at least 10 of that brand's organisations
  (`BENCHMARKING.md`, decision 7). The levels, each within one brand: `brand`
  (all its clients); `sector`; `sector_size`; `sector_size_region` (Census
  region). Every group carries its `brand`; no group mixes brands, and there
  is no group across brands. A figure is given only where 10 organisations
  in the group have it.

  ```
  { "v": 1, "generated": "2026-12-29", "minGroup": 10, "sizeBands": [...],
    "groups": [ { "brand": "alford", "fy": 2026, "level": "sector",
                  "sector": "arts_culture", "size": "", "region": "", "orgs": 14,
                  "figures": { "retentionRate": { "n": 14, "p10": .., "p25": ..,
                               "p50": .., "p75": .., "p90": .. }, ... } } ] }
  ``` Size bands are by the year's revenue:
  under $250K, $250K–1M, $1–5M, $5–25M, $25M and up. Two figures are
  worked out here, not sent: `costToRaiseDollar` (expenses over revenue) and
  `newDonorShare` (new donors over donors), because a count of new donors
  can't be compared between organisations of different sizes.
