# Run monitor

A private portal showing every cloud run: runs in progress and the step each is
on, whether each run worked, what went wrong when one didn't (with its
diagnostics report), and a dashboard of runs over time. It also keeps the
benchmark store (`BENCHMARKING.md`, and "Benchmark records" in `EVENTS.md`).

A cloud run happens entirely in the client's browser, so no server sees it
unless the browser says so. `run_monitor.js` (served with the mapper, cloud
runs only) says so; `monitor/server` receives it and serves the portal.

```
client's browser                        Azure (Alteon)
mapper.js ──► run_monitor.js ──beacon──► Container App "mapper-runs" ──► Table Storage
                                         │  /ingest   open, validated, rate-limited
Duke ──── Entra sign-in ────────────────►│  /, /api   portal, signed-in and allowed users only
```

## Decisions (Duke, 21 Dec 2026)

- **Storage:** a Container App beside donormaps, writing to Azure Table Storage
  through its managed identity. No key or connection string exists.
- **Portal:** served by the same Container App, behind Container Apps' built-in
  Microsoft (Entra) sign-in: single tenant, assigned users only, with
  `/ingest` and `/healthz` excluded. The server checks the signed-in name
  against `ALLOWED_USERS` as well, so a wrong auth setting fails closed.
  Nothing private lives in this repository, which GitHub Pages publishes.
- **What a report holds:** operational data – brand, serial, stage timings,
  warnings and errors, file sizes, map timings, the diagnostics report – plus
  the client name and contact email from the form. Never anything read from
  the client's file. `test/alford/runmonitor.js` looks for the upload's donor
  names and addresses in everything the receiver stored.
- **Scope:** cloud runs only. A brand on Power Automate sends nothing and loads
  nothing (`test/alford/pilotgating.js`). The contract reserves `source: "pa"`
  for the flow to report later.
- **Retention (24 Dec 2026):** after 90 days a run is stripped of the client's
  name, email, archive folder, timeline and report; the row stays, so the
  dashboard's "All time" range counts every run there has been
  (`monitor/EVENTS.md`, *Retention*).

Automatic reporting changes one thing deliberately: before, an account of a
failed run left the client's browser only when they pressed Send
diagnostics. On a cloud run it now goes on its own. The button is unchanged.

## Files

| | |
| --- | --- |
| `EVENTS.md` | the event contract – read it before changing either side |
| `../run_monitor.js` | the sender, a served file (in `tools/served_files.js`) |
| `server/server.js` | receiver, portal API and static portal |
| `server/lib/` | validation, rate limits, the run rules, the two stores, the dashboard figures |
| `server/public/` | the portal: runs, a run's detail, the dashboard |
| `server/public/theme.js` | light or dark before the page paints: the toggle's choice, kept in the browser, else the system setting |
| `server/public/fonts/` | Inter Tight, served by the app itself because the page's CSP allows no other origin; `OFL.txt` is its licence |
| `server/test_table.js` | the Table Storage store against Azurite (not in CI) |
| `infra/deploy.sh` | creates and configures everything in Azure |
| `infra/setup_deploy.sh` | once: lets GitHub Actions deploy on merge, with no stored secret |
| `infra/enable_benchmarks.sh` | once: the benchmark key's secret, and the two benchmark paths past sign-in |
| `server/lib/bench.js`, `server/lib/settle.js` | benchmark records: the checks, the organisation key, the percentiles, and moving staged records |

## Deploying

Deployed 24 Dec 2026 to `rg-donormaps`; `RUN_MONITOR_URL` in `mapper.js` holds
its address. A page served from `localhost` (the tests) never uses that
address, so test runs never reach it. These steps are for deploying it again,
or somewhere else.

1. Read `infra/deploy.sh`, then run it as someone who can create resources in
   the resource group donormaps lives in, and app registrations in the tenant:

   ```bash
   RG=<resource group> CAE=<container apps environment> STORAGE=<new account name> ALLOWED_USERS=<your sign-in> monitor/infra/deploy.sh
   ```

2. Check that `https://<fqdn>/healthz` says `ok`, and that `https://<fqdn>/api/runs`
   sends you to sign in rather than answering. Then open the portal.
3. Set `RUN_MONITOR_URL` in `mapper.js` to `https://<fqdn>`, stamp, and merge.
   Before that, a pilot run can be pointed at it by hand:
   `?clouddeck=1&runmonitor=https://<fqdn>`.
4. Make a test run of each brand with the flag and watch each appear live in
   the portal, then finish.

A server change ships itself: merging it to main runs
`.github/workflows/deploy-monitor.yml`, which builds the image tagged with the
commit, points the app at it, and checks the settings survived and the API is
still private. To redeploy main as it is, use "Run workflow" on that
workflow in the Actions tab. To go back, activate an older revision in the
Container App's Revisions page; each revision's image tag is its commit.

That needs a one-time setup, `infra/setup_deploy.sh`, run in Cloud Shell. It
lets this repository's deploy job sign in to Azure with no stored secret,
able to change only this app and its registry, and prints the four
repository variables to add.

By hand, from the repo's root, still works:

```bash
az containerapp up -n mapper-runs -g rg-donormaps --source monitor/server
```

Then check the settings survived:
`az containerapp show -n mapper-runs -g rg-donormaps --query "properties.template.containers[0].env[].name" -o tsv`
lists `STORE`, `TABLE_ENDPOINT`, `ALLOWED_ORIGINS`, `ALLOWED_USERS`,
`TRUST_PROXY` and `STALE_MINUTES`. If any is missing, run step 3 again.

## Running it locally

```bash
cd monitor/server && npm ci && AUTH_MODE=off ALLOWED_ORIGINS=http://localhost:8077 node server.js
```

The store is in memory then, and the portal is open at http://localhost:8080.
`AUTH_MODE=off` is refused with any store but memory. Point a page at it
with `?clouddeck=1&runmonitor=http://localhost:8080`.

## Tests

- `test/alford/runmonitorserver.js` – the receiver and portal API alone.
- `test/alford/runmonitor.js` – real pilot runs in a browser against the real
  receiver: success with maps, no maps, a failed build that falls back, one
  that fails outright, a tab closed mid-run, and a receiver that is down.
- `test/alford/pilotgating.js` – a production run loads and sends nothing.
- `monitor/server/test_table.js` – the Table Storage store, against Azurite.
