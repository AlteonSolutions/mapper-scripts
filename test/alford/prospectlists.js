/*
 * prospectlists.js – every cloud deck brand hands over the same prospect lists.
 *
 *   node test/alford/prospectlists.js [--keep <dir>]
 *
 * The eight lists in the prospecting workbook (All Prospects, Renewals, Major
 * Gift Prospects, Lapsed Major Donors, Mid-Level Giving Prospects, Planned
 * Giving Prospects, Decreased Giving Donors, Consecutive Giving Donors) are
 * worked out by computeAnalytics (analytics_compute.js, mirrored in
 * mapper.js) and are meant to be the same for every brand: what differs
 * between brands is the deck, the colours, a dashboard's looks and, for
 * Hey Fundraiser!, the file's name (Duke, 28 Dec 2026).
 *
 * So the same upload is taken through a real pilot run of every brand with a
 * deck profile, mapped the same way, and the workbook each hands over is
 * compared list by list, cell for cell, against the first brand's. A brand
 * added to PROFILES is picked up here without a change; one whose run turned
 * a list out differently fails, naming the list and the first cell that
 * differs.
 *
 * Planned Giving Prospects and Consecutive Giving Donors often hold the same
 * number of donors: both are donors with giving in each of the last five years.
 * Planned Giving also wants more than $0 in each of them, and leaves out anyone
 * marked deceased (analytics_compute.js). That is the rule, and is checked here
 * as such.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));
const W = require(path.join(ROOT, 'alford_workbooks'));

const UPLOAD = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');
const KEEP = process.argv.indexOf('--keep') >= 0 ? process.argv[process.argv.indexOf('--keep') + 1] : null;
const OUT = KEEP || fs.mkdtempSync(path.join(os.tmpdir(), 'prospectlists-'));
fs.mkdirSync(OUT, { recursive: true });
const LISTS = W.SHEETS.map(s => s[0]);

// Mapped the same way on every brand, as hfbrowser.js maps it.
const EVENTS = ['Annual Gala', 'Golf Tournament'];
const EVENT = { 'Gala Tickets': ['Annual Gala', 'Gift'], 'Gala Sponsorship': ['Annual Gala', 'Sponsorship'],
                'Golf Registration': ['Golf Tournament', 'Gift'], 'Golf Sponsorship': ['Golf Tournament', 'Sponsorship'] };
const SPOT = { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' };

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css',
                '.xlsx': 'application/octet-stream', '.pptx': 'application/octet-stream' };
const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not here'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
});

// One pilot run of a brand; the prospecting workbook it hands over, as rows.
async function run(browser, port, brand) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/generate', r => r.fulfill({ status: 503, body: 'no maps here' }));
    await page.route('https://getdatabasey.com/**', r => r.abort());
    await page.goto('http://localhost:' + port + '/test-upload-local.html?brand=' + brand + '&clouddeck=1', { waitUntil: 'load' });
    await page.evaluate(() => {
        window.alert = () => {};
        window.__archived = [];
        const real = window.fetch.bind(window);
        window.fetch = async function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && /powerplatform\.com/.test(u)) {
                const h = opts.headers || {}, body = opts.body;
                const buf = body && body.arrayBuffer ? await body.arrayBuffer() : body && body.byteLength != null ? body : null;
                let b64 = null;
                if (buf) { const u8 = new Uint8Array(buf.buffer || buf); let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]); b64 = btoa(bin); }
                window.__archived.push({ name: decodeURIComponent(h['x-original-filename'] || ''), b64 });
                return new Response('{"ok":1}', { status: 200 });
            }
            return real(url, opts);
        };
    });
    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForSelector('#fileInput', { state: 'attached' });
    await page.setInputFiles('#fileInput', UPLOAD);
    await page.waitForSelector('#categoryInput', { state: 'visible', timeout: 60000 });
    for (const e of EVENTS) { await page.fill('#categoryInput', e); await page.click('#addCategoryBtn'); }
    await page.click('#startMappingBtn');
    const card = () => page.evaluate(() => {
        const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
        return b.length ? { appeal: b[0].getAttribute('data-appeal'), type: b[0].getAttribute('data-mapping-type'),
                            options: b.map(x => x.getAttribute('data-category')) } : null;
    });
    for (let guard = 0; guard < 120; guard++) {
        if (await page.isVisible('#managerSelectionSection') || await page.isVisible('#allDoneCard')) break;
        const c = await card();
        if (!c) {
            const next = await page.$('#completionNextButton:visible, #startConstituentMappingBtn:visible, button.continue-btn:visible');
            if (!next) break;
            await next.click(); await page.waitForTimeout(400); continue;
        }
        let want = 'Skip';
        if (c.type === 'event' && EVENT[c.appeal]) want = 'e' + EVENTS.indexOf(EVENT[c.appeal][0]) + ':' + EVENT[c.appeal][1];
        if (c.type === 'spotlight' && SPOT[c.appeal]) want = SPOT[c.appeal];
        if (c.type === 'constituent') want = c.options.indexOf(c.appeal) >= 0 ? c.appeal : c.options[0];
        if (c.type === 'gifttype') want = c.options.find(o => /cash/i.test(o)) || 'Skip';
        const key = c.type + ':' + c.appeal;
        await page.click(`.category-btn[data-appeal="${c.appeal}"][data-category="${want}"][data-mapping-type="${c.type}"]`);
        await page.waitForFunction(k => {
            const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
            return !b.length || (b[0].getAttribute('data-mapping-type') + ':' + b[0].getAttribute('data-appeal')) !== k;
        }, key, { timeout: 5000 }).catch(() => {});
    }
    // Alford asks which relationship managers are current; every one is
    // kept, which is the step's default.
    if (await page.isVisible('#managerSelectionSection')) await page.click('#managerDoneBtn');
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 30000 });
    await page.fill('#demo-client-name', 'List Check');
    // Alford's form takes only its own staff's addresses.
    await page.fill('#demo-email', brand === 'alford' ? 'mary@alford.com' : 'mary@example.org');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    await page.click('#customSubmitBtn');
    try { await page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 400000 }); }
    catch (e) {
        await page.screenshot({ path: path.join(OUT, brand + ' stuck.png'), fullPage: true });
        throw new Error(brand + ': no files handed over. Page errors: ' + JSON.stringify(errors)
            + '. Page says: ' + (await page.evaluate(() => document.body.innerText.slice(-1500))));
    }
    const row = page.locator('#mapperFiles .mf-row').filter({ hasText: /Prospecting\.xlsx|Money Map\.xlsx/ });
    // Every file a cloud run hands over is archived as well; the archive
    // post carries the bytes, which saves clicking through the page.
    const got = await page.evaluate(() => window.__archived.filter(a => /(Prospecting|Money Map)\.xlsx$/.test(a.name)));
    check('the prospecting workbook is archived, once', got.length, 1);
    const file = path.join(OUT, brand + ' ' + got[0].name);
    fs.writeFileSync(file, Buffer.from(got[0].b64, 'base64'));
    check('no page errors', errors, []);
    await page.close();
    const wb = XLSX.readFile(file);
    const lists = {};
    LISTS.forEach(n => { lists[n] = wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null, raw: true }) : null; });
    return { file: path.basename(file), lists };
}

// The first cell that differs, to say where.
function firstDiff(a, b) {
    for (let r = 0; r < Math.max(a.length, b.length); r++) {
        const x = a[r] || [], y = b[r] || [];
        for (let c = 0; c < Math.max(x.length, y.length); c++) {
            if (JSON.stringify(x[c] === undefined ? null : x[c]) !== JSON.stringify(y[c] === undefined ? null : y[c])) {
                return XLSX.utils.encode_cell({ r, c }) + ': ' + JSON.stringify(x[c]) + ' against ' + JSON.stringify(y[c]);
            }
        }
    }
    return null;
}

(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await chromium.launch();
    const got = {};
    try {
        for (const b of pipeline.brands) {
            console.log('\n' + pipeline.profileFor(b).label + ', the same upload, on the pilot');
            got[b] = await run(browser, port, b);
            check('hands over ' + got[b].file + ' with all eight lists', LISTS.filter(n => !got[b].lists[n]), []);
        }
    } finally { await browser.close(); server.close(); }

    const [first, ...rest] = pipeline.brands;
    const base = got[first].lists;
    console.log('\nevery list has donors on it, so the comparison has something to compare');
    check('rows on each list (' + first + ')', LISTS.map(n => base[n] ? base[n].length - 1 : -1).every(n => n > 0), true);
    console.log('         ' + LISTS.map(n => n + ' ' + (base[n].length - 1)).join(', '));
    rest.forEach(b => {
        console.log('\n' + pipeline.profileFor(b).label + ' against ' + pipeline.profileFor(first).label);
        LISTS.forEach(n => check(n + ': the same, cell for cell',
            got[b].lists[n] && base[n] ? firstDiff(got[b].lists[n], base[n]) : 'missing', null));
    });

    console.log('\nPlanned Giving and Consecutive Giving, as the rules have them');
    const idCol = rows => rows.slice(1).map(r => String(r[0]));
    const planned = new Set(idCol(base['Planned Giving Prospects'])), consec = new Set(idCol(base['Consecutive Giving Donors']));
    check('every Planned Giving prospect is a consecutive giving donor', [...planned].every(id => consec.has(id)), true);
    const cons = XLSX.utils.sheet_to_json(XLSX.readFile(UPLOAD).Sheets['Constituent Data'], { defval: '' });
    const deceased = new Set(cons.filter(r => /^y/i.test(String(r['Deceased?']).trim())).map(r => String(r['Constituent ID'])));
    const notAll = new Set(base['Consecutive Giving Donors'].slice(1).filter(r => r.slice(2).some(v => !(v > 0))).map(r => String(r[0])));
    check('and the consecutive donors left out of it are deceased or had a year not above $0',
        [...consec].filter(id => !planned.has(id)).filter(id => !deceased.has(id) && !notAll.has(id)), []);

    if (!KEEP) fs.rmSync(OUT, { recursive: true, force: true });
    else console.log('\nkept in ' + OUT);
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
