/*
 * cloudprogress.js — what a cloud run shows while it works.
 *
 *   node test/alford/cloudprogress.js
 *
 * A cloud run shows a reel of steps and a progress bar with an estimate of the
 * time left (CloudProgress in mapper.js). This drives a Hey Fundraiser! pilot
 * run in a browser and watches it, four ways:
 *
 *   - with donor addresses, and a map service that answers after a pause:
 *     every step comes up in order, the maps step among them, the bar only
 *     moves forward and ends full, and the run's maps time is remembered;
 *   - with no addresses: no maps step at all, straight through;
 *   - with maps that outlast the estimate: it says so, instead of counting
 *     below zero;
 *   - with a build that fails: the reel follows the run's fallback to the
 *     analytics flow and ends on "Submitted".
 *
 * The map service is faked here - the page is pointed at a route that waits
 * and answers with four tiny PNGs - so nothing leaves this machine. Whether a
 * production run is kept off all this is pilotgating.js's job.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cloudprogress-'));

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + (g.length > 90 ? g.slice(0, 87) + '...' : g)); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

// A small synthetic client, with or without addresses.
function upload(name, withAddresses) {
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Lifetime Giving',
                   'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 60; i++) {
        for (const y of [2020, 2021, 2022, 2023, 2024, 2025]) {
            gift.push(['C' + i, new Date(Date.UTC(y, 5, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        cons.push(['C' + i, 'Donor ' + i, 'Individual', '', 1000 * i, '',
                   withAddresses ? (100 + i) + ' Example Street' : '', withAddresses ? 'Springfield' : '',
                   withAddresses ? 'IL' : '', withAddresses ? '62701' : '', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    const file = path.join(TMP, name + '.xlsx');
    XLSX.writeFile(wb, file);
    return file;
}

// A 4x4 grey PNG, built by hand, standing in for each map image.
function tinyPng() {
    const w = 4, h = 4, raw = Buffer.alloc((w * 3 + 1) * h, 180);
    for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
    const tbl = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = tbl[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css' };
const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not here');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
});

const ALL_STEPS = ['Checking your entries', 'Preparing the data file', 'Working out the numbers',
    'Building the prospecting workbook', 'Fetching the deck template', 'Making the donor maps',
    'Filling the deck', 'Building the modeling workbook', 'Ready to download'];

// One run. Returns what the reel and the bar did, sampled every 100 ms.
async function run(browser, port, o) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    if (o.timings) await page.addInitScript(t => localStorage.setItem('mapperMapsTimings', t), JSON.stringify(o.timings));
    await page.route('**/api/generate', async route => {
        await new Promise(r => setTimeout(r, o.mapsDelay || 2500));
        const p = tinyPng();
        route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ success: true, files: { all: p, major: p, regional: p, local: p },
                                   center: { city: 'Springfield', state: 'IL' } }) });
    });
    if (o.breakTemplate) await page.route('**/*.pptx*', route => route.fulfill({ status: 404, body: 'not here' }));
    // The fallback posts to the analytics flow, answered here, and then
    // leaves for the confirmation page, which is refused so the page stays
    // to be read.
    await page.route(u => u.hostname.endsWith('powerplatform.com'), route => route.fulfill({ status: 202, body: '{}' }));
    await page.route('https://getdatabasey.com/**', route => route.abort());
    await page.goto('http://localhost:' + port + '/test-upload-local.html?brand=hf&clouddeck=1', { waitUntil: 'load' });
    await page.evaluate(() => { window.alert = () => {}; });

    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForTimeout(2000);
    await page.setInputFiles('#fileInput', o.upload);
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 60000 });
    await page.fill('#demo-client-name', 'Progress Test');
    await page.fill('#demo-email', 'x@anywhere.com');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    // The test page answers the flow with a 503 of its own unless told to
    // send it; the route above is what it is sent to.
    if (o.breakTemplate) await page.evaluate(() => { document.getElementById('insp-live-cb').checked = true; });

    await page.evaluate(() => {
        window.__cp = [];
        const iv = setInterval(() => {
            const box = document.getElementById('mapperCloudProgress');
            if (!box) return;
            const now = box.querySelector('.cp-row.now');
            window.__cp.push({
                now: now ? now.querySelector('.cp-nm').textContent : null,
                det: now ? now.querySelector('.cp-det').textContent : '',
                pct: parseFloat(box.querySelector('.cp-fill').style.width) || 0,
                left: box.querySelector('.cp-left').textContent,
                slow: box.querySelector('.cp-left').classList.contains('slow'),
                el: box.querySelector('.cp-el').textContent,
            });
            if (now && /Ready to download|Submitted/.test(now.textContent)) clearInterval(iv);
        }, 100);
    });
    await page.click('#customSubmitBtn');
    await page.waitForFunction(() => {
        const n = document.querySelector('#mapperCloudProgress .cp-row.now .cp-nm');
        return n && /Ready to download|Submitted/.test(n.textContent);
    }, null, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(300);
    const samples = await page.evaluate(() => window.__cp).catch(() => []);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('mapperMapsTimings') || '[]')).catch(() => null);
    const line = await page.$('#mapperSubmitStatus').catch(() => null);
    await page.close();
    const seq = [];
    samples.forEach(s => { if (s.now && seq[seq.length - 1] !== s.now) seq.push(s.now); });
    return { samples, seq, stored, line: !!line, errors };
}

