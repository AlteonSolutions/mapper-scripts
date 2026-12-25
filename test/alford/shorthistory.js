/*
 * shorthistory.js - how much gift history a run asks for, in a real browser.
 *
 *   node test/alford/shorthistory.js
 *
 * Production asks for six years of gifts at upload and refuses anything
 * shorter. That came over from the Power Automate days, when the macro's deck
 * always drew a fixed window. A cloud deck starts at the client's first year
 * and draws fewer bars for a short history, so six is not its rule. It asks
 * for two fiscal years that have ended (CLOUD_MIN_FULL_FY in mapper.js),
 * because retention compares one year's donors with the year before's. It
 * held at three until both decks were clean at two (firstyear.js).
 *
 * The fiscal year start month sits above the upload, and most people choose
 * it first: then a cloud run counts full fiscal years at upload and turns a
 * short file away before the mapping steps. Nothing makes them choose it
 * first, so the count is made again at submit, which also catches a month
 * changed after the upload.
 *
 * A file turned away at upload, for too little history or a missing sheet,
 * is done with: the "Still working" note that a read shows after five
 * seconds must not follow it (it did, under the list of what to fix, until
 * 25 Dec 2026).
 *
 * The files are written relative to today, so the fiscal years they cover
 * stay the same distance from the present whenever this runs.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { chromium } = require('playwright');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shorthistory-'));

// July fiscal years, as the runs below enter them: FY y runs July y-1 to June y.
const now = new Date();
const currentFY = now.getUTCMonth() + 1 >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
const LAST = currentFY - 1;                         // the last full fiscal year
const fy = y => 'FY' + String(y).slice(-2);

// A gift in the middle of fiscal year y, and one in the year still running,
// which a cloud run leaves out of its count and its figures.
function upload(name, fullYears) {
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
                   'Lifetime Giving', 'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    for (let i = 1; i <= 40; i++) {
        const id = 'C' + i;
        for (let y = LAST - fullYears + 1; y <= LAST; y++) {
            // Most donors give every year; a few lapse, so retention has something to say.
            if (y > LAST - fullYears + 1 && i % 7 === 0) continue;
            gift.push([id, new Date(Date.UTC(y - 1, 11, 15)), 100 + (i * 37) % 900, '', 'Cash']);
        }
        gift.push([id, new Date(Date.UTC(currentFY - 1, 6, 10 + (i % 10))), 50, '', 'Cash']);
        cons.push([id, 'Donor ' + i, 'Individual', '', 500 * i, '', '', '', '', '', '']);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(gift), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cons), 'Constituent Data');
    const f = path.join(TMP, name);
    XLSX.writeFile(wb, f);
    return f;
}
const ONE = upload('one year.xlsx', 1);
// A workbook with no Gift Data sheet, which the read turns away by itself.
const NO_GIFTS = (() => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Constituent ID'], ['C1']]), 'Constituent Data');
    const f = path.join(TMP, 'no gift sheet.xlsx');
    XLSX.writeFile(wb, f);
    return f;
})();
const TWO = upload('two years.xlsx', 2);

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

// Loads a brand, picks a sector, uploads; resolves to 'rejected' when the
// upload box refused the file, or 'ready' at the all-done card.
async function load(browser, base, q, file, month) {
    const page = await browser.newPage();
    page.__errors = [];
    page.on('pageerror', e => page.__errors.push(e.message));
    await page.goto(base + '/test-upload-local.html?' + q, { waitUntil: 'load' });
    await page.evaluate(() => {
        window.__posted = 0;
        const real = window.fetch.bind(window);
        window.fetch = function (url, opts) {
            const u = String(url && url.url ? url.url : url);
            if (opts && opts.method === 'POST' && /powerplatform\.com/.test(u)) {
                window.__posted++;
                return Promise.resolve(new Response('{"no flow":1}', { status: 503 }));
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
    // Most people choose the fiscal year start month first: it sits above
    // the upload. Then a cloud run can count full fiscal years at upload.
    // Picked in the mapper's own month list, as a person does; the test
    // page's panel only reaches the mapper's fields at the end of a run.
    if (month) {
        await page.click('#mapper-fy-display');
        await page.click('#mapper-fy-options .mp-opt[data-v="' + month + '"]');
    }
    await page.setInputFiles('#fileInput', file);
    await page.waitForFunction(() => {
        const shown = id => { const e = document.getElementById(id); return !!(e && e.offsetParent); };
        return shown('allDoneCard') || shown('managerSelectionSection')
            || /Please fix the following/.test((document.getElementById('uploadBox') || {}).textContent || '');
    }, null, { timeout: 120000 });
    if (await page.isVisible('#managerSelectionSection')) {
        await page.click('#managerDoneBtn');
        await page.waitForSelector('#allDoneCard', { state: 'visible', timeout: 20000 });
    }
    const state = await page.isVisible('#allDoneCard') ? 'ready' : 'rejected';
    return { page, state };
}

async function submit(page, email) {
    await page.fill('#demo-client-name', 'Short History');
    await page.fill('#demo-email', email);
    await page.selectOption('#demo-fy-month', 'July');
    await page.fill('#demo-threshold', '10000');
    await page.fill('#mapper-first-name', 'Mary');
    await page.fill('#mapper-last-name', 'Petersen');
    await page.click('#customSubmitBtn');
}

// "Still working - a large file can take a minute or two..." appears five
// seconds into a read (SLOW_READ_MS). Under a file that has been turned away
// it told the client to wait instead of fixing the file.
const slowNoteShown = page => page.evaluate(() => {
    const n = document.getElementById('mapperSlowNote');
    return !!(n && n.style.display !== 'none' && n.offsetParent);
});

const shownError = page => page.evaluate(() => {
    const e = document.getElementById('allDoneError');
    return e && e.style.display !== 'none' ? e.textContent : '';
});

(async () => {
    await new Promise(r => server.listen(0, r));
    const base = 'http://localhost:' + server.address().port;
    const browser = await chromium.launch();
    try {
        for (const b of [{ q: 'brand=alford', who: 'Alford', email: 'mary@alford.com' },
                         { q: 'brand=hf', who: 'Hey Fundraiser!', email: 'mary@heyfundraiser.com' }]) {
            console.log('\n' + b.who + ' in production, two years of gifts');
            let r = await load(browser, base, b.q, TWO);
            check('refused at upload, as it always was', r.state, 'rejected');
            check('...for want of six years',
                /at least 6 years of history/.test(await r.page.textContent('#uploadBox')), true);
            await r.page.waitForTimeout(6500);
            check('and no "Still working" note under what to fix, six seconds on', await slowNoteShown(r.page), false);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, two full fiscal years (' + fy(LAST - 1) + ', ' + fy(LAST) + ')');
            r = await load(browser, base, b.q + '&clouddeck=1', TWO);
            check('the upload is taken', r.state, 'ready');
            await submit(r.page, b.email);
            await r.page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 300000 });
            check('the run finishes and hands over its files', await r.page.isVisible('#mapperFiles'), true);
            check('with nothing said against the history', await shownError(r.page), '');
            check('no page errors', r.page.__errors, []);
            await r.page.close();

            const oneYear = 'This file has one full fiscal year of gifts, ' + fy(LAST)
                + '. The analytics need at least two full fiscal years, ' + fy(LAST - 1) + ' to ' + fy(LAST)
                + '. Please upload a file with more history.';
            console.log('\n' + b.who + ' on the pilot, one full fiscal year (' + fy(LAST) + ')');
            r = await load(browser, base, b.q + '&clouddeck=1', ONE);
            check('the upload is taken - the count waits for the fiscal year', r.state, 'ready');
            await submit(r.page, b.email);
            await r.page.waitForTimeout(1500);
            check('the run is stopped, saying what it found and what it needs', await shownError(r.page), oneYear);
            check('nothing is sent or archived', await r.page.evaluate(() => window.__posted), 0);
            check('no files are built', await r.page.isVisible('#mapperFiles'), false);
            check('the button can be pressed again', await r.page.isEnabled('#customSubmitBtn'), true);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, the month chosen first, one full fiscal year');
            r = await load(browser, base, b.q + '&clouddeck=1', ONE, 'July');
            check('turned away at upload, before the mapping steps', r.state, 'rejected');
            check('...in the same words as at submit',
                (await r.page.textContent('#uploadBox')).indexOf(oneYear) >= 0, true);
            check('no page errors', r.page.__errors, []);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, the month chosen first, two full fiscal years');
            r = await load(browser, base, b.q + '&clouddeck=1', TWO, 'July');
            check('the upload is taken', r.state, 'ready');
            await r.page.close();

            console.log('\n' + b.who + ' in production, the month chosen first, two years of gifts');
            r = await load(browser, base, b.q, TWO, 'July');
            check('refused for want of six years, and nothing more',
                (await r.page.$$eval('#uploadBox li', e => e.map(x => x.textContent))).map(t => /at least 6 years/.test(t)), [true]);
            await r.page.close();
        }

        console.log('\nA workbook with no Gift Data sheet');
        {
            const page = await browser.newPage();
            await page.goto(base + '/test-upload-local.html?brand=alford&clouddeck=1', { waitUntil: 'load' });
            await page.evaluate(() => { window.__alerts = []; window.alert = m => window.__alerts.push(String(m)); });
            const sector = await page.$('.category-btn-icon');
            if (sector) { await sector.click(); await page.waitForSelector('#fileInput', { state: 'attached', timeout: 20000 }); }
            await page.setInputFiles('#fileInput', NO_GIFTS);
            await page.waitForFunction(() => window.__alerts.length > 0, null, { timeout: 30000 });
            check('is turned away', await page.evaluate(() => window.__alerts), ['Error: No Gift Data sheet found!']);
            await page.waitForTimeout(6500);
            check('and no "Still working" note follows, six seconds on', await slowNoteShown(page), false);
            await page.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
    console.log('\n' + pass + ' checked, ' + fail + ' failing');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
