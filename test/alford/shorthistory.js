/*
 * shorthistory.js - how much gift history a run asks for, in a real browser.
 *
 *   node test/alford/shorthistory.js
 *
 * Production asks for six years of gifts at upload and refuses anything
 * shorter. That came over from the Power Automate days, when the macro's deck
 * always drew a fixed window. A cloud deck starts at the client's first year
 * and draws fewer bars for a short history, so six is not its rule. It asks
 * for three fiscal years that have ended (CLOUD_MIN_FULL_FY in mapper.js):
 * retention needs two, and the decks still draw an empty third year in their
 * three-year comparisons at two. When that is fixed and the setting drops to
 * two, the cases below move down a year with it.
 *
 * The fiscal year start month sits above the upload, and most people choose
 * it first: then a cloud run counts full fiscal years at upload and turns a
 * short file away before the mapping steps. Nothing makes them choose it
 * first, so the count is made again at submit, which also catches a month
 * changed after the upload.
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
const TWO = upload('two years.xlsx', 2);
const THREE = upload('three years.xlsx', 3);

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
            console.log('\n' + b.who + ' in production, three years of gifts');
            let r = await load(browser, base, b.q, THREE);
            check('refused at upload, as it always was', r.state, 'rejected');
            check('...for want of six years',
                /at least 6 years of history/.test(await r.page.textContent('#uploadBox')), true);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, three full fiscal years (' + fy(LAST - 2) + ' to ' + fy(LAST) + ')');
            r = await load(browser, base, b.q + '&clouddeck=1', THREE);
            check('the upload is taken', r.state, 'ready');
            await submit(r.page, b.email);
            await r.page.waitForSelector('#mapperFiles', { state: 'visible', timeout: 300000 });
            check('the run finishes and hands over its files', await r.page.isVisible('#mapperFiles'), true);
            check('with nothing said against the history', await shownError(r.page), '');
            check('no page errors', r.page.__errors, []);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, two full fiscal years (' + fy(LAST - 1) + ', ' + fy(LAST) + ')');
            r = await load(browser, base, b.q + '&clouddeck=1', TWO);
            check('the upload is taken - the count waits for the fiscal year', r.state, 'ready');
            await submit(r.page, b.email);
            await r.page.waitForTimeout(1500);
            check('the run is stopped, saying what it found and what it needs', await shownError(r.page),
                'This file has two full fiscal years of gifts, ' + fy(LAST - 1) + ' to ' + fy(LAST)
                + '. The analytics need at least three full fiscal years, ' + fy(LAST - 2) + ' to ' + fy(LAST)
                + '. Please upload a file with more history.');
            check('nothing is sent or archived', await r.page.evaluate(() => window.__posted), 0);
            check('no files are built', await r.page.isVisible('#mapperFiles'), false);
            check('the button can be pressed again', await r.page.isEnabled('#customSubmitBtn'), true);
            await r.page.close();

            const twoYears = 'This file has two full fiscal years of gifts, ' + fy(LAST - 1) + ' to ' + fy(LAST)
                + '. The analytics need at least three full fiscal years, ' + fy(LAST - 2) + ' to ' + fy(LAST)
                + '. Please upload a file with more history.';
            console.log('\n' + b.who + ' on the pilot, the month chosen first, two full fiscal years');
            r = await load(browser, base, b.q + '&clouddeck=1', TWO, 'July');
            check('turned away at upload, before the mapping steps', r.state, 'rejected');
            check('...in the same words as at submit',
                (await r.page.textContent('#uploadBox')).indexOf(twoYears) >= 0, true);
            check('no page errors', r.page.__errors, []);
            await r.page.close();

            console.log('\n' + b.who + ' on the pilot, the month chosen first, three full fiscal years');
            r = await load(browser, base, b.q + '&clouddeck=1', THREE, 'July');
            check('the upload is taken', r.state, 'ready');
            await r.page.close();

            console.log('\n' + b.who + ' in production, the month chosen first, three years of gifts');
            r = await load(browser, base, b.q, THREE, 'July');
            check('refused for want of six years, and nothing more',
                (await r.page.$$eval('#uploadBox li', e => e.map(x => x.textContent))).map(t => /at least 6 years/.test(t)), [true]);
            await r.page.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
    console.log('\n' + pass + ' checked, ' + fail + ' failing');
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
