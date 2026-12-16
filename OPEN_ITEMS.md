# Open items

Things parked mid-flight, so they survive the end of a session. Delete a line
when it is done rather than letting the list rot.

Last touched: 16 Dec 2026, mapper.js at STANDALONE s344.

---

## The interactive map is blocked by OpenStreetMap

**Seen:** the deck's map slides are fine, but opening the interactive HTML
shows a grid of *"Access blocked — App is not following the tile usage policy
of OpenStreetMap's volunteer-run servers"*, HTTP 403, in place of every tile.

**Why the two differ:** the PNG is rendered server-side, so the map service
fetches the tiles once, from a container. The interactive HTML is a Leaflet
page that fetches tiles from *the viewer's* browser — opened from a local file,
so no Referer and a generic User-Agent, which is exactly what
`tile.openstreetmap.org` refuses under its usage policy. Nothing changed on our
side for this to start happening; OSM enforces it when it feels the load.

**Where the fix goes:** the DonorHeatMaps repo, not this one. `alford_maps.js`
is only the client — it asks for a map and stores what comes back. The
interactive page's basemap needs to come off `tile.openstreetmap.org` and onto
a provider that permits embedding: CARTO basemaps (there is already a key) or
MapTiler/Stadia with a token.

**While you are in there:** check whether the PNG renderer draws from the same
tile source. If it does, it is working on borrowed time for the same reason,
and the deck is the half that matters.

**Before using the CARTO key anywhere new:** rotate it. It was pasted into a
chat and has to be treated as burned.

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
