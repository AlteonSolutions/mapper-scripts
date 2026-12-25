/*
 * runmonitorserver.js – the run monitor's receiver and portal API, alone.
 *
 *   node test/alford/runmonitorserver.js
 *
 * The receiver (monitor/server) is open to anyone, because browsers on
 * clients' pages call it with nothing to authenticate them. So this checks
 * what it refuses as much as what it keeps:
 *
 *   - an event outside the contract (monitor/EVENTS.md) is refused, field by
 *     field, and nothing is stored for it;
 *   - an origin that is not a brand site, a body over 64 KB, and too many
 *     events from one address are refused;
 *   - a duplicate is ignored, and beacons arriving out of order still give
 *     the right current stage;
 *   - a real ending wins over "abandoned", and a run that goes quiet is
 *     marked abandoned by the timeout;
 *   - the portal and its API answer only a signed-in, allowed user;
 *   - the dashboard's figures, from runs made here by hand;
 *   - past the retention period, a run stripped of whose it was and its
 *     events deleted, with the all-time counts unchanged.
 *
 * Runs on the in-memory store, so it needs nothing but the repo. The Table
 * Storage store is the same six calls; monitor/README.md says how to try it
 * against Azurite.
 */
'use strict';

const path = require('path');
const http = require('http');
const SRV = path.join(__dirname, '..', '..', 'monitor', 'server');
const { createApp, config } = require(path.join(SRV, 'server.js'));
const { memoryStore } = require(path.join(SRV, 'lib', 'store.js'));

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

const ORIGIN = 'https://getdatabasey.com';
let clock = Date.UTC(2026, 11, 21, 15, 0, 0);
const now = () => clock;

function start(env, lim) {
    const cfg = config(Object.assign({ ALLOWED_ORIGINS: ORIGIN, ALLOWED_USERS: 'duke@example.com' }, env));
    const store = memoryStore();
    const srv = createApp(cfg, store, { now, limits: lim, log: () => {} });
    return new Promise(r => srv.listen(0, () => r({ srv, store, port: srv.address().port })));
}
function req(port, method, p, body, headers = {}) {
    return new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, res => {
            let b = ''; res.on('data', c => b += c);
            res.on('end', () => resolve({ status: res.statusCode, body: b, headers: res.headers }));
        });
        r.on('error', reject);
        if (body !== undefined) r.write(typeof body === 'string' ? body : JSON.stringify(body));
        r.end();
    });
}
const post = (port, ev, origin = ORIGIN, extra = {}) =>
    req(port, 'POST', '/ingest', ev, Object.assign({ 'Content-Type': 'text/plain', Origin: origin }, extra));
const DUKE = { 'x-ms-client-principal-name': 'Duke@Example.com' };
const getJson = async (port, p, headers = DUKE) => { const r = await req(port, 'GET', p, undefined, headers); return JSON.parse(r.body); };

let n = 0;
function idAt(ms) { return String(ms) + '-t' + (n++).toString(36); }
function ev(id, seq, type, extra) {
    return Object.assign({ v: 1, type, submissionId: id, brand: 'hf', serial: 'STANDALONE s470', source: 'cloud',
                           ts: new Date(clock).toISOString(), at: seq * 1000, seq }, extra);
}
const started = (id) => ev(id, 0, 'started', { client: { name: 'Test Arts', email: 'mary@example.org' },
    analysisType: 'Analytics', archiveFolder: 'Analytics/HF/Test Arts/2026.12.21 10.00', page: 'getdatabasey.com/heyfundraiser', userAgent: 'test' });

