/*
 * downloadpanel.js — the files a finished run hands over, in a real browser.
 *
 *   node test/alford/downloadpanel.js
 *
 * A pilot run used to fire four downloads at the browser the moment it had
 * them. That is what a browser puts an "allow multiple downloads?" prompt in
 * front of, and a consultant who dismisses it loses files without being told
 * which; nothing on the screen said what had been produced either. The run
 * now lists them instead, and stays on the page rather than redirecting to a
 * confirmation that would take them with it.
 *
 * This drives that end to end on a fixture it writes itself - every type and
 * gift type already canonical, so the mapping steps are skipped and the run
 * reaches the end quickly. The donor maps are not reachable from a test, so
 * three files are expected rather than four.
 *
 * What it is really asking: that nothing downloads on its own, that the
 * submission still goes (it carries the client's upload to the archive), that
 * the page stays put, and that the zip holds what the list showed.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');

const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'managerstep-'));
const UPLOAD = path.join(TMP, 'panel.xlsx');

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

// Run the whole flow once with the submission accepted and once with it
// refused. The files are built before the submission is even sent, so a run
// that cannot reach the flow must still hand them over - they used to download
// themselves and were never at the submission's mercy.
async function run(SUBMIT_STATUS) {
    console.log('\n=== submission returns ' + SUBMIT_STATUS
        + (SUBMIT_STATUS === 200 ? '' : ' (the flow is unreachable)'));
    await new Promise(r => server.listen(0, r));
    const port = server.address().port;
    const base = 'http://localhost:' + port;
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.goto(base + '/test-upload-local.html?brand=alford&clouddeck=1', { waitUntil: 'load' });

    // The submitted payload, caught before it can leave.
    await page.evaluate(() => {
        window.__submitted = null;
        window.__archived = [];
        const real = window.fetch.bind(window);
        window.fetch = function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && /powerplatform\.com/.test(u)) {
                // The archive posts the uploaded file as a blob; the submission
                // is the one with a JSON body. Only the submission's status is
                // under the test's control - the archive always 503s here, as
                // it would with no flow reachable.
                let parsed = null;
                try { parsed = JSON.parse(opts.body); } catch (e) { parsed = null; }
                if (!parsed || !parsed.file_content) {
                    // The archive flow: one file per call, named by header.
                    window.__archived.push({
                        name: decodeURIComponent(((opts.headers || {})['x-original-filename']) || ''),
                        kind: (opts.headers || {})['x-archive-kind'] || '',
                        id: (opts.headers || {})['x-submission-id'] || '',
                    });
                    return Promise.resolve(new Response('{"no flow":1}', { status: 503 }));
                }
                window.__submitted = parsed;
                return Promise.resolve(new Response('{"caught":true}', { status: window.__submitStatus }));
            }
            return real(url, opts);
        };
        window.alert = function () {};
    });
    await page.evaluate(s => { window.__submitStatus = s; }, SUBMIT_STATUS);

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

    console.log('\nthe download panel');
    await page.fill('#demo-client-name', 'Panel Test');
    await page.fill('#demo-email', 'mary@alford.com');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    await page.evaluate(() => { window.__dl = 0;
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl++; return click.apply(this, arguments); }; });
    await page.click('#customSubmitBtn');
    await page.waitForSelector('#mapperFiles', { timeout: 300000 });
    const names = await page.$$eval('#mapperFiles .mf-name', e => e.map(x => x.textContent));
    const whats = await page.$$eval('#mapperFiles .mf-what', e => e.map(x => x.textContent));
    console.log('   ' + names.map((n, i) => n + '  (' + whats[i] + ')').join('\n   '));
    check('three files are listed', names.length, 3);
    check('named for the client', names[0], 'Panel Test Analytics.pptx');
    check('nothing downloaded on its own', await page.evaluate(() => window.__dl), 0);
    check('the submission was attempted', await page.evaluate(() => window.__submitted !== null), true);
    check('the page did not navigate away', /test-upload-local/.test(page.url()), true);
    // The panel opens for a run with something wrong with it and stays shut
    // otherwise. Both runs here warn - no map service is reachable from a
    // test - so what is worth asserting is the button, which belongs only to a
    // run that actually stopped. The quiet-clean-run path cannot be reached
    // offline, because the maps always fail here.
    check('the diagnostics panel is open, because this run warned',
        await page.isVisible('#mapperDiagBox'), true);
    check('the Send diagnostics button belongs to the failed run only',
        await page.evaluate(() => !!document.getElementById('mapperDiagSend')), SUBMIT_STATUS !== 200);
    // The page used to navigate away from this button, so nobody saw it
    // afterwards. Staying put, a spinner over a finished run reads as
    // still running.
    const submitBtn = await page.evaluate(() => {
        const b = document.getElementById('customSubmitBtn');
        return b ? { text: b.textContent.trim(), disabled: b.disabled } : null;
    });
    check('the submit button is not left spinning', /working|\.\.\./i.test(submitBtn.text), false);
    // A run that went through is done, and pressing it again would send the
    // same thing twice. A run whose submission failed is not done - the files
    // are in hand either way, but the archive copy never arrived, so the
    // button stays live to try again.
    check('the submit button matches whether the run finished',
        submitBtn.disabled, SUBMIT_STATUS === 200);

    // The three deliverables go to the archive flow too, one call each. The
    // interactive map does not - it is not built here anyway, but the rule is
    // asserted rather than assumed.
    await page.waitForFunction(() => window.__archived.length >= 4, null, { timeout: 30000 })
        .catch(() => {});
    const archived = await page.evaluate(() => window.__archived);
    const sentNames = archived.map(a => a.name).sort();
    check('the uploaded file is archived as before',
        archived.filter(a => a.kind === '').map(a => a.name), ['panel.xlsx']);
    check('each deliverable is archived, one call each',
        archived.filter(a => a.kind === 'deliverable').map(a => a.name).sort(), names.slice().sort());
    check('no map is archived', sentNames.some(n => /\.html$/.test(n)), false);
    check('they all carry one submission id',
        new Set(archived.map(a => a.id)).size, 1);

    const one = await Promise.all([page.waitForEvent('download'), page.click('#mapperFiles .mf-row .mf-btn')]);
    check('a single file downloads', one[0].suggestedFilename(), names[0]);
    const all = await Promise.all([page.waitForEvent('download'), page.click('.mf-btn-all')]);
    check('the zip is named for the client', all[0].suggestedFilename(), 'Panel Test Files.zip');
    const zipTo = path.join(TMP, all[0].suggestedFilename());
    await all[0].saveAs(zipTo);
    const zip = require(path.join(ROOT, 'node_modules/fflate')).unzipSync(new Uint8Array(fs.readFileSync(zipTo)));
    check('the zip holds all three', Object.keys(zip).sort(), names.slice().sort());
    console.log('   zip ' + (fs.statSync(zipTo).size / 1048576).toFixed(1) + ' MB');
    await page.screenshot({ path: path.join(TMP, 'panel-' + SUBMIT_STATUS + '.png'), fullPage: true });

    if (errors.length) { fail++; console.log('  FAIL page errors:\n    ' + errors.join('\n    ')); }
    await browser.close();
    await new Promise(r => server.close(r));
    console.log('   panel screenshot: ' + path.join(TMP, 'panel-' + SUBMIT_STATUS + '.png'));
}

(async () => {
    await run(200);
    await run(503);
    // The fixture goes; the screenshots are the thing worth looking at, so
    // they are moved somewhere that survives.
    const kept = [];
    for (const f of fs.readdirSync(TMP)) {
        if (!/^panel-.*\.png$/.test(f)) continue;
        const to = path.join(require('os').tmpdir(), f);
        fs.copyFileSync(path.join(TMP, f), to);
        kept.push(to);
    }
    fs.rmSync(TMP, { recursive: true, force: true });
    if (kept.length) console.log('\nscreenshots: ' + kept.join(', '));
    console.log('\n%d checked, %d failing', pass + fail, fail);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
