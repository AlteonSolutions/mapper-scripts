/*
 * runmonitor.js – what a cloud run tells the run monitor.
 *
 *   node test/alford/runmonitor.js
 *
 * Drives pilot runs through the real mapper in a browser, with the page
 * pointed (?runmonitor=) at the real receiver from monitor/server running
 * here on its in-memory store, and checks the events that arrive against the
 * contract in monitor/EVENTS.md:
 *
 *   - a successful Hey Fundraiser! run with donor maps: every stage, the map
 *     timing, a finished event with the files and the report;
 *   - an Alford run with no addresses: no map stages, and the run is Alford's;
 *   - a build that fails, where the run falls back to the analytics flow and
 *     that post goes through: a warning, the fallback stage, outcome fallback;
 *   - the same, with the post refused: a failed event, its error and report;
 *   - a tab closed while the maps are out: abandoned, at that stage;
 *   - a receiver that answers 500 to everything: the run is unchanged.
 *
 * And, on every run, that no event carries anything from the client's file:
 * the upload's donor names and street addresses are looked for in everything
 * the receiver stored.
 *
 * The map service and the analytics flow are faked, as in cloudprogress.js,
 * so nothing leaves this machine. That a production run sends nothing at all
 * is pilotgating.js's job.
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
const { createApp, config } = require(path.join(ROOT, 'monitor/server/server.js'));
const { memoryStore } = require(path.join(ROOT, 'monitor/server/lib/store.js'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'runmonitor-'));

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + (g.length > 90 ? g.slice(0, 87) + '...' : g)); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

function upload(name, withAddresses) {
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Lifetime Giving',
                   'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 60; i++) {
        for (const y of [2020, 2021, 2022, 2023, 2024, 2025]) {
            gift.push(['C' + i, new Date(Date.UTC(y, 5, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        cons.push(['C' + i, 'Zyxdonor ' + i, 'Individual', '', 1000 * i, '',
                   withAddresses ? (100 + i) + ' Quillfeather Street' : '', withAddresses ? 'Springfield' : '',
                   withAddresses ? 'IL' : '', withAddresses ? '62701' : '', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    const file = path.join(TMP, name + '.xlsx');
    XLSX.writeFile(wb, file);
    return file;
}
// Words only the client's file holds. None may reach the receiver.
const FROM_THE_FILE = /Zyxdonor|Quillfeather/;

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
const pages = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not here');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
});
// A receiver that is up but refuses everything.
let refusedHits = 0;
const refusing = http.createServer((req, res) => { refusedHits++; req.resume(); res.writeHead(500); res.end('down'); });

const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));

async function run(browser, port, monitorUrl, o) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/generate', async route => {
        await new Promise(r => setTimeout(r, o.mapsDelay || 1500));
        const p = tinyPng();
        route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ success: true, files: { all: p, major: p, regional: p, local: p },
                                   center: { city: 'Springfield', state: 'IL' } }) }).catch(() => {});
    });
    if (o.breakTemplate) await page.route('**/*.pptx*', route => route.fulfill({ status: 404, body: 'not here' }));
    await page.route(u => u.hostname.endsWith('powerplatform.com'), route => route.fulfill({ status: 202, body: '{}' }));
    await page.route('https://getdatabasey.com/**', route => route.abort());
    if (o.onPage) await o.onPage(page);
    await page.goto('http://localhost:' + port + '/test-upload-local.html?brand=' + o.brand + '&clouddeck=1'
                    + (monitorUrl ? '&runmonitor=' + encodeURIComponent(monitorUrl) : ''), { waitUntil: 'load' });
    await page.evaluate(() => { window.alert = () => {}; });
    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForTimeout(1500);
    await page.setInputFiles('#fileInput', o.upload);
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 60000 });
    await page.fill('#demo-client-name', 'Monitor Test');
    await page.fill('#demo-email', o.email || 'mary@example.org');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    // The harness answers the flow with a 503 of its own unless told to
    // send it; the route above answers 202 to what it does send.
    if (o.flowAnswers) await page.evaluate(() => { document.getElementById('insp-live-cb').checked = true; });
    await page.click('#customSubmitBtn');
    let ended = null;
    if (o.leaveDuringMaps) {
        await page.waitForFunction(() => {
            const n = document.querySelector('#mapperCloudProgress .cp-row.now .cp-nm');
            return n && /donor maps/.test(n.textContent);
        }, null, { timeout: 60000 });
        await page.waitForTimeout(500);
        await page.goto('about:blank');
    } else {
        // The end of a run, read from the diagnostics report MapperDiag keeps
        // in sessionStorage when a run finishes or stops. The reel folds away
        // and a cloud run does not open the panel for a warning, so neither
        // says it on screen.
        await page.waitForFunction(() => /\n\s*[\d.]+ m?s\s+(Finished|Submitted successfully)|\nERROR /
            .test(sessionStorage.getItem('mapperDiagReport') || ''), null, { timeout: 120000 }).catch(() => {});
        await page.waitForTimeout(300);
        // The panel follows once the progress bar has folded away.
        if (/\n\s*[\d.]+ m?s\s+Finished/.test(await page.evaluate(() => sessionStorage.getItem('mapperDiagReport') || '')))
            await page.waitForSelector('#mapperFiles .mf-row', { timeout: 20000 }).catch(() => {});
        ended = await page.evaluate(() => ({
            files: document.querySelectorAll('#mapperFiles .mf-row').length,
            warnings: (sessionStorage.getItem('mapperDiagReport') || '').split('\n')
                .filter(l => l.indexOf('WARN') === 0).map(l => l.replace(/^WARN\s+\S+ m?s\s+/, '').split(' - ')[0]),
            monitorLoaded: !!(window.MapperRunMonitorQ && window.MapperRunMonitorQ.__runMonitor),
        }));
    }
    await page.close();
    return { errors, ended };
}

