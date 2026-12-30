/*
 * benchmarkrecord.js – the benchmark record a cloud run sends.
 *
 *   node test/alford/benchmarkrecord.js
 *
 * When a cloud run has handed its files over, mapper.js and run_monitor.js
 * send the run monitor one record of the client's figures by fiscal year, for
 * benchmarking (BENCHMARKING.md; the contract is monitor/EVENTS.md,
 * "Benchmark records"). It is kept for good and decides what other clients
 * are told about themselves, so this checks:
 *
 *   - the figures (benchmarkYears in alford_ppt_compute.js), on the synthetic
 *     client: the last year's are the deck's own numbers, and every year's
 *     revenue, donors and gifts are worked out again from the gift rows;
 *   - no year past the last full fiscal year;
 *   - a real pilot run in a browser sends exactly one record, after its
 *     finished event, that the receiver's own validateBenchmark accepts, with
 *     the state most donors live in (codes and full names both counted), the
 *     sector chosen, and the fiscal year's end month, flagged a test, and
 *     with nothing from the client's file, the client's name, email or the
 *     file's name anywhere in it;
 *   - replayed to the real receiver as a client's run (test flag off), it is
 *     taken (204) and staged, with no name in what is staged.
 *
 * pilotgating.js holds a production run to sending no record.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute, benchmarkYears } = require(path.join(ROOT, 'alford_ppt_compute'));
const SRV = path.join(ROOT, 'monitor', 'server');
const { createApp, config } = require(path.join(SRV, 'server.js'));
const { memoryStore } = require(path.join(SRV, 'lib', 'store.js'));
const bench = require(path.join(SRV, 'lib', 'bench.js'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'benchmarkrecord-'));
let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}
const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.0051;
// July fiscal years: a gift dated July 2021 or later is FY22 on.
const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);

// ---- the figures, on the synthetic client ---------------------------------
function figures() {
    console.log('\nthe figures, on the synthetic client');
    const wb = XLSX.readFile(path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx'), { cellDates: true });
    const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1).filter(r => r.some(c => c !== ''));
    const gifts = sheet('Gift Data'), cons = sheet('Constituent Data');
    const TODAY = new Date(Date.UTC(2026, 11, 19));
    const res = computeAnalytics(gifts.map(r => [r[0], r[1], r[2], r[4], '', '', '']),
        cons.map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]),
        { fyStartMonth: 'July', threshold: 10000, today: TODAY, includeLifetimeAndManager: true, lastFullYearOnly: true });
    const params = { fyStartMonth: 'July', threshold: 10000, boardMemberNumber: 15, fundraisingExpenses: 250000 };
    const v = compute(res.gift, res.constituent, params);
    const years = benchmarkYears(res.gift, res.constituent, params);
    const last = years[years.length - 1];

    check('one row a fiscal year, FY17 to the last full one, FY25', [years[0].fy, last.fy, years.length], [2017, 2025, 9]);
    check('none past the last full fiscal year', years.every(y => y.fy <= v.EndYear && y.fy < fyOf(TODAY)), true);

    // The last year, against the deck's own figures.
    const deck = {
        revenue: [last.revenue, v.LYTotalRaised], donors: [last.donors, v.LYUniqueDonors],
        medianGift: [last.medianGift, v.TotalMedianGift],
        avgGiftNew: [last.avgGiftNew, v.LYAverageGiftNew], avgGiftRetained: [last.avgGiftRetained, v.LYAverageGiftRetained],
        avgGiftRecovered: [last.avgGiftRecovered, v.LYAverageGiftRecovered],
        upgradedDonors: [last.upgradedDonors, v.DonorsIncreased], downgradedDonors: [last.downgradedDonors, v.DonorsDecreased],
        consecutive5Donors: [last.consecutive5Donors, v.Donors5Years], boardRevenue: [last.boardRevenue, v.ThisFYBoardGiving],
        majorThreshold: [last.majorThreshold, v.MajorContributionThreshold],
    };
    for (const k of Object.keys(deck)) {
        const [mine, theirs] = deck[k];
        check(k + ' is the deck\'s ' + JSON.stringify(theirs), near(mine, Number(theirs)), true);
    }
    check('retentionRate is the deck\'s', near(last.retentionRate, v.LYRetentionRate), true);
    check('giftsUnder250Share is the deck\'s small-gift share', near(last.giftsUnder250Share, v.LYSmallGiftPercentage), true);
    check('top1PctShare is the deck\'s top 1% revenue over its total', near(last.top1PctShare, v.LYTop1PercentDonorRevenue / v.LYTotalRaised), true);
    check('fundraising expenses on the last year only', years.map(y => y.fundraisingExpenses !== undefined), years.map(y => y === last));
    check('no retention figures for the first year, which has no year before it',
        ['retentionRate', 'newDonors', 'retainedDonors'].map(k => k in years[0]), [false, false, false]);

    // Every year's revenue, donors and gifts again, from the gift rows alone.
    const again = {};
    gifts.forEach(r => {
        if (!(r[1] instanceof Date) || !(Number(r[2]) > 0)) return;
        const y = fyOf(r[1]); if (y > last.fy) return;
        const a = again[y] = again[y] || { revenue: 0, donors: new Set(), gifts: 0 };
        a.revenue += Number(r[2]); a.donors.add(String(r[0]).trim().toLowerCase()); a.gifts++;
    });
    check('every year\'s revenue, donors and gifts, again from the gift rows',
        years.map(y => [y.fy, Math.round(y.revenue), y.donors, y.gifts]),
        years.map(y => [y.fy, Math.round(again[y.fy].revenue), again[y.fy].donors.size, again[y.fy].gifts]));
    check('revenue by constituent type adds up to revenue', years.every(y => Math.abs(
        ['revenueIndividuals', 'revenueFoundations', 'revenueCorporations', 'revenueOrganizations', 'revenueOther']
            .reduce((s, k) => s + (y[k] || 0), 0) - y.revenue) < 0.05), true);
    check('the receiver accepts the rows', bench.validateBenchmark({ v: 1, submissionId: '1765810800000-abc', brand: 'hf',
        sector: 'arts_culture', state: '', fyEndMonth: 6, years }, Date.UTC(2026, 11, 19)).years.length, 9);
}

// ---- a real pilot run -----------------------------------------------------
// Donors in Illinois (25) and Wisconsin (18 written out, 12 as WI): Wisconsin
// is the state most live in only if the full names are counted.
function upload() {
    const now = new Date(), currentFY = now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Lifetime Giving',
                   'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 55; i++) {
        for (let y = currentFY - 5; y < currentFY; y++) {
            if (i % 6 === 0 && y === currentFY - 3) continue;           // a lapse, so some come back
            gift.push(['C' + i, new Date(Date.UTC(y - 1, 10, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        gift.push(['C' + i, new Date(Date.UTC(currentFY - 1, 7, 2)), 25, '', 'Cash']);   // the year still running
        const state = i <= 25 ? 'IL' : i <= 43 ? 'Wisconsin' : 'WI';
        cons.push(['C' + i, 'Qorvandel ' + i, i % 9 === 0 ? 'Foundation' : 'Individual', '', 1000 * i, i <= 3 ? 'Yes' : '',
                   (100 + i) + ' Brindlemoor Lane', 'Madison', state, '53703', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    const file = path.join(TMP, 'Zephyrine Upload.xlsx');
    XLSX.writeFile(wb, file);
    return { file, lastFull: currentFY - 1 };
}
const FROM_THE_FILE = /Qorvandel|Brindlemoor|Madison|53703|Zephyrine/;

const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css' };
const seen = { events: [], bench: [], published: 0 };
// The percentiles the run fetches for its comparison slide: a group of Hey
// Fundraiser!'s arts and culture clients for every year, and Alford's at
// every level, size and region, which fit the client better and must never be
// chosen for an HF run (BENCHMARKING.md, decision 7).
const PUBLISHED = (() => {
    const groups = [], fig = { retentionRate: { n: 12, p10: 0.3, p25: 0.4, p50: 0.5, p75: 0.6, p90: 0.7 } };
    for (let fy = 2010; fy <= 2030; fy++) {
        groups.push({ brand: 'hf', fy, level: 'sector', sector: 'arts_culture', size: '', region: '', orgs: 12, figures: fig });
        groups.push({ brand: 'alford', fy, level: 'brand', sector: '', size: '', region: '', orgs: 50, figures: fig });
        groups.push({ brand: 'alford', fy, level: 'sector', sector: 'arts_culture', size: '', region: '', orgs: 30, figures: fig });
        for (const size of ['under_250k', '250k_1m', '1m_5m', '5m_25m', '25m_plus']) {
            groups.push({ brand: 'alford', fy, level: 'sector_size', sector: 'arts_culture', size, region: '', orgs: 20, figures: fig });
            for (const region of ['northeast', 'midwest', 'south', 'west'])
                groups.push({ brand: 'alford', fy, level: 'sector_size_region', sector: 'arts_culture', size, region, orgs: 11, figures: fig });
        }
    }
    return JSON.stringify({ v: 1, minGroup: 10, groups });
})();
const pages = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/__monitor/benchmarks.json') {
        seen.published++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(PUBLISHED);
    }
    if (url === '/__monitor/ingest' || url === '/__monitor/ingest/benchmark') {
        let b = ''; req.on('data', c => b += c);
        req.on('end', () => {
            if (url.endsWith('/benchmark')) seen.bench.push({ body: b, after: seen.events.map(e => e.type) });
            else try { seen.events.push(JSON.parse(b)); } catch (e) {}
            res.writeHead(204); res.end();
        });
        return;
    }
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not here'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
});
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));

async function pilotRun() {
    console.log('\na real pilot run, Hey Fundraiser!, Arts & Culture');
    const up = upload();
    const port = await listen(pages);
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        // The order the page sends them in. The finished event and the record
        // go back to back as two beacons, which can reach the stub in either
        // order, so their order is taken where they leave the page.
        await page.addInitScript(() => {
            window.__sent = [];
            const note = (url, body) => {
                if (!/\/__monitor\/ingest/.test(String(url))) return;
                if (/\/benchmark$/.test(String(url))) return window.__sent.push('benchmark');
                // A beacon's body is read later, so its place is kept now.
                const at = window.__sent.push('?') - 1;
                Promise.resolve(typeof body === 'string' ? body : body && body.text ? body.text() : '')
                    .then(t => { try { window.__sent[at] = JSON.parse(t).type; } catch (e) {} });
            };
            if (navigator.sendBeacon) {
                const beacon = navigator.sendBeacon.bind(navigator);
                navigator.sendBeacon = (url, body) => { note(url, body); return beacon(url, body); };
            }
            const real = window.fetch.bind(window);
            window.fetch = (url, opts) => { note(url && url.url ? url.url : url, opts && opts.body); return real(url, opts); };
        });
        await page.route(u => u.hostname.endsWith('powerplatform.com'), route => route.fulfill({ status: 202, body: '{}' }));
        await page.route('**/api/generate', route => route.fulfill({ status: 503, body: 'no maps here' }));
        await page.route('https://getdatabasey.com/**', route => route.abort());
        await page.goto('http://localhost:' + port + '/test-upload-local.html?brand=hf&clouddeck=1&runmonitor='
            + encodeURIComponent('http://localhost:' + port + '/__monitor'), { waitUntil: 'load' });
        await page.evaluate(() => { window.alert = () => {}; });
        await page.click('.category-btn-icon >> text=Arts & Culture');
        await page.waitForTimeout(1500);
        await page.setInputFiles('#fileInput', up.file);
        await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 60000 });
        await page.fill('#demo-client-name', 'Larkspur Benchmark Trust');
        await page.fill('#demo-email', 'ed@larkspurtrust.org');
        await page.selectOption('#demo-fy-month', 'July');
        await page.fill('#demo-threshold', '5000');
        await page.fill('#mapper-first-name', 'Mary');
        await page.fill('#mapper-last-name', 'Petersen');
        await page.click('#customSubmitBtn');
        await page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 300000 });
        await page.waitForTimeout(1500);
        check('no page errors', errors, []);
        seen.sent = await page.evaluate(() => window.__sent);
        // A cloud run keeps its diagnostics panel shut; the report it keeps
        // once the files are handed over has every step.
        seen.diag = await page.evaluate(() => sessionStorage.getItem('mapperDiagReport') || '');
    } finally { await browser.close(); }

    check('one record, sent after the run\'s finished event',
        [seen.bench.length, seen.sent.filter(t => t === 'benchmark').length, seen.sent.indexOf('finished') >= 0 && seen.sent.indexOf('finished') < seen.sent.indexOf('benchmark')],
        [1, 1, true]);
    if (!seen.bench.length) return null;
    const body = seen.bench[0].body, rec = JSON.parse(body);
    // The peer group for the comparison slide: fetched once, and the client's
    // own brand's group for its last full year, though Alford's fit it better.
    const lastFy = rec.years[rec.years.length - 1].fy;
    check('the published percentiles fetched once', seen.published, 1);
    check('the deck is handed Hey Fundraiser!\'s group for FY' + lastFy + ', not Alford\'s',
        (/Benchmark: [^\n]*/.exec(seen.diag || '') || [''])[0].replace(/\s+-?\s*$/, '').slice(0, 80),
        'Benchmark: FY' + lastFy + ', sector group of 12, arts_culture');
    check('nothing from the file, and not the client\'s name, email or file name',
        [FROM_THE_FILE.test(body), /larkspur/i.test(body), /@/.test(body)], [false, false, false]);
    check('its run\'s id and brand, and flagged a test (a driven browser)',
        [rec.submissionId === seen.events[0].submissionId, rec.brand, rec.test], [true, 'hf', true]);
    check('the sector chosen, the state most donors live in, a June year end',
        [rec.sector, rec.state, rec.fyEndMonth], ['arts_culture', 'WI', 6]);
    check('every full fiscal year in the file, to the last full one, and none after',
        rec.years.map(y => y.fy), [up.lastFull - 4, up.lastFull - 3, up.lastFull - 2, up.lastFull - 1, up.lastFull]);
    check('the threshold typed in, the board list, and recovered donors after the lapse',
        [rec.years[4].majorThreshold, rec.years[4].boardDonors, rec.years[3].recoveredDonors], [5000, 3, 9]);
    let valid = null;
    try { valid = bench.validateBenchmark(rec, Date.now()); } catch (e) { valid = e.message; }
    check('the receiver\'s own check accepts it', valid && valid.years ? valid.years.length : valid, 5);
    return rec;
}

