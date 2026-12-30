/*
 * benchmarkchoice.js – which peer group a cloud run's deck compares its client
 * with, and what happens when the published percentiles cannot be had.
 *
 *   node test/alford/benchmarkchoice.js
 *
 * The run monitor publishes percentiles per peer group at /benchmarks.json
 * (monitor/EVENTS.md, "Published"), every group within one brand
 * (BENCHMARKING.md, decision 7). alford_pipeline.js fetches the file once per
 * cloud run and hands the fill the group for its client as values.benchmark
 * (the comparison slide in OPEN_ITEMS.md). This checks, against a made-up file
 * with groups for two brands:
 *
 *   - the narrowest group that exists is chosen: sector, size and region;
 *     then sector and size; then sector; then all the brand's clients;
 *   - a level whose key is unknown (no state, no sector) is skipped;
 *   - another brand's group is never chosen, even as the only one in the
 *     client's sector;
 *   - the client's last full fiscal year first, the year before once, and no
 *     further;
 *   - the client's own figures come with it, with the two the monitor works
 *     out (new donors as a share, cost to raise a dollar) worked out its way;
 *   - the size bands and regions are the monitor's own, copied (bench.js runs
 *     on the server, the pipeline in the browser);
 *   - a fetch that fails, is slow, or returns something that is not the file
 *     gives null, and never throws.
 *
 * That a production run never fetches the file is pilotgating.js's; that a
 * real pilot run chooses a group and says so is benchmarkrecord.js's.
 */
'use strict';

const http = require('http');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const B = require(path.join(ROOT, 'alford_pipeline.js')).benchmark;
const bench = require(path.join(ROOT, 'monitor/server/lib/bench.js'));

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

console.log('\nthe monitor\'s size bands and regions, copied');
check('every state in the same region', B.region, bench.REGION);
const edges = [undefined, -1, 0, 1, 249999.99, 250000, 999999, 1e6, 4999999, 5e6, 24999999, 25e6, 1e9];
check('every revenue in the same size band', edges.map(B.sizeBand), edges.map(bench.sizeBand));
check('the same four levels, narrowest first', B.levels, bench.LEVELS.slice().reverse());
check('a five-second wait at most', B.timeout, 5000);

// A client of $2.4M in its last full year (2026), $900K the year before.
const years = [
    { fy: 2024, revenue: 800000, donors: 500, newDonors: 100 },
    { fy: 2025, revenue: 900000, donors: 520, newDonors: 130, retentionRate: 0.55, medianGift: 100 },
    { fy: 2026, revenue: 2400000, donors: 600, newDonors: 150, retentionRate: 0.6, medianGift: 120, fundraisingExpenses: 360000 },
];
const ctx = { brand: 'alford', sector: 'arts_culture', state: 'CA', years };
const fig = { retentionRate: { n: 12, p10: 0.3, p25: 0.4, p50: 0.5, p75: 0.6, p90: 0.7 } };
const G = (brand, fy, level, sector, size, region, orgs) => ({ brand, fy, level, sector, size, region, orgs, figures: fig });
const all = [
    G('alford', 2026, 'sector_size_region', 'arts_culture', '1m_5m', 'west', 11),
    G('alford', 2026, 'sector_size', 'arts_culture', '1m_5m', '', 14),
    G('alford', 2026, 'sector', 'arts_culture', '', '', 20),
    G('alford', 2026, 'brand', '', '', '', 40),
    // Another brand's, at every level and size, all of which would fit.
    G('hf', 2026, 'sector_size_region', 'arts_culture', '1m_5m', 'west', 30),
    G('hf', 2026, 'sector_size', 'arts_culture', '1m_5m', '', 30),
    G('hf', 2026, 'sector', 'arts_culture', '', '', 30),
    G('hf', 2026, 'brand', '', '', '', 60),
    // Alford's, but for groups the client is not in.
    G('alford', 2026, 'sector_size_region', 'arts_culture', '1m_5m', 'south', 12),
    G('alford', 2026, 'sector_size', 'arts_culture', '250k_1m', '', 12),
    G('alford', 2026, 'sector', 'education', '', '', 12),
];
const file = groups => ({ v: 1, minGroup: 10, groups });
const pick = (groups, c) => { const b = B.choose(file(groups), c || ctx); return b && [b.fy, b.level, b.orgs]; };
const without = (...levels) => all.filter(g => !(g.brand === 'alford' && g.fy === 2026 && levels.includes(g.level) && (g.region === 'west' || g.size === '1m_5m' || g.sector === 'arts_culture' || g.level === 'brand')));

console.log('\nthe narrowest of the brand\'s groups that exists');
check('sector, size and region first', pick(all), [2026, 'sector_size_region', 11]);
check('then sector and size', pick(without('sector_size_region')), [2026, 'sector_size', 14]);
check('then sector', pick(without('sector_size_region', 'sector_size')), [2026, 'sector', 20]);
check('then all the brand\'s clients', pick(without('sector_size_region', 'sector_size', 'sector')), [2026, 'brand', 40]);
check('a state with no region skips the region level', pick(all, Object.assign({}, ctx, { state: '' })), [2026, 'sector_size', 14]);
check('...as does one that is not a US state', pick(all, Object.assign({}, ctx, { state: 'ON' })), [2026, 'sector_size', 14]);
check('a sector not known goes to all the brand\'s clients', pick(all, Object.assign({}, ctx, { sector: '' })), [2026, 'brand', 40]);
check('the size is the last full year\'s revenue ($2.4M), not an earlier year\'s',
    B.choose(file(all), ctx).size, '1m_5m');