// The events of the one run the store has that it did not have before.
async function eventsOfNewRun(store, seen, finalWanted) {
    for (let i = 0; i < 100; i++) {
        const runs = store._dump().runs.filter(r => !seen.has(r.submissionId));
        if (runs.length === 1) {
            const evs = await store.listEvents(runs[0].submissionId);
            if (!finalWanted || evs.some(e => /finished|failed|abandoned/.test(e.type))) {
                await new Promise(r => setTimeout(r, 300));
                seen.add(runs[0].submissionId);
                return { run: (await store.getRun(runs[0].submissionId)).run, evs: await store.listEvents(runs[0].submissionId) };
            }
        }
        await new Promise(r => setTimeout(r, 100));
    }
    return { run: null, evs: [] };
}
const stagesOf = evs => evs.filter(e => e.type === 'stage').map(e => e.stage);
function common(r, brand, email = 'mary@example.org') {
    check('every event has the run\'s id, brand and serial',
        r.evs.every(e => e.submissionId === r.run.submissionId && e.brand === brand && /^[A-Za-z]* ?s\d+$/.test(e.serial)), true);
    check('seq runs 0, 1, 2... with none missing', r.evs.map(e => e.seq), r.evs.map((e, i) => i));
    check('it starts with started, naming the client', [r.evs[0].type, r.evs[0].client], ['started', { name: 'Monitor Test', email }]);
    check('and the archive folder', /^Analytics\/(HF|Alford)\/Monitor Test\/\d{4}\.\d{2}\.\d{2} \d{2}\.\d{2}$/.test(r.evs[0].archiveFolder), true);
    check('nothing from the client\'s file reached the receiver', FROM_THE_FILE.test(JSON.stringify(r.evs) + JSON.stringify(r.run)), false);
}