(async () => {
    let { srv, store, port } = await start({ AUTH_MODE: 'easyauth' });
    try {
        console.log('\nwhat it refuses');
        const id = idAt(clock);
        const bad = [
            ['no version', Object.assign(started(id), { v: undefined })],
            ['an unknown type', ev(id, 0, 'deleted')],
            ['an unknown brand', Object.assign(started(id), { brand: 'acme' })],
            ['a malformed submission id', Object.assign(started(id), { submissionId: '../../etc' })],
            ['a serial with markup in it', Object.assign(started(id), { serial: '<script>' })],
            ['an unknown stage', ev(id, 1, 'stage', { stage: 'rm -rf' })],
            ['a negative count', ev(id, 1, 'stage', { stage: 'maps-sent', addresses: -1 })],
            ['a seq that is not a whole number', Object.assign(started(id), { seq: 1.5 })],
            ['an outcome not in the contract', ev(id, 2, 'finished', { outcome: 'great' })],
            ['an unknown file kind', ev(id, 2, 'finished', { outcome: 'ok', files: [{ kind: 'donors.csv', bytes: 1 }] })],
        ];
        for (const [what, body] of bad) check('refuses ' + what, (await post(port, body)).status, 400);
        check('refuses a body that is not JSON', (await post(port, 'nope')).status, 400);
        check('refuses an origin that is not a brand site', (await post(port, started(id), 'https://evil.example')).status, 403);
        check('refuses a request with no origin', (await req(port, 'POST', '/ingest', started(id), { 'Content-Type': 'text/plain' })).status, 403);
        check('refuses a body over 64 KB', (await post(port, 'x'.repeat(70 * 1024))).status, 413);
        check('refuses a GET', (await req(port, 'GET', '/ingest')).status, 405);
        check('and stored nothing for any of it', store._dump().runs.length, 0);

        console.log('\nwhat it keeps, and how');
        const long = 'L'.repeat(5000);
        check('takes a started event', (await post(port, Object.assign(started(id), { client: { name: long, email: 'mary@example.org' }, junk: 'dropped' }))).status, 204);
        check('answers the brand site\'s CORS', (await post(port, ev(id, 1, 'stage', { stage: 'numbers' }))).headers['access-control-allow-origin'], ORIGIN);
        // Out of order: seq 3 arrives before seq 2.
        await post(port, ev(id, 3, 'stage', { stage: 'template' }));
        await post(port, ev(id, 2, 'stage', { stage: 'prospecting' }));
        check('a duplicate is answered and ignored', (await post(port, ev(id, 2, 'stage', { stage: 'prospecting' }))).status, 204);
        let run = (await store.getRun(id)).run;
        check('the current stage is the highest seq, not the last to arrive', run.stage, 'template');
        check('every event counted once', run.eventCount, 4);
        check('long text is cut to its limit', run.clientName.length, 200);
        const stored = (await store.listEvents(id))[0];
        check('fields outside the contract are not stored', 'junk' in stored, false);
        await post(port, ev(id, 4, 'stage', { stage: 'maps-sent', addresses: 1200 }));
        await post(port, ev(id, 5, 'warning', { label: 'Deck shapes not found', detail: 'x\u0000y\u001bz' }));
        await post(port, ev(id, 6, 'stage', { stage: 'maps-back', donors: 1200, seconds: 61.2, estimateSeconds: 59.4 }));
        // The tab closes just as the run finishes; the beacons cross.
        await post(port, ev(id, 8, 'abandoned', { stage: 'modeling', report: 'partial' }));
        await post(port, ev(id, 7, 'finished', { outcome: 'ok_with_warnings', warnings: 1,
            files: [{ kind: 'deck', bytes: 4.5e6 }], report: 'line one\nline two\u0007' }));
        run = (await store.getRun(id)).run;
        check('a real ending wins over a crossing "abandoned"', [run.status, run.abandonedBy], ['ok_with_warnings', '']);
        check('the duration is the browser\'s own count', run.durationMs, 7000);
        check('map timing kept', [run.mapsAddresses, run.mapsDonors, run.mapsSeconds, run.mapsEstimate], [1200, 1200, 61.2, 59.4]);
        const evs = await store.listEvents(id);
        check('control characters stripped from a warning', evs.find(e => e.type === 'warning').detail, 'xyz');
        check('the report keeps its lines, loses the bell', evs.find(e => e.type === 'finished').report, 'line one\nline two');

        console.log('\nendings');
        const a = idAt(clock);
        await post(port, started(a));
        await post(port, ev(a, 1, 'abandoned', { stage: 'deck' }));
        run = (await store.getRun(a)).run;
        check('a tab closed mid-run is abandoned, at its stage', [run.status, run.abandonedBy, run.endStage], ['abandoned', 'pagehide', 'deck']);
        await post(port, ev(a, 2, 'failed', { label: 'Upload failed', detail: 'Server returned 500', stage: 'fallback', report: 'r' }));
        run = (await store.getRun(a)).run;
        check('a later failure replaces the guess', [run.status, run.errorLabel, run.endStage], ['failed', 'Upload failed', 'fallback']);

        const q = idAt(clock);
        await post(port, started(q));
        await post(port, ev(q, 1, 'stage', { stage: 'maps-sent', addresses: 9 }));
        clock += 19 * 60e3;
        let live = await getJson(port, '/api/live');
        check('quiet for 19 minutes: still running', live.runs.map(r => r.submissionId).includes(q), true);
        clock += 2 * 60e3;
        live = await getJson(port, '/api/live');
        check('quiet for 21 minutes: no longer live', live.runs.map(r => r.submissionId).includes(q), false);
        run = (await store.getRun(q)).run;
        check('...and marked abandoned by the timeout', [run.status, run.abandonedBy, run.endStage], ['abandoned', 'timeout', 'maps-sent']);
        await post(port, ev(q, 2, 'finished', { outcome: 'ok', report: '' }));
        check('a late real ending still wins', (await store.getRun(q)).run.status, 'ok');

        console.log('\nthe portal is not public');
        check('/ingest needs no sign-in, everything else does: not signed in', (await req(port, 'GET', '/api/runs')).status, 403);
        check('signed in, but not an allowed user', (await req(port, 'GET', '/api/runs', undefined, { 'x-ms-client-principal-name': 'someone@else.com' })).status, 403);
        check('the portal page too', (await req(port, 'GET', '/')).status, 403);
        const page = await req(port, 'GET', '/', undefined, DUKE);
        check('an allowed user gets the portal', page.status, 200);
        check('...with a content security policy', /script-src 'self'/.test(page.headers['content-security-policy'] || ''), true);
        check('the theme script and the font behind sign-in too', [(await req(port, 'GET', '/theme.js')).status, (await req(port, 'GET', '/fonts/InterTight.woff2')).status], [403, 403]);
        const font = await req(port, 'GET', '/fonts/InterTight.woff2', undefined, DUKE);
        check('...and served to an allowed user as what they are', [(await req(port, 'GET', '/theme.js', undefined, DUKE)).headers['content-type'], font.status, font.headers['content-type']],
              ['application/javascript; charset=utf-8', 200, 'font/woff2']);
        check('nothing else under the portal is served', (await req(port, 'GET', '/fonts/OFL.txt', undefined, DUKE)).status, 404);
        check('health check open', (await req(port, 'GET', '/healthz')).status, 200);
        const one = await getJson(port, '/api/runs/' + id);
        check('a run\'s detail has its events in order', one.events.map(e => e.seq), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
        check('...and its archive folder', one.run.archiveFolder, 'Analytics/HF/Test Arts/2026.12.21 10.00');
        check('no such run is a 404', (await req(port, 'GET', '/api/runs/1234567890123-zz', undefined, DUKE)).status, 404);
        let threw = false;
        try { config({ AUTH_MODE: 'off', STORE: 'table', TABLE_ENDPOINT: 'https://x' }); } catch (e) { threw = true; }
        check('sign-in cannot be switched off against real storage', threw, true);

        console.log('\nthe dashboard');
        const d = await getJson(port, '/api/dashboard?days=7&tz=UTC');
        check('counts by outcome', [d.totals.runs, d.totals.ok, d.totals.okWithWarnings, d.totals.failed, d.totals.abandoned],
              [3, 1, 1, 1, 0]);
        check('success rate is runs that handed over files, of runs that ended', d.totals.successRate, 2 / 3);
        check('median of the successful durations', d.durations.medianMs, (7000 + 2000) / 2);
        check('failures by the stage they stopped at', d.failuresByStage, [{ stage: 'fallback', failed: 1, fallback: 0, abandoned: 0 }]);
        check('map time against the estimate', d.maps.map(m => [m.seconds, m.estimate]), [[61.2, 59.4]]);
        check('a column for every day in the range', d.perDay.length, 8);
        check('today has the three runs, by brand', d.perDay[d.perDay.length - 1].byBrand, { hf: 3 });

        // Duke, 24 Dec 2026: past the retention period a run loses whose it
        // was and keeps what the dashboard counts, so it can show all time.
        console.log('\nafter the retention period');
        const before = await getJson(port, '/api/dashboard?days=all&tz=UTC');
        clock += 91 * 864e5;
        const fresh = idAt(clock);
        await post(port, started(fresh));
        const after = await getJson(port, '/api/dashboard?days=all&tz=UTC');
        run = (await store.getRun(id)).run;
        check('a run 91 days old loses the client\'s name, email and archive folder',
            [run.clientName, run.clientEmail, run.archiveFolder, run.page, run.userAgent, typeof run.strippedAt], ['', '', '', '', '', 'number']);
        check('...and keeps how it went', [run.status, run.brand, run.durationMs, run.mapsSeconds], ['ok_with_warnings', 'hf', 7000, 61.2]);
        check('its events, and so its report, are deleted', [store._dump().events[id], (await getJson(port, '/api/runs/' + id)).events], [undefined, []]);
        check('nothing that names the client is left anywhere in the store',
            /Test Arts|mary@example\.org/.test(JSON.stringify(store._dump().runs.filter(r => r.submissionId !== fresh)) + JSON.stringify(store._dump().events[id] || '')), false);
        check('a run inside the period is untouched', (await store.getRun(fresh)).run.clientName, 'Test Arts');
        check('all-time counts are the same as before, plus the new run',
            [after.totals.runs, after.totals.ok, after.totals.okWithWarnings, after.totals.failed, after.totals.abandoned, after.durations.medianMs],
            [before.totals.runs + 1, before.totals.ok, before.totals.okWithWarnings, before.totals.failed, before.totals.abandoned, before.durations.medianMs]);
        check('the slowest list says the name was removed', after.durations.slowest.every(x => x.stripped && x.clientName === ''), true);
        check('all time starts at the first run', after.from, Math.min(...store._dump().runs.map(r => r.startedAt)));
    } finally { srv.close(); }

    {
        const { dashboard } = require(path.join(SRV, 'lib', 'dashboard.js'));
        const t = Date.UTC(2026, 11, 24);
        const d = dashboard([{ startedAt: t - 400 * 864e5, brand: 'hf', status: 'ok', durationMs: 1 },
                             { startedAt: t - 864e5, brand: 'alford', status: 'ok', durationMs: 1 }], { days: 'all', now: t, tz: 'UTC' });
        check('past four months the chart counts by month, every month present',
            [d.bucket, d.perDay.length, d.perDay[0], d.perDay[d.perDay.length - 1].day], ['month', 14, { day: '2025-11', byBrand: { hf: 1 } }, '2026-12']);
    }

    console.log('\nrate limits');
    ({ srv, store, port } = await start({}, { perIpPerMinute: 5, newRunsPerIpPerHour: 2, eventsPerRun: 3 }));
    try {
        const r1 = idAt(clock), r2 = idAt(clock), r3 = idAt(clock);
        check('a first run', (await post(port, started(r1))).status, 204);
        check('a second run', (await post(port, started(r2))).status, 204);
        check('a third new run from the same address in the hour is refused', (await post(port, started(r3))).status, 429);
        await post(port, ev(r1, 1, 'stage', { stage: 'numbers' }));
        await post(port, ev(r1, 2, 'stage', { stage: 'deck' }));
        check('more than five events a minute from one address is refused', (await post(port, ev(r1, 3, 'stage', { stage: 'modeling' }))).status, 429);
        clock += 61e3;
        check('the next minute it is taken again, but past the run\'s cap it is dropped',
            [(await post(port, ev(r1, 3, 'stage', { stage: 'modeling' }))).status, (await store.getRun(r1)).run.eventCount], [204, 3]);
    } finally { srv.close(); }

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