console.log('\nnever another brand\'s');
const hfOnly = all.filter(g => g.brand === 'hf');
check('with only another brand\'s groups, none', pick(hfOnly), null);
check('another brand\'s, the only one in the sector, is not taken over the brand\'s own clients',
    pick(hfOnly.concat([G('alford', 2026, 'brand', '', '', '', 40)])), [2026, 'brand', 40]);
check('and Hey Fundraiser! gets its own', pick(all, Object.assign({}, ctx, { brand: 'hf' })), [2026, 'sector_size_region', 30]);
check('every group chosen across these is the client\'s brand',
    [ctx, Object.assign({}, ctx, { brand: 'hf' }), Object.assign({}, ctx, { sector: 'education' })]
        .map(c => (B.choose(file(all), c) || {}).brand), ['alford', 'hf', 'alford']);

console.log('\nthe last full fiscal year, then the year before, once');
const back1 = all.filter(g => g.brand !== 'alford').concat([G('alford', 2025, 'sector_size', 'arts_culture', '250k_1m', '', 13)]);
const b1 = B.choose(file(back1), ctx);
check('the year before when the last has none, sized by that year\'s revenue ($900K)', b1 && [b1.fy, b1.level, b1.size, b1.orgs], [2025, 'sector_size', '250k_1m', 13]);
check('...with the client\'s figures for that year', b1 && [b1.client.revenue, b1.client.medianGift], [900000, 100]);
check('two years back is too far', pick(all.filter(g => g.brand !== 'alford').concat([G('alford', 2024, 'brand', '', '', '', 40)])), null);
check('the last year is preferred to the year before, even at a wider level',
    pick([G('alford', 2026, 'brand', '', '', '', 40), G('alford', 2025, 'sector_size_region', 'arts_culture', '250k_1m', 'west', 15)]), [2026, 'brand', 40]);
check('a client with one year has no year before to fall back to', pick([G('alford', 2025, 'brand', '', '', '', 40)], Object.assign({}, ctx, { years: years.slice(2) })), null);

console.log('\nwhat the fill is handed');
const got = B.choose(file(all), ctx);
check('the group as published', [got.brand, got.fy, got.level, got.sector, got.size, got.region, got.orgs, got.figures], ['alford', 2026, 'sector_size_region', 'arts_culture', '1m_5m', 'west', 11, fig]);
check('the client\'s figures for that year, without the year', [got.client.fy, got.client.revenue, got.client.retentionRate, got.client.medianGift], [undefined, 2400000, 0.6, 120]);
check('new donors as a share of donors: 150 of 600', got.client.newDonorShare, 0.25);
check('cost to raise a dollar: $360K over $2.4M', got.client.costToRaiseDollar, 0.15);
check('no cost to raise a dollar where no expenses were entered', 'costToRaiseDollar' in b1.client, false);
check('capped at 1, as the monitor caps it',
    B.choose(file(all), Object.assign({}, ctx, { years: [{ fy: 2026, revenue: 2e6, donors: 10, newDonors: 10, fundraisingExpenses: 5e6 }] })).client.costToRaiseDollar, 1);

console.log('\nnothing to choose from');
check('no file', B.choose(null, ctx), null);
check('a file with no groups list', B.choose({ v: 1 }, ctx), null);
check('no years for the client', B.choose(file(all), Object.assign({}, ctx, { years: [] })), null);
check('no brand', B.choose(file(all), Object.assign({}, ctx, { brand: '' })), null);
check('a group that is not an object is passed over', pick([null, 7].concat(all)), [2026, 'sector_size_region', 11]);

// ---- the fetch --------------------------------------------------------------
const server = http.createServer((req, res) => {
    if (req.url === '/good') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(file(all))); }
    if (req.url === '/broken') { res.writeHead(200); return res.end('{ not json'); }
    if (req.url === '/other') { res.writeHead(200); return res.end('{"hello":1}'); }
    if (req.url === '/down') { res.writeHead(503); return res.end('down'); }
    if (req.url === '/slow') return setTimeout(() => { res.writeHead(200); res.end(JSON.stringify(file(all))); }, 3000);
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const at = p => 'http://127.0.0.1:' + server.address().port + p;
    console.log('\nfetching the published file');
    const good = await B.fetch(at('/good'), 2000);
    check('the file, when it is there', good && good.groups.length, all.length);
    check('not valid JSON: null', await B.fetch(at('/broken'), 2000), null);
    check('JSON that is not the file: null', await B.fetch(at('/other'), 2000), null);
    check('the monitor down (503): null', await B.fetch(at('/down'), 2000), null);
    check('not there (404): null', await B.fetch(at('/nothing'), 2000), null);
    check('nothing listening: null', await B.fetch('http://127.0.0.1:9/benchmarks.json', 2000), null);
    check('no address: null, and nothing fetched', await B.fetch('', 2000), null);
    const t0 = Date.now(), slow = await B.fetch(at('/slow'), 400), took = Date.now() - t0;
    check('slower than the wait: null, at the wait and not after the answer', [slow, took >= 380 && took < 2000], [null, true]);
    server.close();
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
