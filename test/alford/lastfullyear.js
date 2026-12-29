/*
 * lastfullyear.js — a cloud run stops at the client's last full fiscal year.
 *
 *   node test/alford/lastfullyear.js [--out <dir>]
 *
 * The rule (Duke, December 2026, for every brand): when an upload runs into
 * the current, unfinished fiscal year, everything is analysed only up to the
 * last full one. Donors whose only gifts fall in the unfinished year are left
 * out, and gifts in it count toward nothing. computeAnalytics does it when
 * a cloud run passes lastFullYearOnly.
 *
 * Every other fixture ends at a fiscal year's end, so none of them can show a
 * leak. This one takes the synthetic upload (FY17 to FY25, July fiscal year),
 * runs it on 19 December 2025, five and a half months into FY26, and adds
 * FY26 to it: large gifts from donors already in it, gifts to the events and
 * spotlights, and forty donors who gave only in FY26. Then:
 *
 *   - every table the compute hands on is identical with and without the
 *     FY26 gifts - the unfinished year changes nothing;
 *   - without the rule (the analytics flow, which gets the file it always
 *     has) the FY26 gifts do reach Total Giving, so this data would show a
 *     leak if the rule stopped working;
 *   - for every brand with a deck profile, every deck value is identical with
 *     and without FY26, Median Donor Lifetime Value matches a second
 *     derivation from the raw rows under the rule (and not the count-every-
 *     gift figure), the deck, its charts' workbooks, the prospecting
 *     workbook and the modeling workbook carry no FY26 label anywhere.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const fflate = require(path.join(ROOT, 'node_modules/fflate'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const W = require(path.join(ROOT, 'alford_workbooks'));
const Modeling = require(path.join(ROOT, 'alford_modeling'));
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'lastfullyear-'));
fs.mkdirSync(OUT, { recursive: true });

const FIXTURE = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');
const TODAY = new Date(Date.UTC(2025, 11, 19));      // 19 Dec 2025: FY26, unfinished
const NOW = new Date(2025, 11, 19);
const LAST = 2025, OPEN = 2026;                     // last full FY, and the unfinished one
const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);
const EVENTS = { 'Gala Tickets': 'Annual Gala:Gift', 'Gala Sponsorship': 'Annual Gala:Sponsorship',
                 'Golf Registration': 'Golf Tournament:Gift', 'Golf Sponsorship': 'Golf Tournament:Sponsorship' };
const SPOTS = { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' };

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + (g.length < 60 ? '  ' + g : '')); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g.slice(0, 400) + '\n         want ' + w.slice(0, 400)); }
}

// ---- the client: the synthetic upload, and the same with FY26 added --------
const wb = XLSX.readFile(FIXTURE, { cellDates: true });
const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1);
const baseGifts = sheet('Gift Data'), baseCons = sheet('Constituent Data');
check('the fixture ends at the last full year', Math.max(...baseGifts.filter(r => r[1] instanceof Date).map(r => fyOf(r[1]))), LAST);

let seed = 20261221;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const inFY = (lo, hi) => new Date(Date.UTC(2025, 6 + Math.floor(rnd() * (hi - lo + 1)) + lo - 7, 1 + Math.floor(rnd() * 27)));
const lastYearDonors = [...new Set(baseGifts.filter(r => r[1] instanceof Date && fyOf(r[1]) === LAST).map(r => String(r[0])))];
const extraGifts = [];
// Large FY26 gifts from a third of last year's donors: counted, they would
// move every lifetime figure built from the gifts in the file.
lastYearDonors.forEach((id, i) => {
    if (i % 3) return;
    extraGifts.push([id, inFY(7, 12), 25000 + Math.round(rnd() * 50000), 'Annual Fund', 'Cash']);
});
// Gifts to the events and spotlights, from donors new and old.
Object.keys(EVENTS).concat(Object.keys(SPOTS)).forEach((appeal, k) => {
    for (let i = 0; i < 6; i++) extraGifts.push([lastYearDonors[(k * 7 + i) % lastYearDonors.length], inFY(8, 12), 500 + i * 100, appeal, 'Cash']);
});
// Forty donors who gave only in FY26, some to a spotlight.
const newCons = [];
for (let i = 1; i <= 40; i++) {
    const id = 'FY26-' + i;
    newCons.push([id, 'New Donor ' + i, 'Individual', '', '', '', '', i + ' New St', 'Springfield', 'IL', '62701', '']);
    extraGifts.push([id, inFY(7, 12), 100 + i * 37, i % 4 ? 'Annual Fund' : 'Season Tickets', 'Cash']);
}
check('FY26 added: gifts, of which from donors new to FY26', [extraGifts.length, newCons.length], [extraGifts.length, 40]);

// The shapes mapper.js hands computeAnalytics.
function run(gifts, cons, lastFullYearOnly) {
    const eventOrder = [], spotOrder = [];
    const giftRows = gifts.map(r => {
        const ev = (EVENTS[String(r[3]).trim()] || '').split(':'), sp = SPOTS[String(r[3]).trim()] || '';
        if (ev[0] && eventOrder.indexOf(ev[0]) < 0) eventOrder.push(ev[0]);
        if (sp && spotOrder.indexOf(sp) < 0) spotOrder.push(sp);
        return [r[0], r[1], r[2], r[4], ev[0] || '', sp, ev[0] ? (ev[1] || 'Gift') : ''];
    });
    const ids = new Set(giftRows.map(r => String(r[0]).trim()));
    const consRows = cons.filter(r => ids.has(String(r[0]).trim()))
        .map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);
    const result = computeAnalytics(giftRows, consRows, {
        fyStartMonth: 'July', threshold: 10000, today: TODAY,
        includeLifetimeAndManager: true, lastFullYearOnly: lastFullYearOnly
    });
    // The events and spotlights in the order the base client first used
    // them, so the two runs name the same ones.
    return { result, events: ['Annual Gala', 'Golf Tournament'], spots: ['Season Ticket Holders', 'Tickets'] };
}
const allGifts = baseGifts.concat(extraGifts), allCons = baseCons.concat(newCons);
const base = run(baseGifts, baseCons, true);
const withOpen = run(allGifts, allCons, true);
const flow = run(allGifts, allCons, false);

console.log('\nthe compute, cut at FY25');
const tables = Object.keys(base.result).filter(k => base.result[k] && base.result[k].columns);
tables.forEach(k => check(k + ': identical with and without FY26',
    JSON.stringify(withOpen.result[k]) === JSON.stringify(base.result[k]), true));
check('no FY26 gift reaches the gift sheet', withOpen.result.gift.rows.filter(r => r[8] === OPEN).length, 0);
check('no FY26-only donor reaches the constituent sheet',
    withOpen.result.constituent.rows.filter(r => /^FY26-/.test(String(r[0]))).length, 0);
check('no 2026 column in any table', tables.filter(k => withOpen.result[k].columns.some(c => /2026/.test(String(c)))), []);

console.log('\nwithout the rule, as the analytics flow gets it');
const tg = r => { const i = r.constituent.columns.indexOf('Total Giving'); return r.constituent.rows.reduce((t, x) => t + (Number(x[i]) || 0), 0); };
check('the FY26 gifts do reach Total Giving - this data would show a leak', tg(flow.result) > tg(base.result) + 1000000, true);

// ---- a second derivation, from the raw rows -------------------------------
// The donors of the analysis (a gift in FY16-FY25 window, capped at ten
// years from the first), each at their own Lifetime Giving where they gave
// one, else every dated gift of theirs up to the end of FY25.
const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
function lifetimeMedian(rule) {
    const dated = allGifts.filter(r => r[1] instanceof Date).map(r => ({ id: String(r[0]).trim(), fy: fyOf(r[1]), amt: Number(r[2]) || 0 }));
    const first = Math.max(Math.min(...dated.map(g => g.fy)), LAST - 9);
    const donors = new Set(dated.filter(g => !rule || (g.fy >= first && g.fy <= LAST)).map(g => g.id));
    const sum = {};
    dated.forEach(g => { if (!rule || g.fy <= LAST) sum[g.id] = (sum[g.id] || 0) + g.amt; });
    const seen = new Set();
    const v = allCons.filter(r => { const id = String(r[0]).trim(); if (!donors.has(id) || seen.has(id)) return false; seen.add(id); return true; })
        .map(r => { const own = r[4] === '' || r[4] == null ? null : Number(r[4]); return own === null || isNaN(own) ? sum[String(r[0]).trim()] : own; })
        .filter(x => x > 0);
    return median(v);
}
const ruled = lifetimeMedian(true), everything = lifetimeMedian(false);

const scan = (bytes, re) => {
    const z = fflate.unzipSync(bytes), hits = [];
    Object.keys(z).forEach(p => {
        if (/\.xml$/.test(p)) { const m = new TextDecoder().decode(z[p]).match(re); if (m) hits.push(p + ': ' + m[0]); }
        else if (/\.xlsx$/.test(p)) scan(z[p], re).forEach(h => hits.push(p + ' > ' + h));
    });
    return hits;
};
// The label/value pairs of a sheet laid out as label in B, value in C.
function cellsOf(bytes, name) {
    const z = fflate.unzipSync(bytes), dec = new TextDecoder();
    const wbx = dec.decode(z['xl/workbook.xml']), rels = dec.decode(z['xl/_rels/workbook.xml.rels']);
    const rid = (wbx.match(new RegExp('<sheet [^>]*name="' + name + '"[^>]*r:id="([^"]+)"')) || [])[1];
    const target = (rels.match(new RegExp('Id="' + rid + '"[^>]*Target="([^"]+)"')) || rels.match(new RegExp('Target="([^"]+)"[^>]*Id="' + rid + '"')) || [])[1];
    const x = dec.decode(z['xl/' + String(target).replace(/^\/?xl\//, '')]);
    const out = {};
    for (const m of x.matchAll(/<row [^>]*>(.*?)<\/row>/g)) {
        const c = [...m[1].matchAll(/<c r="([A-Z]+)\d+"[^>]*>(?:<v>([^<]*)<\/v>|<is><t[^>]*>([^<]*)<\/t><\/is>)?/g)];
        const b = c.find(k => k[1] === 'B'), v = c.find(k => k[1] === 'C');
        if (b && v) out[b[3] || b[2]] = v[2] || v[3];
    }
    return out;
}
// True when the only 2026 in the workbook's sheets is Setup's Current FY.
function setupHas2026Only(bytes) {
    const z = fflate.unzipSync(bytes), dec = new TextDecoder();
    const n = Object.keys(z).filter(p => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))
        .reduce((t, p) => t + (dec.decode(z[p]).match(/>2026</g) || []).length, 0);
    return n === 1 && cellsOf(bytes, 'Setup')['Current FY'] === '2026';
}

// FY26 in any of the ways a deck or workbook would write that year.
const OPEN_LABEL = /(?:FY ?(?:20)?26\b|\b2026 Giving\b|>2026<)/;

pipeline.brands.forEach(b => {
    const p = pipeline.profileFor(b);
    const Fill = require(path.join(ROOT, p.fillModule));
    console.log('\n' + p.label);
    const vals = r => compute(r.result.gift, r.result.constituent, {
        fyStartMonth: 'July', threshold: 10000, clientName: 'Synthetic Arts Center', now: NOW,
        returnContact: 'Test Contact', returnEmail: 'test@example.invalid',
        boardMemberNumber: 18, fundraisingExpenses: 250000,
        eventNames: r.events, spotlightNames: r.spots
    });
    const v = vals(withOpen), v0 = vals(base);
    const diff = Object.keys(v).filter(k => JSON.stringify(v[k]) !== JSON.stringify(v0[k]));
    check('every deck value identical with and without FY26', diff, []);
    check('the analysis ends at FY25', [v.EndYear, v.LastFY], [LAST, LAST]);
    check('Median Donor Lifetime Value, derived again under the rule', Math.round(v.BTTMedianLifetimeValue), Math.round(ruled));
    check('and not the count-every-gift figure', Math.round(v.BTTMedianLifetimeValue) !== Math.round(everything), true);

    const deck = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, p.deck))));
    const log = Fill.fill(deck, v, { XLSX, now: NOW, logo: null, maps: false });
    check('nothing the fill wrote went nowhere', log.missing || [], []);
    const bytes = deck.save();
    fs.writeFileSync(path.join(OUT, b + '-deck.pptx'), Buffer.from(bytes));
    check('no FY26 label in the deck or its charts\' workbooks', scan(bytes, OPEN_LABEL), []);
    check('but FY25 is there', scan(bytes, /FY ?(?:20)?25\b/).length > 0, true);

    const prosp = W.toBytes(W.prospecting(withOpen.result), XLSX, fflate, { colour: p.colour, dashboard: p.dashboard && require(path.join(ROOT, 'prospect_dashboard')).forBrand(p.dashboard, require(path.join(ROOT, p.dashboard.logo))) });
    fs.writeFileSync(path.join(OUT, b + '-prospecting.xlsx'), prosp);
    check('no FY26 label in the prospecting workbook', scan(prosp, OPEN_LABEL), []);
    const model = Modeling.build(new Uint8Array(fs.readFileSync(path.join(ROOT, p.macro))), v, withOpen.result.constituent);
    fs.writeFileSync(path.join(OUT, b + '-modeling.xlsx'), model.bytes);
    // Its hidden Setup sheet names the year the client is in, as Current FY,
    // which is where the projections start. That is the calendar, not a
    // figure from the gifts; the analysis years beside it must end at FY25.
    const setup = cellsOf(model.bytes, 'Setup');
    check('the modeling Setup analyses to FY25', [setup['Analytics End Year'], setup['Current FY']], [String(LAST), String(OPEN)]);
    check('no other FY26 label in the modeling workbook',
        scan(model.bytes, OPEN_LABEL).filter(h => !/^xl\/worksheets\/sheet\d+\.xml: >2026<$/.test(h) || !setupHas2026Only(model.bytes)), []);
});

console.log('\nlifetime median: %s under the rule, %s counting every gift in the file', Math.round(ruled), Math.round(everything));
if (outAt < 0) fs.rmSync(OUT, { recursive: true, force: true });
else console.log('kept in ' + OUT);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
