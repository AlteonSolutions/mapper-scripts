/*
 * pilotgating.js — does a production run see any of the pilot?
 *
 *   node test/alford/pilotgating.js
 *
 * Everything built for the cloud deck is meant to be invisible to anyone not
 * on the pilot: Schultz & Williams, Databasey, and Alford and Hey Fundraiser!
 * themselves without the flag. That had stopped being true. A new Fundraising Expenses box was being
 * rendered on every brand's form, a Relationship Managers step was live on the
 * production path, and two columns were being appended to the Constituent Data
 * sheet of every data file the flow receives.
 *
 * None of that is something a test of the pilot would ever notice, because the
 * pilot is the one place it all belongs. So this asks the opposite question,
 * brand by brand: what does somebody who is not in the pilot get?
 *
 * The data file is the part that matters most. A production submission has to
 * produce the sheet it always produced, column for column, because a macro
 * downstream reads it by position.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');
const { Deck } = require(path.join(ROOT, 'alford_deck'));

const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pilotgating-'));
const UPLOAD = path.join(TMP, 'gating.xlsx');

// The fixture carries both pilot columns, filled in. A production run must
// ignore them completely - that is harder to get right than ignoring absent
// ones, and it is what a client who downloads today's template will send.
const MANAGERS = ['Ada Okonkwo', 'Bo Lindqvist'];
(function fixture() {
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
                   'Lifetime Giving', 'Relationship Manager', 'Board Member?',
                   'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 60; i++) {
        const id = 'C' + i;
        for (const y of [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
            gift.push([id, new Date(Date.UTC(y, 5, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        cons.push([id, 'Donor ' + i, 'Individual', '', 1000 * i,
                   MANAGERS[i % MANAGERS.length], '', '', '', '', '', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    XLSX.writeFile(wb, UPLOAD);
})();

const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css',
                '.xlsx': 'application/octet-stream', '.pptx': 'application/octet-stream' };
// What reached the run monitor: the page is pointed at this server for it
// (?runmonitor=), on every case, so a production run that so much as loads
// the reporting script is seen doing it.
const monitor = { script: 0, events: 0, bench: [], published: 0 };
const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/run_monitor.js') monitor.script++;
    if (url === '/__monitor/benchmarks.json') {
        monitor.published++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ v: 1, minGroup: 10, groups: [] }));
    }
    if (url === '/__monitor/ingest') { monitor.events++; req.resume(); res.writeHead(204); return res.end(); }
    if (url === '/__monitor/ingest/benchmark') {
        let b = ''; req.on('data', c => b += c);
        req.on('end', () => { monitor.bench.push(b); res.writeHead(204); res.end(); });
        return;
    }
    const file = path.join(ROOT, url === '/' ? '/test-upload-local.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); return res.end('not here');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    res.end(fs.readFileSync(file));
});

// Say what is expected of THIS case, not of production in general. The
// expectations flip for the pilot, and a line reading "ok no Fundraising
// Expenses box" under the one brand that is supposed to have one is a green
// tick that tells the reader the opposite of what was asserted - in a test
// whose whole job is to be read by somebody checking production is untouched.
const says = (c, no, yes) => (c.pilot ? yes : no);

let pass = 0, fail = 0;
function check(name, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + name); }
    else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

// Every way in that is NOT the pilot, and the pilot itself for contrast.
const CASES = [
    //   template  the upload template offered, which asks for only the
    //             columns that run reads; managers  whether the run asks
    //             which relationship managers are current
    { q: 'brand=sw', who: 'Schultz & Williams', pilot: false, email: 'x@schultzwilliams.com', template: 'Analytics' },
    { q: 'brand=databasey', who: 'Databasey', pilot: false, email: 'x@anywhere.com', template: 'Analytics' },
    { q: 'brand=alford', who: 'Alford without the flag', pilot: false, email: 'x@alford.com', template: 'Analytics' },
    { q: 'brand=alford&clouddeck=1', who: 'Alford on the pilot', pilot: true, email: 'x@alford.com',
      template: 'Alford-Cloud', managers: true,
      folder: 'Alford', deck: { has: 'ContactInfo', lacks: 'BTT_MedianLifetimeValue_Label' } },
    // Hey Fundraiser! went second. Without the flag it must still be exactly
    // the production brand it was; with it, it gets every piece of the pilot,
    // not a subset - the flag is one switch, and half a pilot is a brand that
    // neither the old flow nor the new one fully handles.
    // Its deck reads Lifetime Giving but has no portfolio figure, so it gets
    // its own template and no managers step.
    { q: 'brand=hf', who: 'Hey Fundraiser! without the flag', pilot: false, email: 'x@anywhere.com', template: 'Analytics' },
    { q: 'brand=hf&clouddeck=1', who: 'Hey Fundraiser! on the pilot', pilot: true, email: 'x@anywhere.com',
      template: 'HF-Cloud', managers: false,
      folder: 'HF', deck: { has: 'BTT_MedianLifetimeValue_Label', lacks: 'ContactInfo' } },
];

async function run(c, port) {
    console.log('\n' + c.who + (c.pilot ? '  (the pilot)' : ''));
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    monitor.script = 0; monitor.events = 0; monitor.bench = []; monitor.published = 0;
    await page.goto('http://localhost:' + port + '/test-upload-local.html?' + c.q
                    + '&runmonitor=' + encodeURIComponent('http://localhost:' + port + '/__monitor'),
                    { waitUntil: 'load' });
    // A pilot run never submits, so its data file has to be read out of the
    // archive instead. Capture both, and keep the bytes of anything archived.
    await page.evaluate(() => {
        window.__submitted = null;
        window.__archived = [];
        const real = window.fetch.bind(window);
        window.fetch = async function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && /powerplatform\.com/.test(u)) {
                let parsed = null;
                try { parsed = JSON.parse(opts.body); } catch (e) { parsed = null; }
                if (parsed && parsed.file_content) {
                    window.__submitted = parsed;
                } else {
                    const h = opts.headers || {};
                    let b64 = null;
                    const body = opts.body;
                    const buf = body && body.arrayBuffer ? await body.arrayBuffer()
                              : body && body.byteLength != null ? body : null;
                    if (buf) {
                        const u8 = new Uint8Array(buf.buffer || buf);
                        let bin = '';
                        for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
                        b64 = btoa(bin);
                    }
                    window.__archived.push({
                        name: decodeURIComponent(h['x-original-filename'] || ''),
                        kind: h['x-archive-kind'] || 'upload',
                        folder: decodeURIComponent(h['x-archive-folder'] || ''),
                        b64: b64
                    });
                }
                return new Response('{"ok":1}', { status: 200 });
            }
            return real(url, opts);
        };
        window.alert = function () {};
    });

    const sector = await page.$('.category-btn-icon');
    if (sector) {
        await sector.click();
        await page.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 });
        await page.waitForTimeout(1000);
    }

    // The form, before anything is uploaded.
    check(says(c, 'no Fundraising Expenses box', 'the Fundraising Expenses box is there'),
        await page.evaluate(() => !!document.getElementById('mapper-fundraising-expenses')), c.pilot);
    check('no relationship-manager count box anywhere',
        await page.evaluate(() => !!document.getElementById('mapper-relationship-managers')), false);

    // The upload template offered, served from the repository rather than
    // GitHub Pages so the file checked is the one about to be published.
    const asked = [];
    await page.route('**/mapper-scripts/templates/*', route => {
        const name = decodeURIComponent(route.request().url().split('/').pop());
        asked.push(name);
        const f = path.join(ROOT, 'templates', name);
        return fs.existsSync(f) ? route.fulfill({ status: 200, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, body: '' });
    });
    const tplBtn = page.locator('button', { hasText: 'Download Template File' });
    if (await tplBtn.count()) {
        await Promise.all([page.waitForEvent('download'), tplBtn.first().click()]);
        check('offers the ' + c.template + ' upload template', asked, [c.template + '-Data-Upload-Template.xlsx']);
        const tf = path.join(ROOT, 'templates', c.template + '-Data-Upload-Template.xlsx');
        const th = fs.existsSync(tf) ? XLSX.utils.sheet_to_json(XLSX.readFile(tf).Sheets['Constituent Data'], { header: 1 })[0] : [];
        check('...which asks for only the columns this run reads',
            th.filter(h => h === 'Lifetime Giving' || h === 'Relationship Manager'),
            c.template === 'Alford-Cloud' ? ['Lifetime Giving', 'Relationship Manager']
                : c.template === 'HF-Cloud' ? ['Lifetime Giving'] : []);
    } else check('the template download button is there', false, true);

    await page.setInputFiles('#fileInput', UPLOAD);
    // Not a two-id selector: Playwright resolves that to the first match and
    // waits on it, which here is the step a production run never shows.
    await page.waitForFunction(() => {
        const shown = id => { const e = document.getElementById(id); return !!(e && e.offsetParent); };
        return shown('allDoneCard') || shown('managerSelectionSection');
    }, null, { timeout: 120000 });

    // The managers step, from a file that does carry the column.
    const mgr = !!c.managers;
    check(mgr ? 'the Relationship Managers step runs' : 'no Relationship Managers step',
        await page.isVisible('#managerSelectionSection'), mgr);
    const steps = await page.$$eval('#stepTracker .step-label', e => e.map(x => x.textContent));
    check(mgr ? 'named in the step tracker' : 'not named in the step tracker',
        steps.indexOf('Relationship Managers') >= 0, mgr);
    if (mgr) await page.click('#managerDoneBtn');
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 30000 });

    // ...and the data file the flow receives.
    await page.fill('#demo-client-name', 'Gating Test');
    await page.fill('#demo-email', c.email);
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    // The pilot's bar folds away once the files are ready, so whether it was
    // shown is noted as it happens rather than looked for afterwards.
    await page.evaluate(() => {
        window.__sawProgress = false;
        new MutationObserver(() => {
            if (document.getElementById('mapperCloudProgress')) window.__sawProgress = true;
        }).observe(document.body, { childList: true, subtree: true });
    });
    await page.click('#customSubmitBtn');

    // The pilot hands the files over on the page and posts nothing to the
    // analytics flow. Everyone else submits, exactly as they always have.
    let b64;
    if (c.pilot) {
        await page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 300000 });
        check('nothing reaches the analytics flow',
            await page.evaluate(() => window.__submitted), null);
        b64 = await page.evaluate(() => {
            const f = window.__archived.filter(a => / Data File\.xlsx$/.test(a.name));
            return f.length === 1 ? f[0].b64 : null;
        });
        check('the data file is archived, once', typeof b64, 'string');
    } else {
        await page.waitForFunction(() => window.__submitted !== null, null, { timeout: 300000 });
        b64 = await page.evaluate(() => window.__submitted.file_content);
    }

    const out = XLSX.read(Buffer.from(b64, 'base64'), { type: 'buffer' });
    const cols = XLSX.utils.sheet_to_json(out.Sheets['Constituent Data'], { header: 1 })[0];
    check(says(c, 'the data file ends where it always did',
                  'the data file carries the two pilot columns'), cols.slice(-3),
        c.pilot ? ['Deceased?', 'Lifetime Giving', 'Relationship Manager']
                : ['Mid-Level Giving Prospect', 'Planned Giving Prospect', 'Deceased?']);
    check(says(c, 'no pilot columns in the sheet', 'both pilot columns in the sheet'),
        cols.filter(h => h === 'Lifetime Giving' || h === 'Relationship Manager').length,
        c.pilot ? 2 : 0);

    // Where the upload is filed. A production run must not say, because the
    // analytics flow already makes the client/run folder and puts the upload
    // in it - a folder from here as well would stand a second, near-identical
    // run folder beside that one holding a duplicate.
    const folders = await page.evaluate(() => window.__archived.map(a => a.folder));
    check(says(c, 'the upload is filed where it always was',
                  'the upload is filed under the run'),
        folders.length > 0 && folders.every(f => (f !== '') === c.pilot), true);
    if (c.pilot) check('under analysis type, brand, client, run',
        new RegExp('^Analytics/' + c.folder + '/Gating Test/\\d{4}\\.\\d{2}\\.\\d{2} \\d{2}\\.\\d{2}/Uploaded Data$')
            .test(folders.filter(Boolean)[0] || ''), true);

    // A production run has nothing to hand over on the page; its files come
    // the way they always have.
    check(says(c, 'no download panel - the files come the way they always have',
                  'the files are handed over on the page'),
        await page.isVisible('#mapperFiles'), c.pilot);

    // While it works, a pilot run shows its steps and a progress bar with
    // the time left; a production run shows the one status line it always
    // has, and nothing of the other.
    check(says(c, 'no progress bar - the status line it always had',
                  'the progress bar, not the status line'),
        [await page.evaluate(() => window.__sawProgress), await page.$('#mapperSubmitStatus') !== null],
        c.pilot ? [true, false] : [false, true]);
    if (c.pilot) check('and the bar is gone once the files are ready',
        await page.$('#mapperCloudProgress'), null);

    // No logo is attached here, so every run logs a warning. A production run
    // opens the diagnostics panel for it, as it always has; a cloud run keeps
    // it shut and opens it only for a run that stopped.
    check(says(c, 'a warning opens the diagnostics panel, as it always has',
                  'a warning leaves the diagnostics panel shut'),
        await page.isVisible('#mapperDiagBox'), !c.pilot);

    // And the deck handed over is the brand's own. Two decks that both build
    // look alike from outside; each case names a shape only its brand's
    // template carries, and one only the other brand's does.
    if (c.pilot && c.deck) {
        const row = page.locator('#mapperFiles .mf-row', { hasText: '.pptx' });
        const [dl] = await Promise.all([page.waitForEvent('download'), row.locator('.mf-btn').click()]);
        const d = new Deck(new Uint8Array(fs.readFileSync(await dl.path())));
        const names = new Set();
        d.slideParts().forEach(p => d.shapeNames(p).forEach(n => names.add(n)));
        check('the deck is built on ' + c.folder + "'s own template",
            [names.has(c.deck.has), names.has(c.deck.lacks)], [true, false]);
    }

    // Run monitoring is the pilot's alone. A production run loads no
    // reporting script and sends nothing, even with a monitor named in its
    // address - it must submit exactly what it submitted before.
    await page.waitForTimeout(500);
    check(says(c, 'the run monitor is not loaded', 'the run monitor is loaded'),
        [monitor.script > 0, await page.evaluate(() => !!window.MapperRunMonitorQ)], [c.pilot, c.pilot]);
    check(says(c, 'nothing is sent to the run monitor', 'the run reports to the run monitor'),
        monitor.events > 0, c.pilot);
    // The benchmark record, the same: one from a pilot run that handed its
    // files over, none from production. And never the client's name or email.
    check(says(c, 'no benchmark record is sent', 'one benchmark record is sent'),
        monitor.bench.length, c.pilot ? 1 : 0);
    // The peer group for the comparison slide, the same: the published
    // percentiles are fetched once by a pilot run, and never by production.
    check(says(c, 'the benchmark percentiles are not fetched', 'the benchmark percentiles are fetched once'),
        monitor.published, c.pilot ? 1 : 0);
    if (c.pilot && monitor.bench.length) {
        const body = monitor.bench[0];
        check('...flagged a test, and with neither the client\'s name nor email in it',
            [JSON.parse(body).test, /gating test/i.test(body), body.indexOf(c.email) >= 0], [true, false, false]);
    }

    if (errors.length) { fail++; console.log('  FAIL page errors: ' + errors.join(' | ')); }
    await browser.close();
}

// The form embed. On a brand page the mapper runs inside the form's iframe,
// and sector-selection.js reloads that iframe with the sector chosen. mapper.js
// reads the pilot flag from its own address - the iframe's - so the flag has
// to be carried across, and only for the pilot. Until 20 Dec it was carried
// for nobody: the page offered the pilot's template and the run inside was a
// production run.
//
// The page is served at the brand's real address, because that is how
// sector-selection.js tells the brands apart, with nothing fetched from it.
const EMBEDS = [
    { url: 'https://getdatabasey.com/sw', who: 'Schultz & Williams', brand: 'sw', pilot: false },
    { url: 'https://getdatabasey.com/analytics?clouddeck=1', who: 'Databasey, flag in its address', brand: 'databasey', pilot: false },
    { url: 'https://getdatabasey.com/alfordanalytics', who: 'Alford without the flag', brand: 'alford', pilot: false },
    { url: 'https://getdatabasey.com/alfordanalytics?clouddeck=1', who: 'Alford on the pilot', brand: 'alford', pilot: true },
    { url: 'https://getdatabasey.com/heyfundraiser', who: 'Hey Fundraiser! without the flag', brand: 'hf', pilot: false },
    { url: 'https://getdatabasey.com/heyfundraiser?clouddeck=1', who: 'Hey Fundraiser! on the pilot', brand: 'hf', pilot: true },
];
const EMBED_PAGE = '<!DOCTYPE html><html><body>'
    + '<div class="category-container"><div class="category-row" id="row1"></div><div class="category-row" id="row2"></div></div>'
    + '<div id="selected-icon-anchor"></div><div id="form-container"><iframe id="ghl-form-iframe" src="about:blank"></iframe></div>'
    + '<script src="/sector-selection.js"></script></body></html>';

async function embed(e) {
    console.log('\n' + e.who + ', in the form embed' + (e.pilot ? '  (the pilot)' : ''));
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.hostname === 'getdatabasey.com' && u.pathname === '/sector-selection.js')
            return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(ROOT, 'sector-selection.js')) });
        if (route.request().url().split('?')[0] === e.url.split('?')[0])
            return route.fulfill({ contentType: 'text/html', body: EMBED_PAGE });
        return route.fulfill({ status: 204, body: '' });
    });
    await page.goto(e.url, { waitUntil: 'load' });
    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForFunction(() => document.getElementById('ghl-form-iframe').src !== 'about:blank', null, { timeout: 5000 });
    const q = new URL(await page.$eval('#ghl-form-iframe', f => f.src)).searchParams;
    check('the form is told the sector and the brand',
        [q.get('industry'), q.get('brand')], ['arts', e.brand]);
    check(says(e, 'the form is not put on the pilot', 'the form is put on the pilot'),
        q.get('clouddeck'), e.pilot ? '1' : null);
    check('and told nothing else', [...q.keys()],
        ['industrytype', 'industry', 'brand'].concat(e.pilot ? ['clouddeck'] : []));
    await browser.close();
}

(async () => {
    await new Promise(r => server.listen(0, r));
    const port = server.address().port;
    for (const c of CASES) await run(c, port);
    for (const e of EMBEDS) await embed(e);
    await new Promise(r => server.close(r));
    fs.rmSync(TMP, { recursive: true, force: true });
    console.log('\n%d checked, %d failing', pass + fail, fail);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
