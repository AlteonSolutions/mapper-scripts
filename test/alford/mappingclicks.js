/*
 * mappingclicks.js — the mapping steps, clicked impatiently, in the real page.
 *
 *   node test/alford/mappingclicks.js
 *
 * Two faults in shared code, both found driving the synthetic HF upload
 * through the page on 20 Dec:
 *
 *   - A quick double-click on a mapping answer skipped the next card. Each
 *     click scheduled its own move on, so two clicks inside the half-second
 *     delay moved two cards, and the appeal between was never shown and
 *     mapped to nothing. Every card of the event, spotlight, constituent-type
 *     and gift-type steps is answered with a double-click, and every one must
 *     still be put to its step and mapped. (Pledge status and appeal category
 *     carry the same guard but run only on SW's analysis types, which this
 *     upload does not reach.)
 *
 *   - When the sector arrived after the upload, the spotlight step ran but
 *     the step tracker, built at upload, never listed it. The local test
 *     page records the sector only once its selection animation ends, so
 *     uploading at once reproduces that.
 *
 * Run for a production brand and for the pilot, because both faults were in
 * code every brand runs. The upload is the synthetic fixture hfbrowser.js
 * uses; nothing here is a client's.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');

const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const FIXTURE = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');

// The fixture's constituent and gift types are all ones the mapper already
// knows, so those two steps would never show a card. A copy with some of each
// renamed the way client databases spell them gives each step several cards.
const UPLOAD = (function () {
    const wb = XLSX.readFile(FIXTURE, { cellDates: true });
    const CONS = { 'Individual': 'Indiv', 'Family Foundation': 'Fam Fdn', 'Corporation': 'Corp', 'Organization': 'Org' };
    const cons = XLSX.utils.sheet_to_json(wb.Sheets['Constituent Data'], { header: 1 });
    cons.forEach((r, i) => { if (i && CONS[r[2]]) r[2] = CONS[r[2]]; });
    const gift = XLSX.utils.sheet_to_json(wb.Sheets['Gift Data'], { header: 1 });
    const GT = ['Check', 'Credit Card', 'Stock', 'Cash'];
    gift.forEach((r, i) => { if (i) r[4] = GT[i % GT.length]; });
    wb.Sheets['Constituent Data'] = XLSX.utils.aoa_to_sheet(cons);
    wb.Sheets['Gift Data'] = XLSX.utils.aoa_to_sheet(gift);
    const f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'mappingclicks-')), 'Mapping Clicks - Development Data File.xlsx');
    XLSX.writeFile(wb, f);
    return f;
})();
const RUNS = [
    { name: 'Databasey, production', query: 'brand=databasey' },
    { name: 'Hey Fundraiser!, pilot', query: 'brand=hf&clouddeck=1' },
];

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + g); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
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

// The visible answer buttons of the card on screen, or null between steps.
async function card(page) {
    return page.evaluate(() => {
        const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
        return b.length ? { appeal: b[0].getAttribute('data-appeal'), type: b[0].getAttribute('data-mapping-type'),
                            options: b.map(x => x.getAttribute('data-category')) } : null;
    });
}

// Answer every card of one step with a double-click, until its completion
// card shows. Returns the appeals it was shown, in order.
async function doubleClickThrough(page, type, done) {
    const seen = [];
    for (let guard = 0; guard < 200; guard++) {
        if (await page.isVisible(done)) break;
        const c = await card(page);
        if (!c || c.type !== type) { await page.waitForTimeout(100); continue; }
        if (seen[seen.length - 1] === c.appeal) { await page.waitForTimeout(100); continue; }
        seen.push(c.appeal);
        const want = c.options.indexOf('Skip') >= 0 ? 'Skip' : c.options[0];
        await page.dblclick(`.category-btn[data-appeal="${c.appeal}"][data-category="${want}"][data-mapping-type="${type}"]`);
        await page.waitForFunction(([k, d]) => {
            if (document.querySelector(d) && document.querySelector(d).offsetParent) return true;
            const b = [...document.querySelectorAll('.category-btn')].filter(x => x.offsetParent && x.getAttribute('data-mapping-type'));
            return !b.length || b[0].getAttribute('data-appeal') !== k;
        }, [c.appeal, done], { timeout: 5000 }).catch(() => {});
        // Long enough for a second advance, had the double-click scheduled one.
        await page.waitForTimeout(600);
    }
    return seen;
}

async function run(port, browser, r) {
    console.log('\n' + r.name);
    const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
    const hang = require('./lib/hangwatch').watch(page, 'mappingclicks ' + r.name);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://localhost:' + port + '/test-upload-local.html?' + r.query, { waitUntil: 'load' });
    await page.evaluate(() => { window.alert = () => {}; });

    // Upload at once, before the page has recorded the sector.
    await page.click('.category-btn-icon >> text=Arts & Culture');
    await page.waitForSelector('#fileInput', { state: 'attached' });
    await page.setInputFiles('#fileInput', UPLOAD);
    await hang.wait('#categoryInput', { state: 'visible', timeout: 60000 }, 'the event step after upload');
    check('the sector was not known at upload: no spotlight step yet',
          (await page.$$eval('#stepTracker .step-label', e => e.map(x => x.textContent))).indexOf('Spotlight Mapping'), -1);
    await page.fill('#categoryInput', 'Annual Gala');
    await page.click('#addCategoryBtn');
    await page.click('#startMappingBtn');

    const labels = await page.$$eval('#stepTracker .step-label', e => e.map(x => x.textContent));
    check('the step tracker lists the spotlight step once it is known', labels.indexOf('Spotlight Mapping') >= 0, true);

    const total = await page.evaluate(() => +((document.querySelector('.appeal-label') || {}).textContent || '').replace(/.* of /, ''));
    const events = await doubleClickThrough(page, 'event', '#completionCard');
    check('every appeal was put to the event step', events.length, total);
    check('and every one was mapped', await page.textContent('#progressText'), total + ' of ' + total + ' appeals mapped');

    await page.click('#completionNextButton');
    await page.waitForSelector('#spotlightMappingSection', { state: 'visible' });
    check('the tracker marks the spotlight step as the current one',
          await page.$eval('#stepTracker .step-item.active .step-label', e => e.textContent), 'Spotlight Mapping');
    const spots = await doubleClickThrough(page, 'spotlight', '#spotlightCompletionCard');
    check('every appeal was put to the spotlight step', spots.length, total);
    check('and every one was mapped', await page.textContent('#spotlightProgressText'), total + ' of ' + total + ' mapped');

    // The constituent-type and gift-type steps carry the same guard, and every
    // brand runs them, so they are double-clicked through as well.
    await page.click('#startConstituentMappingBtn');
    await page.waitForSelector('#constituentMappingSection', { state: 'visible' });
    for (const [type, done, progress, what] of [
        ['constituent', '#constituentCompletionCard', '#constituentProgressText', 'constituent type'],
        ['gifttype', '#giftTypeCompletionCard', '#giftTypeProgressText', 'gift type']]) {
        if (type === 'gifttype') {
            await page.click('#startGiftTypeMappingBtn');
            await page.waitForSelector('#giftTypeMappingSection', { state: 'visible' });
        }
        const shown = await doubleClickThrough(page, type, done);
        const m = /(\d+) of (\d+)/.exec(await page.textContent(progress)) || [];
        check('every ' + what + ' was put to the step', shown.length, +m[2]);
        check('and every one was mapped', [+m[1], +m[2] >= 3], [+m[2], true]);
    }

    check('no page errors', errors, []);
    await page.close();
}

(async () => {
    await new Promise(r => server.listen(0, r));
    const browser = await chromium.launch();
    try {
        for (const r of RUNS) await run(server.address().port, browser, r);
    } finally {
        await browser.close();
        server.close();
    }
    console.log('\n' + pass + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
