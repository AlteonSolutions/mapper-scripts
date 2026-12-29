/*
 * benchmarks.js – the run monitor's benchmark records, alone.
 *
 *   node test/alford/benchmarks.js
 *
 * A benchmark record is kept for good and decides what a client is told
 * about itself, and anyone can post one. So this checks, against
 * monitor/server on the in-memory store:
 *
 *   - a record counts only for a run the receiver saw finish with files,
 *     minutes ago, from the same address, and only once; everything else,
 *     and anything outside the contract or past the last full fiscal year,
 *     is refused;
 *   - no client name, email or run id reaches any benchmark table or the
 *     published file;
 *   - test runs are dropped, flagged or not;
 *   - records wait 12 hours and move together; a rerun under a differently
 *     typed name replaces the organisation's rows;
 *   - percentiles are published only for groups of 10 or more, and only
 *     /benchmarks.json is open: the portal's view and export need sign-in;
 *   - every group is within one brand (decision 7): a brand under 10 shows
 *     nothing, and no group mixes brands or counts them together.
 */
'use strict';

const path = require('path');
const http = require('http');
const SRV = path.join(__dirname, '..', '..', 'monitor', 'server');
const { createApp, config } = require(path.join(SRV, 'server.js'));
const { memoryStore } = require(path.join(SRV, 'lib', 'store.js'));
const bench = require(path.join(SRV, 'lib', 'bench.js'));
const { stripRun } = require(path.join(SRV, 'lib', 'runs.js'));

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}
function throws(what, fn, re) {
    let msg = null;
    try { fn(); } catch (e) { msg = e.message; }
    check(what, msg !== null && re.test(msg), true);
    if (msg === null || !re.test(msg)) console.log('         message: ' + msg);
}

const ORIGIN = 'https://getdatabasey.com';
const KEY = 'test-bench-key';
// 15 Dec 2026: a June year end has its last full year in 2026, a December one in 2025.
let clock = Date.UTC(2026, 11, 15, 15, 0, 0);
const now = () => clock;

