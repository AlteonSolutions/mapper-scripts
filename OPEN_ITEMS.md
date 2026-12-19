# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 19 Dec 2026, mapper.js at STANDALONE s344.

---

## Two Power Automate changes, waiting on Duke

Neither blocks anything today — the code is live and behaves as it did before
until the flows change.

**1. File the archive by header.** Every archive POST now carries
`x-archive-folder`, already built and already stripped of the characters
SharePoint refuses: `Analytics Runs/<client>/<date time>`. In the archive flow,
the Tenant Folder Path expression becomes:

```
concat('/', decodeUriComponent(triggerOutputs()['headers']?['x-archive-folder']))
```

Until then everything still lands in `/Original Data Files`. Afterwards every
brand's uploads move to the new structure, not only the pilot's — agreed on
15 Dec. Create file makes missing folders in a nested path; if the tenant
errors on that, add a Create new folder step ahead of it.

**2. The diagnostics email.** A new flow — *When an HTTP request is received* →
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