(async () => {
    const port = await listen(pages);
    const store = memoryStore();
    const receiver = createApp(config({ AUTH_MODE: 'off', ALLOWED_ORIGINS: 'http://localhost:' + port }), store, { log: () => {} });
    const rport = await listen(receiver);
    const MON = 'http://127.0.0.1:' + rport;
    const refusingPort = await listen(refusing);
    const seen = new Set();
    const browser = await chromium.launch();
    try {
        console.log('\nHey Fundraiser!, with donor maps');
        let p = await run(browser, port, MON, { brand: 'hf', upload: upload('maps', true) });
        let r = await eventsOfNewRun(store, seen, true);
        common(r, 'hf');
        check('the stages, in order', stagesOf(r.evs),
              ['entries', 'datafile', 'numbers', 'prospecting', 'maps-sent', 'template', 'template-done', 'maps-back', 'deck', 'modeling']);
        const back = r.evs.find(e => e.stage === 'maps-back');
        check('the maps timing: donors, seconds, the estimate', [back.donors, back.seconds > 1, back.estimateSeconds > 0], [60, true, true]);
        const fin = r.evs[r.evs.length - 1];
        const handedOver = p.ended.files;
        check('it ends finished, with the warnings the page showed', [fin.type, fin.outcome, fin.warnings],
              ['finished', p.ended.warnings.length ? 'ok_with_warnings' : 'ok', p.ended.warnings.length]);
        check('the warnings are the page\'s own', r.evs.filter(e => e.type === 'warning').map(e => e.label), p.ended.warnings);
        // The interactive map comes only from the real map service.
        check('the files it handed over, by kind, and the data file', fin.files.map(f => f.kind).sort(), ['datafile', 'deck', 'modeling', 'prospecting']);
        check('as many as the page lists, and the data file', fin.files.length, p.ended.files + 1);
        check('with their sizes', fin.files.every(f => f.bytes > 0), true);
        check('and the diagnostics report', /Mapper submission diagnostics[\s\S]*Finished/.test(fin.report), true);
        check('the run: status, map time', [r.run.status, r.run.mapsDonors], [fin.outcome, 60]);
        check('no page errors', p.errors, []);

        console.log('\nAlford, no addresses, so no maps');
        p = await run(browser, port, MON, { brand: 'alford', email: 'mary@alford.com', upload: upload('nomaps', false) });
        r = await eventsOfNewRun(store, seen, true);
        common(r, 'alford', 'mary@alford.com');
        check('no map stage but the one saying so', stagesOf(r.evs).filter(s => /^maps/.test(s)), ['maps-none']);
        check('it finishes', r.run.status === 'ok' || r.run.status === 'ok_with_warnings', true);
        check('no page errors', p.errors, []);

        console.log('\na build that fails, and the run falls back to the analytics flow');
        p = await run(browser, port, MON, { brand: 'hf', upload: upload('fallback', false), breakTemplate: true, flowAnswers: true });
        r = await eventsOfNewRun(store, seen, true);
        common(r, 'hf');
        check('the build failure is a warning', r.evs.some(e => e.type === 'warning' && e.label === 'Pilot build failed'), true);
        check('then the fallback stage', stagesOf(r.evs).slice(-1), ['fallback']);
        check('and it ends as a fallback, not a success', [r.evs[r.evs.length - 1].type, r.run.status], ['finished', 'fallback']);
        check('no page errors', p.errors, []);

        console.log('\nthe same, with the analytics flow refusing the post');
        p = await run(browser, port, MON, { brand: 'hf', upload: upload('failed', false), breakTemplate: true, flowAnswers: false });
        r = await eventsOfNewRun(store, seen, true);
        common(r, 'hf');
        const f = r.evs.find(e => e.type === 'failed');
        check('a failed event, with the error', f && [f.label, f.detail, f.stage], ['Upload failed', 'Server returned 503', 'fallback']);
        check('and the report, ending on the error', !!f && /ERROR .*Upload failed - Server returned 503\s*$/.test(f.report), true);
        check('the run is failed, at that stage', [r.run.status, r.run.errorLabel, r.run.endStage], ['failed', 'Upload failed', 'fallback']);

        console.log('\na tab closed while the maps are out');
        p = await run(browser, port, MON, { brand: 'hf', upload: upload('gone', true), mapsDelay: 20000, leaveDuringMaps: true });
        r = await eventsOfNewRun(store, seen, true);
        common(r, 'hf');
        const ab = r.evs.find(e => e.type === 'abandoned') || {};
        check('nothing is sent after it', r.evs[r.evs.length - 1] === ab, true);
        check('abandoned, at the stage it was on', [ab.type, r.run.status, r.run.abandonedBy, ab.stage], ['abandoned', 'abandoned', 'pagehide', 'template-done']);
        check('with the report as far as it got', /Mapper submission diagnostics/.test(ab.report), true);

        console.log('\na receiver that refuses everything');
        p = await run(browser, port, 'http://127.0.0.1:' + refusingPort, { brand: 'hf', upload: upload('refused', true) });
        check('the run still hands over every file', [p.ended.files, handedOver > 0], [handedOver, true]);
        check('it says nothing about the monitor', p.ended.warnings.filter(w => /monitor/i.test(w)), []);
        check('the events were sent, and refused', refusedHits > 5, true);
        check('no page errors', p.errors, []);

        // mapper.js carries the deployed monitor's address; a run on this
        // machine with no monitor named must not reach it.
        console.log('\nno monitor named, on this machine');
        let deployedHits = 0;
        p = await run(browser, port, null, { brand: 'hf', upload: upload('local', true),
            onPage: pg => pg.route(u => u.hostname.endsWith('azurecontainerapps.io') && u.hostname.indexOf('mapper-runs.') === 0,
                                   route => { deployedHits++; route.abort(); }) });
        check('the deployed monitor is not loaded', p.ended.monitorLoaded, false);
        check('and nothing reaches it', deployedHits, 0);
        check('the run still hands over every file', p.ended.files, handedOver);
        check('no page errors', p.errors, []);
    } finally {
        await browser.close();
        pages.close(); receiver.close(); refusing.close();
        fs.rmSync(TMP, { recursive: true, force: true });
    }
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
