/*
 * managerstep.js — the Relationship Managers step, in a real browser.
 *
 *   node test/alford/managerstep.js
 *
 * The Constituent Data sheet's Relationship Manager column does two jobs at
 * once: a name against a donor means that donor is in a portfolio, and the
 * distinct names are the count of managers. Neither is any use if the column
 * still carries people who left, so the mapper asks which names are current
 * and clears the rest.
 *
 * This drives that: it writes an upload whose types are already canonical, so
 * every other mapping step is skipped and the flow lands straight on the new
 * screen, stands one manager down, and then submits and reads the workbook the
 * mapper produced. The question it is really asking is the last one - does the
 * name actually leave the file - because everything downstream, the portfolio
 * percentage and the manager count alike, is counted off these cells.
 *
 * It needs no client data: the fixture is written here. It serves the
 * repository itself over a loopback port, so nothing has to be running first.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');

const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'managerstep-'));
const UPLOAD = path.join(TMP, 'managers.xlsx');

// Four managers, and a fifth of the donors in nobody's portfolio. The blank
// runs on a different cycle to the names, or one manager never appears at all.
const MANAGERS = ['Ada Okonkwo', 'Bo Lindqvist', "Cara O'Neill", 'Dev Patel'];
const STAND_DOWN = 'Bo Lindqvist';

(function fixture() {
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    // The template's own order: the two new columns sit with the other facts
    // about a donor, straight after First Gift Date, not out past the address.
    // The mapper reads these by header name, and this is the shape a client
    // will actually send.
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
                   'Lifetime Giving', 'Relationship Manager', 'Board Member?',
                   'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 60; i++) {
        const id = 'C' + i;
        // Six fiscal years at least, which is what the upload check asks for.
        for (const y of [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
            gift.push([id, new Date(Date.UTC(y, 5, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        cons.push([id, 'Donor ' + i, 'Individual', '',
                   1000 * i, (i % 5 === 0) ? '' : MANAGERS[i % MANAGERS.length],
                   '', '', '', '', '', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    XLSX.writeFile(wb, UPLOAD);
})();

const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css',
                '.xlsx': 'application/octet-stream', '.pptx': 'application/octet-stream' };
const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not here');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
});

let fail = 0, pass = 0;
function check(name, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + name); }
    else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

(async () => {
    await new Promise(r => server.listen(0, r));
    const port = server.address().port;
    const base = 'http://localhost:' + port;
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(base + '/test-upload-local.html?brand=alford&clouddeck=1', { waitUntil: 'load' });

    // The submitted payload, caught before it can leave.
    // A pilot run posts nothing to the analytics flow, so the data file this
    // test reads has to be caught on its way to the archive instead. Both go
    // to the same host; the submission is the one with a JSON body, the
    // archive sends the file itself and names it in a header.
    await page.evaluate(() => {
        window.__submitted = null;
        window.__archived = [];
        const real = window.fetch.bind(window);
        window.fetch = async function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && /powerplatform\.com/.test(u)) {
                let parsed = null;
                try { parsed = JSON.parse(opts.body); } catch (e) { parsed = null; }
                if (parsed && parsed.file_content) { window.__submitted = parsed; }
                else {
                    const h = opts.headers || {};
                    const body = opts.body;
                    const buf = body && body.arrayBuffer ? await body.arrayBuffer()
                              : body && body.byteLength != null ? body : null;
                    let b64 = null;
                    if (buf) {
                        const u8 = new Uint8Array(buf.buffer || buf);
                        let bin = '';
                        for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
                        b64 = btoa(bin);
                    }
                    window.__archived.push({
                        name: decodeURIComponent(h['x-original-filename'] || ''), b64: b64
                    });
                }
                return new Response('{"caught":true}', { status: 503 });
            }
            return real(url, opts);
        };
        window.alert = function () {};
    });

    // A sector first, then the file.
    await page.waitForSelector('.category-btn-icon', { timeout: 20000 });
    await page.click('.category-btn-icon');
    await page.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
    await page.waitForTimeout(1200);
    await page.setInputFiles('#fileInput', UPLOAD);

    console.log('\nthe step itself');
    await page.waitForSelector('#managerSelectionSection .manager-toggle-btn', { timeout: 60000 });
    check('every manager in the file is offered',
        await page.$$eval('#managerSelectionSection .manager-toggle-btn', e => e.map(x => x.textContent)),
        MANAGERS);

    const steps = await page.$$eval('#stepTracker .step-label', e => e.map(x => x.textContent));
    check('the step tracker names it last', steps[steps.length - 1], 'Relationship Managers');

    check('the button counts them before anything is changed',
        (await page.textContent('#managerDoneBtn')).trim(),
        'Continue with 4 relationship managers ➡');

    const at = MANAGERS.indexOf(STAND_DOWN) + 1;
    await page.click('#managerSelectionSection .manager-toggle-btn:nth-child(' + at + ')');
    check('the count follows the choice',
        (await page.textContent('#managerDoneBtn')).trim(),
        'Continue with 3 relationship managers ➡');
    check('a stood-down manager is drawn as off',
        await page.$eval('#managerSelectionSection .manager-toggle-btn:nth-child(' + at + ')',
            e => e.style.background), 'white');

    await page.click('#managerDoneBtn');
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 20000 });
    check('the all-done card follows', await page.isVisible('#allDoneCard'), true);
    check('the managers screen is put away', await page.isVisible('#managerSelectionSection'), false);

    console.log('\nwhat reaches the file');
    // This harness copies its own fields over the mapper's on every submit
    // click, so filling the mapper's directly would be undone. First and last
    // name it does not touch, and the mapper validates those separately.
    await page.fill('#demo-client-name', 'Manager Step');
    await page.fill('#demo-email', 'mary@alford.com');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    await page.click('#customSubmitBtn');
    await page.waitForFunction(
        () => window.__archived.some(a => / Data File\.xlsx$/.test(a.name)),
        null, { timeout: 120000 });

    const b64 = await page.evaluate(() =>
        (window.__archived.filter(a => / Data File\.xlsx$/.test(a.name))[0] || {}).b64 || '');
    check('the data file reached the archive', b64.length > 0, true);
    check('and nothing reached the analytics flow',
        await page.evaluate(() => window.__submitted), null);
    if (b64) {
        const out = XLSX.read(Buffer.from(b64, 'base64'), { type: 'buffer' });
        const rows = XLSX.utils.sheet_to_json(out.Sheets['Constituent Data'], { defval: '' });
        const names = {};
        rows.forEach(r => { const v = String(r['Relationship Manager'] || '').trim(); if (v) names[v] = (names[v] || 0) + 1; });
        check('the stood-down manager is gone from the file', names[STAND_DOWN] === undefined, true);
        check('the others are still there',
            Object.keys(names).sort(), MANAGERS.filter(m => m !== STAND_DOWN));
        // Their donors are not reassigned - they are simply nobody's now.
        const blank = rows.filter(r => !String(r['Relationship Manager'] || '').trim()).length;
        check('their donors are left in no portfolio rather than moved',
            blank > rows.length / 5, true);
        check('lifetime giving came through too',
            rows.filter(r => Number(r['Lifetime Giving']) > 0).length, rows.length);
    }

    if (errors.length) { fail++; console.log('  FAIL page errors:\n    ' + errors.join('\n    ')); }
    await browser.close();
    server.close();
    fs.rmSync(TMP, { recursive: true, force: true });
    console.log('\n%d checked, %d failing', pass + fail, fail);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