function start(env) {
    const cfg = config(Object.assign({ ALLOWED_ORIGINS: ORIGIN, ALLOWED_USERS: 'duke@example.com', TRUST_PROXY: '1' }, env));
    const store = memoryStore();
    const srv = createApp(cfg, store, { now, log: () => {}, limits: { benchPerIpPerHour: 1000, perIpPerMinute: 1e6, newRunsPerIpPerHour: 1e6 } });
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
const from = ip => ({ 'Content-Type': 'text/plain', Origin: ORIGIN, 'X-Forwarded-For': ip });
const post = (port, p, body, ip = '203.0.113.7') => req(port, 'POST', p, body, from(ip));
const DUKE = { 'x-ms-client-principal-name': 'duke@example.com' };

let n = 0;
// A whole run, as the browser sends it: started, then finished (or failed).
async function run(port, name, opts = {}) {
    const id = String(clock) + '-b' + (n++).toString(36), ip = opts.ip || '203.0.113.7';
    const ev = (seq, type, extra) => Object.assign({ v: 1, type, submissionId: id, brand: opts.brand || 'hf', serial: 'STANDALONE s520',
        source: 'cloud', ts: new Date(clock).toISOString(), at: seq * 1000, seq }, extra);
    await post(port, '/ingest', ev(0, 'started', { client: { name, email: 'ed@' + name.replace(/\W/g, '').toLowerCase() + '.org' },
        analysisType: 'Analytics', archiveFolder: 'Analytics/HF/' + name, page: 'getdatabasey.com/heyfundraiser', userAgent: 'test' }), ip);
    if (opts.end !== 'none') await post(port, '/ingest', opts.end === 'failed'
        ? ev(1, 'failed', { label: 'Deck template returned 503', stage: 'deck', report: '' })
        : ev(1, 'finished', { outcome: 'ok', files: [], report: '' }), ip);
    return id;
}
function record(id, over = {}) {
    return Object.assign({ v: 1, submissionId: id, brand: 'hf', sector: 'arts_culture', state: 'VT', fyEndMonth: 6,
        years: [
            { fy: 2025, revenue: 900000, donors: 1200, gifts: 2100, retentionRate: 0.52, newDonors: 300, retainedDonors: 800, recoveredDonors: 100, medianGift: 100 },
            { fy: 2026, revenue: 1000000, donors: 1300, gifts: 2300, retentionRate: 0.55, newDonors: 320, retainedDonors: 860, recoveredDonors: 90, medianGift: 110, fundraisingExpenses: 150000 },
        ] }, over);
}

(async () => {
    console.log('\nthe record, checked on its own');
    const good = bench.validateBenchmark(record('1765810800000-x'), clock);
    check('a good record passes, years in order, region from the state', [good.years.map(y => y.fy), good.region], [[2025, 2026], 'northeast']);
    check('fundraising expenses kept for the latest year only', good.years.map(y => y.fundraisingExpenses), [undefined, 150000]);
    throws('a year past the last full fiscal year (June year end, Dec 2026: 2026 is the last)',
        () => bench.validateBenchmark(record('1765810800000-x', { years: [{ fy: 2027, revenue: 1 }] }), clock), /past the last full/);
    throws('...and with a December year end, 2026 is not over yet',
        () => bench.validateBenchmark(record('1765810800000-x', { fyEndMonth: 12 }), clock), /fy 2026 is past/);
    throws('a sector not in the picker', () => bench.validateBenchmark(record('1765810800000-x', { sector: 'sports' }), clock), /sector/);
    throws('a state that is not a US state', () => bench.validateBenchmark(record('1765810800000-x', { state: 'ZZ' }), clock), /state/);
    throws('a rate over 1', () => bench.validateBenchmark(record('1765810800000-x', { years: [{ fy: 2026, retentionRate: 1.4 }] }), clock), /between 0 and 1/);
    throws('more donors than gifts', () => bench.validateBenchmark(record('1765810800000-x', { years: [{ fy: 2026, donors: 50, gifts: 10 }] }), clock), /more donors than gifts/);
    throws('new + retained + recovered over donors', () => bench.validateBenchmark(record('1765810800000-x', { years: [{ fy: 2026, donors: 10, newDonors: 8, retainedDonors: 8 }] }), clock), /exceed donors/);
    const k = (b, s) => bench.orgKey(KEY, b, s);
    check('names typed differently make the same key', k('hf', 'Riverside Arts Center, Inc.'), k('hf', 'the riverside  arts center'));
    check('...but the same name under another brand does not', k('hf', 'Riverside Arts Center') === k('alford', 'Riverside Arts Center'), false);
    check('the size bands', [0, 249999, 250000, 1e6, 4.9e6, 5e6, 3e7].map(bench.sizeBand),
        ['under_250k', 'under_250k', '250k_1m', '1m_5m', '1m_5m', '5m_25m', '25m_plus']);
    check('the ip tag goes when a run is stripped', stripRun({ clientName: 'x', ipTag: 'abc' }, 1).ipTag, '');

    let { srv, store, port } = await start({});
    try {
        console.log('\nwithout a key, nothing is collected');
        const id0 = await run(port, 'Riverside Arts Center');
        check('the endpoint says it is not collecting', (await post(port, '/ingest/benchmark', record(id0))).status, 503);
    } finally { srv.close(); }

    ({ srv, store, port } = await start({ BENCH_KEY: KEY, TEST_CLIENTS: 'Demo Harness Org' }));
    try {
        console.log('\nwhat it refuses');
        check('a page not on a brand site', (await req(port, 'POST', '/ingest/benchmark', record('1765810800000-zz'), { Origin: 'https://evil.example' })).status, 403);
        check('a run it never saw', (await post(port, '/ingest/benchmark', record('1765810800000-zz'))).status, 409);
        const running = await run(port, 'Hope Valley Food Bank', { end: 'none' });
        check('a run still going', (await post(port, '/ingest/benchmark', record(running))).status, 409);
        const failed = await run(port, 'Hope Valley Food Bank', { end: 'failed' });
        check('a run that failed', (await post(port, '/ingest/benchmark', record(failed))).status, 409);
        const fine = await run(port, 'Riverside Arts Center');
        check('another address than the run\'s', (await post(port, '/ingest/benchmark', record(fine), '198.51.100.9')).status, 409);
        check('another brand than the run\'s', (await post(port, '/ingest/benchmark', record(fine, { brand: 'alford' }))).status, 409);
        check('a year past the last full one', (await post(port, '/ingest/benchmark', record(fine, { years: [{ fy: 2027, revenue: 5 }] }))).status, 400);
        check('nothing staged by any of those', store._dump().staged.length, 0);

        console.log('\nwhat it takes');
        check('the run\'s own record, from its address, minutes after it finished', (await post(port, '/ingest/benchmark', record(fine))).status, 204);
        check('...once only', (await post(port, '/ingest/benchmark', record(fine))).status, 409);
        clock += 60e3;
        const late = await run(port, 'Cedar Ridge Academy');
        clock += 16 * 60e3;
        check('not a quarter of an hour after the run', (await post(port, '/ingest/benchmark', record(late))).status, 409);
        const t1 = await run(port, 'Synthetic Arts Center'), t2 = await run(port, 'Demo Harness Org'), t3 = await run(port, 'Greenway Land Trust');
        check('a test client by name is acknowledged...', (await post(port, '/ingest/benchmark', record(t1))).status, 204);
        check('...as is one named in TEST_CLIENTS', (await post(port, '/ingest/benchmark', record(t2))).status, 204);
        check('...and one the sender flags as a test', (await post(port, '/ingest/benchmark', record(t3, { test: true }))).status, 204);
        const d = store._dump();
        check('...but only the real record is staged', d.staged.length, 1);
        const kept = JSON.stringify({ staged: d.staged, orgs: d.orgs, years: d.years, published: d.published });
        check('no client name, email or run id in what is staged', [/Riverside/i.test(kept), /@/.test(kept), kept.includes(fine)], [false, false, false]);

        console.log('\nsettling: 12 hours, all together');
        check('the portal\'s view needs sign-in', (await req(port, 'GET', '/api/benchmarks')).status, 403);
        let sum = JSON.parse((await req(port, 'GET', '/api/benchmarks', undefined, DUKE)).body);
        check('straight away, still waiting', [sum.staged, sum.orgs.length], [1, 0]);
        clock += 12 * 3600e3;
        sum = JSON.parse((await req(port, 'GET', '/api/benchmarks', undefined, DUKE)).body);
        check('after 12 hours, moved: one organisation, two years', [sum.staged, sum.orgs.length, sum.yearRows], [0, 1, 2]);
        check('shown by key, sector, state and size, never a name', Object.keys(sum.orgs[0]).includes('name'), false);
        check('...its latest year and size band', [sum.orgs[0].latestFy, sum.orgs[0].size], [2026, '1m_5m']);

        // A rerun under a differently typed name, with one more year.
        const again = await run(port, 'riverside arts center, inc.');
        await post(port, '/ingest/benchmark', record(again, { years: [
            { fy: 2024, revenue: 800000, donors: 1100, gifts: 1900 },
            { fy: 2025, revenue: 900000, donors: 1200, gifts: 2100 },
            { fy: 2026, revenue: 1100000, donors: 1350, gifts: 2400, retentionRate: 0.55 }] }));
        clock += 13 * 3600e3;
        sum = JSON.parse((await req(port, 'GET', '/api/benchmarks', undefined, DUKE)).body);
        check('a rerun replaces the organisation rather than adding one', [sum.orgs.length, sum.yearRows, sum.orgs[0].revenue], [1, 3, 1100000]);

        console.log('\npublishing: groups of 10 or more only');
        let pub = JSON.parse((await req(port, 'GET', '/benchmarks.json')).body);
        check('/benchmarks.json is open, and empty with one organisation', [pub.groups.length, pub.minGroup], [0, 10]);
        // Eight more arts organisations: nine in all, one short.
        for (let i = 0; i < 8; i++) {
            const id = await run(port, 'Arts Org ' + i);
            await post(port, '/ingest/benchmark', record(id, { years: [{ fy: 2026, revenue: 1e6 + i * 1e5, donors: 1000 + i * 10, gifts: 2000, retentionRate: 0.4 + i * 0.02 }] }));
        }
        clock += 13 * 3600e3;
        await req(port, 'GET', '/api/benchmarks', undefined, DUKE);
        pub = JSON.parse((await req(port, 'GET', '/benchmarks.json')).body);
        check('nine organisations: still nothing published', pub.groups.length, 0);
        const tenth = await run(port, 'Arts Org 9');
        await post(port, '/ingest/benchmark', record(tenth, { state: 'CA', years: [{ fy: 2026, revenue: 2e6, donors: 1500, gifts: 2600, retentionRate: 0.6 }] }));
        clock += 13 * 3600e3;
        await req(port, 'GET', '/api/benchmarks', undefined, DUKE);
        clock += 11 * 60e3;   // past the published file's 10-minute cache
        const res = await req(port, 'GET', '/benchmarks.json');
        pub = JSON.parse(res.body);
        const g = pub.groups.map(x => [x.brand, x.fy, x.level, x.sector, x.size, x.region, x.orgs]);
        check('the tenth makes FY2026 all of HF\'s clients, HF arts, and HF arts $1-5M', g, [['hf', 2026, 'brand', '', '', '', 10], ['hf', 2026, 'sector', 'arts_culture', '', '', 10], ['hf', 2026, 'sector_size', 'arts_culture', '1m_5m', '', 10]]);
        check('...not arts $1-5M in the northeast: nine there', g.some(x => x[5] === 'northeast'), false);
        const r = pub.groups[0].figures.retentionRate;
        check('the median retention, worked out a second way', r.p50, [0.4, 0.42, 0.44, 0.46, 0.48, 0.5, 0.52, 0.54, 0.55, 0.6].sort((a, b) => a - b).slice(4, 6).reduce((a, b) => a + b) / 2);
        check('a figure only ten have is given; one only one has is not', [!!pub.groups[0].figures.donors, !!pub.groups[0].figures.medianGift], [true, false]);
        check('readable from a deck on any page', res.headers['access-control-allow-origin'], '*');
        check('no organisation key or name in the published file', /[0-9a-f]{32}|Riverside|Arts Org/.test(res.body), false);
        const csv = await req(port, 'GET', '/api/benchmarks.csv', undefined, DUKE);
        check('the export needs sign-in', (await req(port, 'GET', '/api/benchmarks.csv')).status, 403);
        check('the export: a row per organisation-year, no names or emails', [csv.body.trim().split('\r\n').length - 1, /Riverside|Arts Org|@/.test(csv.body)], [12, false]);
    } finally { srv.close(); }

    // Decision 7 (29 Dec 2026): each brand is compared only with its own
    // clients. No group mixes brands, and there is no group across brands.
    console.log('\nper brand: no group mixes brands');
    const mixed = bench.aggregate(
        Array.from({ length: 12 }, (_, i) => ({ orgKey: 'k' + i, brand: i < 6 ? 'alford' : 'hf', sector: 'arts_culture', region: 'northeast' })),
        Array.from({ length: 12 }, (_, i) => ({ orgKey: 'k' + i, fy: 2026, revenue: 2e6, donors: 1000 })));
    check('6 Alford and 6 HF organisations in one sector publish nothing: no group of 12', mixed.groups.length, 0);
    check('...and an organisation with no brand is in no group',
        bench.aggregate(Array.from({ length: 10 }, (_, i) => ({ orgKey: 'k' + i, brand: '', sector: 'arts_culture' })),
            Array.from({ length: 10 }, (_, i) => ({ orgKey: 'k' + i, fy: 2026, revenue: 2e6 }))).groups.length, 0);

    ({ srv, store, port } = await start({ BENCH_KEY: KEY }));
    try {
        const send = async (name, brand, sector, i) => {
            const id = await run(port, name, { brand });
            return (await post(port, '/ingest/benchmark', record(id, { brand, sector, state: 'CA',
                years: [{ fy: 2026, revenue: 1.5e6 + i * 1e5, donors: 900 + i * 20, gifts: 1800, retentionRate: 0.4 + i * 0.01, newDonors: 100 + i * 10 }] }))).status;
        };
        const sent = [];
        for (let i = 0; i < 10; i++) sent.push(await send('Alford Arts ' + i, 'alford', 'arts_culture', i));
        for (let i = 0; i < 5; i++) sent.push(await send('HF Arts ' + i, 'hf', 'arts_culture', i));
        check('15 records taken, 10 Alford and 5 HF, all arts', sent.every(x => x === 204), true);
        clock += 13 * 3600e3;
        await req(port, 'GET', '/api/benchmarks', undefined, DUKE);
        clock += 11 * 60e3;
        let pub = JSON.parse((await req(port, 'GET', '/benchmarks.json')).body);
        check('every published group names one brand', pub.groups.every(x => typeof x.brand === 'string' && ['alford', 'hf'].includes(x.brand)), true);
        check('10 Alford arts organisations publish Alford groups', pub.groups.filter(x => x.brand === 'alford').map(x => [x.level, x.sector, x.size, x.orgs]),
            [['brand', '', '', 10], ['sector', 'arts_culture', '', 10], ['sector_size', 'arts_culture', '1m_5m', 10], ['sector_size_region', 'arts_culture', '1m_5m', 10]]);
        check('...5 HF ones publish no HF group', pub.groups.some(x => x.brand === 'hf'), false);
        check('...and no group counts all 15', pub.groups.some(x => x.orgs >= 15), false);
        check('the Alford groups\' figures come from Alford alone: median retention of 0.40-0.49', pub.groups[0].figures.retentionRate.p50, 0.445);
        const shares = Array.from({ length: 10 }, (_, i) => (100 + i * 10) / (900 + i * 20)).sort((x, y) => x - y);
        check('new donors as a share of donors, worked out here: the median, a second way',
            pub.groups[0].figures.newDonorShare.p50, Math.round((shares[4] + shares[5]) / 2 * 10000) / 10000);
        check('...and an organisation with no donors gives no share', bench.aggregate(
            Array.from({ length: 10 }, (_, i) => ({ orgKey: 'k' + i, brand: 'hf', sector: 'arts_culture' })),
            Array.from({ length: 10 }, (_, i) => ({ orgKey: 'k' + i, fy: 2026, revenue: 2e6, newDonors: 5, donors: i ? 50 : 0 }))).groups[0].figures.newDonorShare, undefined);

        let sum = JSON.parse((await req(port, 'GET', '/api/benchmarks', undefined, DUKE)).body);
        check('the portal lists both brands, and progress per brand and sector', [sum.brands, sum.sectors.map(x => [x.brand, x.sector, x.orgs])],
            [['alford', 'hf'], [['alford', 'arts_culture', 10], ['hf', 'arts_culture', 5]]]);
        check('...and the latest published groups, each with its brand', sum.published.latest.map(x => x.brand), ['alford', 'alford', 'alford', 'alford']);
        const hf = JSON.parse((await req(port, 'GET', '/api/benchmarks?brand=hf', undefined, DUKE)).body);
        check('filtered to HF: 5 organisations, nothing published', [hf.orgs.length, hf.published.groups, hf.orgs.every(o => o.brand === 'hf')], [5, 0, true]);
        const csv = await req(port, 'GET', '/api/benchmarks.csv?brand=alford', undefined, DUKE);
        check('the Alford export holds Alford rows only', csv.body.trim().split('\r\n').slice(1).map(r => r.split(',')[1]).filter(b => b !== 'alford').length, 0);

        // A brand still under 10 overall publishes nothing; at 10 its
        // all-clients group appears, still with no sector group under 10.
        for (let i = 0; i < 4; i++) await send('HF School ' + i, 'hf', 'education', i);
        clock += 13 * 3600e3;
        await req(port, 'GET', '/api/benchmarks', undefined, DUKE);
        clock += 11 * 60e3;
        pub = JSON.parse((await req(port, 'GET', '/benchmarks.json')).body);
        check('HF at 9 organisations across two sectors: still nothing', pub.groups.some(x => x.brand === 'hf'), false);
        await send('HF School 4', 'hf', 'education', 4);
        clock += 13 * 3600e3;
        await req(port, 'GET', '/api/benchmarks', undefined, DUKE);
        clock += 11 * 60e3;
        pub = JSON.parse((await req(port, 'GET', '/benchmarks.json')).body);
        check('HF at 10: its all-clients group of 10, and no HF sector group', pub.groups.filter(x => x.brand === 'hf').map(x => [x.level, x.orgs]), [['brand', 10]]);
    } finally { srv.close(); }

    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