// ---- replayed to the real receiver, as a client's run --------------------
async function replay(rec) {
    console.log('\nreplayed to the real receiver as a client\'s run');
    const cfg = config({ ALLOWED_ORIGINS: 'https://getdatabasey.com', ALLOWED_USERS: 'duke@example.com',
                         TRUST_PROXY: '1', BENCH_KEY: 'test-key' });
    const store = memoryStore();
    const srv = createApp(cfg, store, { log: () => {} });
    const port = await listen(srv);
    const post = (p, body) => new Promise((resolve, reject) => {
        const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: p, headers: {
            'Content-Type': 'text/plain', Origin: 'https://getdatabasey.com', 'X-Forwarded-For': '203.0.113.7' } },
            res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
        r.on('error', reject); r.end(JSON.stringify(body));
    });
    try {
        for (const ev of seen.events.filter(e => e.type === 'started' || e.type === 'finished')) await post('/ingest', ev);
        check('taken', await post('/ingest/benchmark', Object.assign({}, rec, { test: false })), 204);
        const d = store._dump(), kept = JSON.stringify(d.staged);
        check('staged once, with no name, email or run id in it',
            [d.staged.length, /larkspur/i.test(kept), /@/.test(kept), kept.includes(rec.submissionId)], [1, false, false, false]);
    } finally { srv.close(); }
}

(async () => {
    try {
        figures();
        const rec = await pilotRun();
        if (rec) await replay(rec);
    } finally { pages.close(); }
    console.log('\n' + pass + ' checked, ' + fail + ' failing');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
