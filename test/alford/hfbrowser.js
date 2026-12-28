/*
 * hfbrowser.js — run a client upload through the real mapper, as a person
 * would, and check the Hey Fundraiser! deck the page hands back.
 *
 *   node test/alford/hfbrowser.js [--keep <dir>]
 *
 * The upload is test/alford/fixtures/Synthetic Arts Center - Development Data
 * File.xlsx, which `node test/alford/hfdeck.js --write-upload <file>` writes.
 * It is synthetic: a seeded organisation, not a client.
 *
 * hfdeck.js builds the deck in Node, from rows it shapes itself the way the
 * mapper would. That cannot catch the mapper shaping them differently. This
 * goes the whole way: the page in a browser, the sector, the event and
 * spotlight steps answered card by card, no Relationship Managers step (HF's
 * deck has no portfolio figure), the form with a board size, fundraising expenses and a logo, and the files the
 * download panel hands over. Then:
 *
 *   - the mapper's own Data File must carry every event row the upload had,
 *     under the event and kind it was mapped to;
 *   - hfdeck.js checks the handed-over deck against figures it derives again
 *     from the upload's raw rows (`--deck`);
 *   - every file handed over must be a sound package.
 *
 * Buttons are clicked where a person clicks them - in the middle - and each
 * card is allowed to change before the next click. Both matter: the first
 * time this ran, the middle of each Sponsorship button was the word
 * "Sponsorship", which the page ignored, and the sponsorship revenue never
 * reached the deck.
 *
 * There is no maps service here, so the four map slides come out; that arm is
 * what hfdeck.js checks with --no-maps.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');

const UPLOAD = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');
const KEEP = process.argv.indexOf('--keep') >= 0 ? process.argv[process.argv.indexOf('--keep') + 1] : null;
const OUT = KEEP || fs.mkdtempSync(path.join(os.tmpdir(), 'hfbrowser-'));
fs.mkdirSync(OUT, { recursive: true });

// How the appeals are mapped - the same table hfdeck.js is given, so the two
// derive the same deck. Anything not listed is skipped.
const EVENTS = ['Annual Gala', 'Golf Tournament'];
const EVENT = { 'Gala Tickets': ['Annual Gala', 'Gift'], 'Gala Sponsorship': ['Annual Gala', 'Sponsorship'],
                'Golf Registration': ['Golf Tournament', 'Gift'], 'Golf Sponsorship': ['Golf Tournament', 'Sponsorship'] };
const SPOT = { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' };
const BOARD = 18, EXPENSES = 250000;

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + g); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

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

// A placeholder logo, drawn here so it cannot be mistaken for anyone's mark:
// a 64x32 blue PNG, built by hand rather than pulled from a template.
function placeholderLogo() {
    const zlib = require('zlib');
    const w = 64, h = 32, raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([42, 111, 151], y * (w * 3 + 1) + 1 + x * 3);
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    const file = path.join(OUT, 'placeholder logo.png');
    fs.writeFileSync(file, png);
    return file;
}

async function run(port) {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, acceptDownloads: true });
    const hang = require('./lib/hangwatch').watch(page, 'hfbrowser HF pilot');
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://localhost:' + port + '/test-upload-local.html?brand=hf&clouddeck=1', { waitUntil: 'load' });
    // Catch the archive posts, so the mapper's own Data File can be read.
    await page.evaluate(() => {
        window.alert = () => {};
        window.__archived = []; window.__submitted = null;
        const real = window.fetch.bind(window);
        window.fetch = async function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && !/^http:\/\/localhost/.test(u)) {
                const h = opts.headers || {};
                if (!h['x-original-filename']) { window.__submitted = u; return new Response('{}', { status: 200 }); }
                const body = opts.body;
                const buf = body && body.arrayBuffer ? await body.arrayBuffer() : body && body.byteLength != null ? body : null;
                let b64 = null;
                if (buf) { const u8 = new Uint8Array(buf.buffer || buf); let bin = ''; for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]); b64 = btoa(bin); }
                window.__archived.push({ name: decodeURIComponent(h['x-original-filename']), b64 });
                return new Response('{"ok":1}', { status: 200 });
            }
            return real(url, opts);
        };
    });

    console.log('\nthe mapping steps');
    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForSelector('#fileInput', { state: 'attached' });
    await page.setInputFiles('#fileInput', UPLOAD);
    await hang.wait('#categoryInput', { state: 'visible', timeout: 60000 }, 'the event step after upload');
    for (const e of EVENTS) { await page.fill('#categoryInput', e); await page.click('#addCategoryBtn'); }
    await page.click('#startMappingBtn');

    // One card at a time: read it, click the answer in the middle of its
    // button, and wait for the card to change before reading the next.
    const answered = {};
    const card = () => page.evaluate(() => {
        const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
        return b.length ? { appeal: b[0].getAttribute('data-appeal'), type: b[0].getAttribute('data-mapping-type'),
                            options: b.map(x => x.getAttribute('data-category')) } : null;
    });
    for (let guard = 0; guard < 100; guard++) {
        if (await page.isVisible('#managerSelectionSection') || await page.isVisible('#allDoneCard')) break;
        const c = await card();
        if (!c) {
            const next = await page.$('#completionNextButton:visible, #startConstituentMappingBtn:visible, button.continue-btn:visible');
            if (!next) break;
            await next.click();
            await page.waitForTimeout(400);
            continue;
        }
        let want = 'Skip';
        if (c.type === 'event' && EVENT[c.appeal]) want = 'e' + EVENTS.indexOf(EVENT[c.appeal][0]) + ':' + EVENT[c.appeal][1];
        if (c.type === 'spotlight' && SPOT[c.appeal]) want = SPOT[c.appeal];
        if (c.type === 'constituent') want = c.options.indexOf(c.appeal) >= 0 ? c.appeal : c.options[0];
        if (c.type === 'gifttype') want = c.options.find(o => /cash/i.test(o)) || 'Skip';
        const key = c.type + ':' + c.appeal;
        if (answered[key]) { check('the ' + c.type + ' card for "' + c.appeal + '" moves on when answered', 'stuck', 'moved on'); break; }
        answered[key] = want;
        await page.click(`.category-btn[data-appeal="${c.appeal}"][data-category="${want}"][data-mapping-type="${c.type}"]`);
        await page.waitForFunction(k => {
            const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
            return !b.length || (b[0].getAttribute('data-mapping-type') + ':' + b[0].getAttribute('data-appeal')) !== k;
        }, key, { timeout: 5000 }).catch(() => {});
    }
    const appeals = Object.keys(answered).filter(k => /^event:/.test(k)).length;
    check('every appeal was put to the event step', appeals, 9);

    // HF's deck has no portfolio figure, so the run never asks about managers -
    // even though this upload names some in a Relationship Manager column.
    check('no Relationship Managers step', await page.isVisible('#managerSelectionSection'), false);
    if (await page.isVisible('#managerSelectionSection')) await page.click('#managerDoneBtn');
    await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 30000 });
    await page.fill('#demo-client-name', 'Synthetic Arts Center');
    await page.fill('#demo-email', 'mary@heyfundraiser.com');
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#demo-board-members', String(BOARD));
    await page.fill('#mapper-fundraising-expenses', String(EXPENSES));
    await page.setInputFiles('#mapper-logo', placeholderLogo());
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    await page.click('#customSubmitBtn');
    await page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 400000 });

    console.log('\nwhat the page hands over');
    const names = await page.$$eval('#mapperFiles .mf-name', e => e.map(x => x.textContent));
    check('a deck and two workbooks', names.map(n => n.replace('Synthetic Arts Center ', '')).sort(),
        ['Analytics.pptx', 'Interactive Modeling.xlsx', 'Money Map.xlsx']);
    check('called what Hey Fundraiser! calls them', await page.$$eval('#mapperFiles .mf-row', e => e.map(x => /Money Map|prospect/i.exec(x.textContent)).filter(Boolean).map(m => m[0])), ['Money Map']);
    for (let i = 0; i < names.length; i++) {
        const [dl] = await Promise.all([page.waitForEvent('download'),
            page.locator('#mapperFiles .mf-row').nth(i).locator('.mf-btn').click()]);
        await dl.saveAs(path.join(OUT, names[i]));
    }
    // Mary's videos sit under the files, each a link out in a new tab, once they
    // have links; until then the section is not drawn, heading and all
    const videos = await page.$$eval('#mapperFiles .mf-video a', e => e.map(a =>
        [a.textContent, a.getAttribute('href'), a.target]));
    const linked = [...fs.readFileSync(path.join(ROOT, 'mapper.js'), 'utf8').split('var HF_VIDEOS = [')[1].split('];')[0]
        .matchAll(/label: '([^']+)', url: '([^']*)'/g)].filter(m => m[2]).map(m => [m[1], m[2], '_blank']);
    // Duke's rule for every brand, December 2026: the warning that the files go with the
    // page stays, as a small gray line under the list and never a yellow box.
    // The rule the mapper's own shell puts on this card, which the test page's lacks.
    await page.addStyleTag({ content: '#mapper-container .completion-card p{font-size:1.2em;color:#666;}' });
    check('that rule reaches the panel', await page.$eval('#mapperFiles .mf-keep', e => e.matches('#mapper-container .completion-card p')), true);
    check('"Built in" keeps its own size and gray', await page.$eval('#mapperFiles .mf-sub', e => {
        const s = getComputedStyle(e); return [s.fontSize, s.color];
    }), ['13.5px', 'rgb(107, 114, 128)']);
    check('the "only on this page" note is a small gray line', await page.$eval('#mapperFiles .mf-keep', e => {
        const s = getComputedStyle(e);
        return [/only on this page/.test(e.textContent), s.fontSize, s.color, s.backgroundColor];
    }), [true, '12.5px', 'rgb(107, 114, 128)', 'rgba(0, 0, 0, 0)']);
    check('the walkthrough videos that have a link are shown', videos, linked);
    check('and with none, no section at all', await page.$$eval('#mapperFiles .mf-videos', e => e.length), linked.length ? 1 : 0);
    check('no placeholder reaches a client', videos.filter(v => !/^https:\/\//.test(v[1]) || /example\.com/.test(v[1])), []);
    await page.locator('#mapperFiles').screenshot({ path: path.join(OUT, 'panel.png') });
    check('nothing went to the analytics flow', await page.evaluate(() => window.__submitted), null);
    const dataFile = await page.evaluate(() => {
        const f = window.__archived.filter(a => / Data File\.xlsx$/.test(a.name) && !/ - /.test(a.name));
        return f.length === 1 ? f[0].b64 : null;
    });
    check('the mapper\'s Data File is archived', typeof dataFile, 'string');
    if (errors.length) { fail++; console.log('  FAIL page errors: ' + errors.join(' | ')); }
    await browser.close();
    return { names, dataFile };
}

(async () => {
    await new Promise(r => server.listen(0, r));
    const { names, dataFile } = await run(server.address().port);
    await new Promise(r => server.close(r));

    // Every event row the upload had, under the event and kind it was mapped
    // to. Counted from the upload, not from anything the page computed.
    console.log('\nthe mapper\'s Data File');
    const up = XLSX.utils.sheet_to_json(XLSX.readFile(UPLOAD).Sheets['Gift Data']);
    const want = {};
    up.forEach(r => { const m = EVENT[r['Gift Appeal']]; if (m) want[m.join(' | ')] = (want[m.join(' | ')] || 0) + 1; });
    const got = {};
    if (dataFile) {
        const g = XLSX.utils.sheet_to_json(XLSX.read(Buffer.from(dataFile, 'base64'), { type: 'buffer' }).Sheets['Gift Data']);
        g.forEach(r => { if (r['Event']) { const k = r['Event'] + ' | ' + r['Event Revenue Type']; got[k] = (got[k] || 0) + 1; } });
    }
    const order = o => Object.keys(o).sort().map(k => k + ': ' + o[k]);
    check('every event row, under its event and kind', order(got), order(want));

    console.log('\npackages');
    names.forEach(n => {
        const out = execFileSync('node', [path.join(__dirname, 'packagecheck.js'), path.join(OUT, n)], { encoding: 'utf8' });
        check(n + ' is a sound package', /package is sound/.test(out), true);
    });

    // The deck itself, against figures derived again from the upload.
    console.log('\nthe deck, checked by hfdeck.js against the upload');
    const deck = path.join(OUT, names.find(n => /\.pptx$/.test(n)));
    const hfArgs = [path.join(__dirname, 'hfdeck.js'), UPLOAD, '--deck', deck, '--no-maps',
                    '--board', String(BOARD), '--expenses', String(EXPENSES)];
    Object.keys(EVENT).forEach(a => hfArgs.push('--event', a + '=' + EVENT[a].join(':')));
    Object.keys(SPOT).forEach(a => hfArgs.push('--spotlight', a + '=' + SPOT[a]));
    let out, ok = true;
    try { out = execFileSync('node', hfArgs, { encoding: 'utf8' }); }
    catch (e) { out = e.stdout; ok = false; }
    out.split('\n').filter(l => /FAIL|checked,|^\s+(deck|derived) /.test(l)).forEach(l => console.log('    ' + l.trim()));
    check('hfdeck.js finds nothing wrong with it', ok, true);

    console.log('\nfiles in %s', OUT);
    console.log('%d checked, %d failing', pass + fail, fail);
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
