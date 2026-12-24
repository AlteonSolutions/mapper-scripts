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
  `clientName`, `clientEmail`, `archiveFolder`, `page`, `userAgent` and
  `errorDetail` are emptied and `strippedAt` is set. Its events, which hold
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
