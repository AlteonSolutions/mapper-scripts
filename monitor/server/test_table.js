/*
 * test_table.js – the Table Storage store, against Azurite.
 *
 *   npx azurite-table --inMemoryPersistence &        (in a scratch folder)
 *   cd monitor/server && npm ci && node test_table.js
 *
 * The suite tests the receiver on the in-memory store. This checks that the
 * Table Storage store answers the same six calls the same way: conflicts on
 * a stale etag, duplicates refused, millisecond times surviving the round
 * trip (they do not fit Table Storage's default Int32), a full-size report
 * fitting in one property, and a run ingested end to end. Not in CI: it
 * needs Azurite running.
 */
'use strict';

const http = require('http');
const { createApp, config } = require('./server');
const { makeStore, Conflict, Duplicate } = require('./lib/store');

// Azurite's published development account. Not a secret.
const CONN = process.env.TABLE_CONNECTION_STRING || 'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;'
    + 'AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;'
    + 'TableEndpoint=http://127.0.0.1:10002/devstoreaccount1;';

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}
async function throws(p, cls) { try { await p; return false; } catch (e) { return e instanceof cls; } }

(async () => {
    const cfg = config({ STORE: 'table', TABLE_CONNECTION_STRING: CONN, ALLOWED_ORIGINS: 'https://getdatabasey.com',
                         ALLOWED_USERS: 'duke@example.com' });
    const store = makeStore(cfg);
    await store.init();
    await store.init();   // twice: an existing table is fine

    const t = Date.now(), id = t + '-tbl' + Math.random().toString(36).slice(2, 6);
    const run = { submissionId: id, brand: 'hf', status: 'running', startedAt: t, lastEventAt: t, durationMs: null,
                  mapsSeconds: 61.5, eventCount: 0, clientName: 'Test' };
    await store.putRun(run, null);
    check('a second create of the same run is a conflict', await throws(store.putRun(run, null), Conflict), true);
    const got = await store.getRun(id);
    check('millisecond times survive the round trip', [got.run.startedAt, got.run.lastEventAt], [t, t]);
    check('a null comes back null, a fraction as itself', [got.run.durationMs, got.run.mapsSeconds], [null, 61.5]);
    got.run.status = 'ok';
    await store.putRun(got.run, got.etag);
    check('an update on a stale etag is a conflict', await throws(store.putRun(got.run, got.etag), Conflict), true);
    check('listRuns finds it from just before', (await store.listRuns(t - 1)).some(r => r.submissionId === id), true);
    check('and not from just after', (await store.listRuns(t + 1)).some(r => r.submissionId === id), false);

    const report = 'R'.repeat(29990) + '\n\u00e9\u00e9\u00e9';
    await store.addEvent(id, { seq: 1, type: 'finished', report }, t + 5);
    await store.addEvent(id, { seq: 0, type: 'started' }, t);
    check('a duplicate seq is refused', await throws(store.addEvent(id, { seq: 1, type: 'x' }, t), Duplicate), true);
    const evs = await store.listEvents(id);
    check('events in seq order, with their arrival time', evs.map(e => [e.seq, e.receivedAt]), [[0, t], [1, t + 5]]);
    check('a full-size report fits', evs[1].report === report, true);
    await store.deleteEvents(id);
    check('deleteEvents removes a run\'s events', (await store.listEvents(id)).length, 0);
    const { stripRun } = require('./lib/runs');
    const kept = await store.getRun(id);
    await store.putRun(stripRun(kept.run, t + 10), kept.etag);
    const back = (await store.getRun(id)).run;
    check('a stripped run reads back without the client and with when it was stripped',
        [back.clientName, back.strippedAt], ['', t + 10]);

    // End to end, through the receiver.
    const srv = createApp(cfg, store, { log: () => {} });
    await new Promise(r => srv.listen(0, r));
    const post = body => new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port: srv.address().port, method: 'POST', path: '/ingest',
            headers: { Origin: 'https://getdatabasey.com', 'Content-Type': 'text/plain' } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
        r.on('error', reject); r.end(JSON.stringify(body));
    });
    const id2 = Date.now() + '-tbe' + Math.random().toString(36).slice(2, 6);
    const base = { v: 1, submissionId: id2, brand: 'alford', serial: 'STANDALONE s470', source: 'cloud', ts: new Date().toISOString() };
    const codes = await Promise.all([
        post(Object.assign({}, base, { type: 'started', seq: 0, at: 0, client: { name: 'C', email: 'c@alford.com' } })),
        post(Object.assign({}, base, { type: 'stage', seq: 1, at: 500, stage: 'numbers' })),
        post(Object.assign({}, base, { type: 'stage', seq: 2, at: 900, stage: 'deck' })),
        post(Object.assign({}, base, { type: 'finished', seq: 3, at: 4000, outcome: 'ok', report: 'done' })),
    ]);
    check('four events at once, all taken', codes, [204, 204, 204, 204]);
    const r2 = (await store.getRun(id2)).run;
    check('none lost to the race: count, stage, status', [r2.eventCount, r2.stage, r2.status, r2.durationMs], [4, 'deck', 'ok', 4000]);
    srv.close();

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
