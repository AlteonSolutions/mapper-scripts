/*
 * hangwatch.js — when a browser test's wait runs out, say what the page was
 * doing instead of only that it timed out.
 *
 *   const hang = require('./lib/hangwatch').watch(page, 'HF pilot');
 *   await hang.wait('#categoryInput', { state: 'visible', timeout: 60000 }, 'the event step after upload');
 *
 * Written for a hang seen twice on CI in December 2026 and never here: on the
 * Hey Fundraiser! pilot the event step did not appear after the upload, in
 * mappingclicks.js and in hfbrowser.js, and all either said was "Timeout
 * 60000ms exceeded". On a timeout this prints the page's visible text, which
 * of the mapper's landmarks are showing, the requests still waiting for an
 * answer and the ones that failed, the last console lines and page errors,
 * and the SheetJS the page has; it saves a screenshot and the page's HTML to
 * HANG_DIR (CI keeps that folder as an artifact) and then fails as before.
 *
 * Lives in lib/ so suite.js --check does not take it for a test.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function watch(page, name) {
    const t0 = Date.now();
    const consoleLines = [], errors = [], failed = [];
    const inflight = new Map();
    const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
    page.on('console', m => { consoleLines.push(stamp() + ' ' + m.type() + ': ' + m.text()); if (consoleLines.length > 80) consoleLines.shift(); });
    page.on('pageerror', e => errors.push(stamp() + ' ' + e.message));
    page.on('request', r => inflight.set(r, Date.now()));
    page.on('requestfinished', r => inflight.delete(r));
    page.on('requestfailed', r => {
        inflight.delete(r);
        failed.push(stamp() + ' ' + r.method() + ' ' + r.url().slice(0, 160) + ' - ' + ((r.failure() || {}).errorText || '?'));
    });

    async function dump(what, err) {
        const out = [];
        const say = s => out.push(s);
        say('\n======== HANG: ' + name + ' - waited for ' + what + ' ========');
        say('after ' + stamp() + ' on the page; ' + (err ? err.message.split('\n')[0] : ''));
        let state = null;
        try {
            state = await page.evaluate(() => {
                const shown = el => !!(el && (el.offsetParent || el.getClientRects().length));
                const ids = ['fileInput', 'categoryInput', 'addCategoryBtn', 'startMappingBtn', 'allDoneCard', 'customSubmitBtn',
                             'stepTracker', 'mapperCloudProgress', 'mapperSubmitStatus', 'mapperFiles'];
                return {
                    url: location.href,
                    readyState: document.readyState,
                    xlsx: typeof XLSX === 'undefined' ? 'not loaded' : (XLSX.version || 'loaded, no version'),
                    landmarks: ids.map(id => {
                        const el = document.getElementById(id);
                        return id + ': ' + (!el ? 'absent' : shown(el) ? 'showing' : 'hidden');
                    }),
                    steps: [...document.querySelectorAll('#stepTracker .step-label')].map(x => x.textContent.trim()),
                    visibleIds: [...document.querySelectorAll('[id]')].filter(shown).map(x => x.id).slice(0, 80),
                    text: (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 3000),
                };
            });
        } catch (e) { say('could not read the page: ' + e.message); }
        if (state) {
            say('url ' + state.url + ' (' + state.readyState + '), SheetJS ' + state.xlsx);
            say('landmarks: ' + state.landmarks.join(', '));
            say('step tracker: ' + JSON.stringify(state.steps));
            say('elements showing: ' + state.visibleIds.join(' '));
            say('--- visible text ---\n' + state.text);
        }
        say('--- requests still waiting ---');
        if (!inflight.size) say('(none)');
        inflight.forEach((at, r) => say('  ' + ((Date.now() - at) / 1000).toFixed(1) + 's ' + r.method() + ' ' + r.url().slice(0, 160)));
        say('--- requests that failed ---\n' + (failed.slice(-20).join('\n') || '(none)'));
        say('--- page errors ---\n' + (errors.join('\n') || '(none)'));
        say('--- last console lines ---\n' + (consoleLines.slice(-40).join('\n') || '(none)'));
        try {
            const dir = process.env.HANG_DIR || path.join(os.tmpdir(), 'hang-dumps');
            fs.mkdirSync(dir, { recursive: true });
            const base = path.join(dir, (name + ' ' + what).replace(/[^\w.-]+/g, '_').slice(0, 80) + '-' + Date.now());
            await page.screenshot({ path: base + '.png', fullPage: true });
            fs.writeFileSync(base + '.html', await page.content());
            fs.writeFileSync(base + '.txt', out.join('\n'));
            say('saved ' + base + '.png, .html and .txt');
        } catch (e) { say('could not save the screenshot: ' + e.message); }
        say('======== end of hang report ========\n');
        console.log(out.join('\n'));
    }

    return {
        dump: dump,
        // page.waitForSelector, with a report when it runs out.
        wait: async function (selector, opts, what) {
            try { return await page.waitForSelector(selector, opts); }
            catch (e) { await dump(what || selector, e); throw e; }
        },
    };
}

module.exports = { watch: watch };