(async () => {
    await new Promise(r => server.listen(0, r));
    const port = server.address().port;
    const browser = await chromium.launch();
    try {
        console.log('\nwith addresses, maps back after a pause');
        let r = await run(browser, port, { upload: upload('addresses', true), mapsDelay: 3000 });
        check('every step comes up, in order', r.seq, ALL_STEPS);
        const pcts = r.samples.map(s => s.pct);
        check('the bar only moves forward', pcts.every((p, i) => !i || p >= pcts[i - 1]), true);
        check('and ends full', pcts[pcts.length - 1], 100);
        const mapsSamples = r.samples.filter(s => s.now === 'Making the donor maps');
        check('the maps step says how many donors went', mapsSamples.length ? mapsSamples[0].det : null, '60 donors');
        check('with a time left while it waits', mapsSamples.some(s => / left$/.test(s.left)), true);
        check('the time left is gone once finished', r.samples[r.samples.length - 1].left, '');
        check('the run\'s maps time is remembered', r.stored && r.stored.map(t => t.n), [60]);
        check('no single status line beside it', r.line, false);
        // The mapping before submit takes a good while in this test; the clock
        // counts only from the click.
        check('the clock starts at submit, not when the page opened', r.samples[0] && r.samples[0].el, '0:00');
        check('no page errors', r.errors, []);

        console.log('\nno addresses, so no maps');
        r = await run(browser, port, { upload: upload('noaddresses', false) });
        check('every step but the maps, in order', r.seq, ALL_STEPS.filter(s => s !== 'Making the donor maps'));
        check('and ends full', r.samples.length && r.samples[r.samples.length - 1].pct, 100);
        check('nothing remembered about maps', r.stored, []);
        check('no page errors', r.errors, []);

        console.log('\nmaps that outlast the estimate');
        // Past runs this quick pull the estimate down to its floor, about
        // eleven seconds for 60 donors; the maps here take fourteen.
        r = await run(browser, port, { upload: upload('slow', true), mapsDelay: 14000,
                                       timings: [{ n: 60, s: 1 }, { n: 60, s: 1 }, { n: 60, s: 1 }] });
        const late = r.samples.filter(s => s.now === 'Making the donor maps' && s.slow);
        check('it says so', late.length ? late[0].left : null, 'Taking longer than usual \u2013 still working');
        check('and never counts below zero', r.samples.some(s => /-\d/.test(s.left)), false);
        check('it still finishes', r.seq[r.seq.length - 1], 'Ready to download');
        check('no page errors', r.errors, []);

        console.log('\na build that fails, so the run falls back');
        r = await run(browser, port, { upload: upload('fallback', false), breakTemplate: true });
        check('the reel follows the fallback and ends on Submitted', r.seq.slice(-2),
              ['Sending your data for processing', 'Submitted']);
        check('no page errors', r.errors, []);
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(TMP, { recursive: true, force: true });
    }
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
