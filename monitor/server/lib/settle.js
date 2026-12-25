// Moving staged benchmark records into the benchmarks tables, and
// publishing the percentiles. Run by the app itself, at most every few
// hours, when anything uses it (like the runs' retention), because the app
// scales to zero and a timer in it would never fire.
//
// A record is moved only once it has waited `minAgeMs` (12 hours), and all
// the records ready are moved together, so a benchmark row's write time is a
// batch's, not the finish of the run it came from. Within a day that still
// narrows it down when there are few runs; what makes a record impossible to
// tie to a client is the run being stripped of its name at 90 days.
'use strict';

const { aggregate } = require('./bench');

const month = ms => new Date(ms).toISOString().slice(0, 7);

async function settle(store, nowMs, opts = {}) {
    const minAge = opts.minAgeMs === undefined ? 12 * 3600e3 : opts.minAgeMs;
    const ready = (await store.listStaged()).filter(s => nowMs - (s.rec.stagedAt || 0) >= minAge)
        .sort((a, b) => (a.rec.stagedAt || 0) - (b.rec.stagedAt || 0));
    // A later record for the same organisation replaces an earlier one.
    for (const { id, rec } of ready) {
        await store.putOrg({
            orgKey: rec.orgKey, brand: rec.brand, sector: rec.sector, state: rec.state, region: rec.region,
            fyEndMonth: rec.fyEndMonth, serial: rec.serial, updated: month(nowMs),
        });
        await store.replaceYears(rec.orgKey, rec.years);
        await store.deleteStaged(id);
    }
    let published = await store.getPublished();
    if (ready.length || !published || opts.republish) {
        published = Object.assign({ v: 1, generated: new Date(nowMs).toISOString().slice(0, 10) },
            aggregate(await store.listOrgs(), await store.listYears(), opts));
        await store.putPublished(published);
    }
    return { moved: ready.length, published };
}

module.exports = { settle };
