/*
 * averagegifts.js - the average gift per donor, by how each donor came to give.
 *
 *   node test/alford/averagegifts.js
 *
 * Analysis of New, Retained and Recovered Donors (Alford slide 25, HF 23)
 * has a panel of three figures for the last full fiscal year: what a New,
 * a Retained and a Recovered donor gave, on average. The template's were the
 * designer's samples ($88, $250, $500), and until the compute worked them out
 * every deck carried them as the client's own. Duke, December 2026:
 *
 *   - per donor, not per gift, because the slide is about donors;
 *   - Recovered is a donor who missed a year or more and gave again - the
 *     same rule as the chart beside the panel.
 *
 * The compute takes them from the Retention column the chart counts. This
 * works them out again from the gift rows alone: each donor's giving by
 * fiscal year, their first gift year (the client's own First Gift Date where
 * it is given, else their earliest gift), and the groups from those. Run on
 * the whole synthetic client and on it cut to two years, where nobody can
 * have been Recovered yet.
 */
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

const UPLOAD = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');
const TODAY = new Date(Date.UTC(2026, 11, 19));

let pass = 0, fail = 0;
function check(name, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + name); }
    else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

const wb = XLSX.readFile(UPLOAD, { cellDates: true });
const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1)
    .filter(r => r.some(c => c !== ''));
const gifts = sheet('Gift Data'), cons = sheet('Constituent Data');
// Fiscal years start in July: a gift dated July 2021 or later is FY22 on.
const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);
const id = v => String(v).trim().toLowerCase();
const cents = x => x === '' ? '' : Math.round(x * 100) / 100;

function run(label, fromFY) {
    console.log('\n' + label);
    const g = gifts.filter(r => r[1] instanceof Date && fyOf(r[1]) >= fromFY);
    const giftRows = g.map(r => [r[0], r[1], r[2], r[4], '', '', '']);
    const ids = new Set(giftRows.map(r => id(r[0])));
    const consRows = cons.filter(r => ids.has(id(r[0])))
        .map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);
    const result = computeAnalytics(giftRows, consRows, {
        fyStartMonth: 'July', threshold: 10000, today: TODAY,
        includeLifetimeAndManager: true, lastFullYearOnly: true
    });
    const v = compute(result.gift, result.constituent, { fyStartMonth: 'July', threshold: 10000 });

    // The second way. The last full year: the latest gift's, short of the
    // year still running.
    const current = fyOf(TODAY);
    const kept = g.filter(r => fyOf(r[1]) < current);
    const LY = Math.max.apply(null, kept.map(r => fyOf(r[1])));
    const byYear = new Map(), firstSeen = new Map();
    kept.forEach(r => {
        const k = id(r[0]), y = fyOf(r[1]);
        if (!byYear.has(k)) byYear.set(k, {});
        const t = byYear.get(k);
        t[y] = (t[y] || 0) + Number(r[2]);
        firstSeen.set(k, Math.min(firstSeen.has(k) ? firstSeen.get(k) : Infinity, y));
    });
    const fgd = new Map();
    cons.forEach(r => { if (r[3] instanceof Date) fgd.set(id(r[0]), fyOf(r[3])); });

    const groups = { New: [], Retained: [], Recovered: [] };
    let other = 0;
    byYear.forEach((t, k) => {
        if (!(t[LY] > 0)) return;
        const first = fgd.has(k) ? fgd.get(k) : firstSeen.get(k);
        if (first === LY) groups.New.push(t[LY]);
        else if (t[LY - 1] > 0) groups.Retained.push(t[LY]);
        else if (first < LY) groups.Recovered.push(t[LY]);
        else other++;
    });
    const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : '';
    const retainedIds = new Set();
    byYear.forEach((t, k) => {
        const first = fgd.has(k) ? fgd.get(k) : firstSeen.get(k);
        if (t[LY] > 0 && first !== LY && t[LY - 1] > 0) retainedIds.add(k);
    });
    const retainedGifts = kept.filter(r => fyOf(r[1]) === LY && retainedIds.has(id(r[0]))).length;

    check('the last full year is FY' + String(LY).slice(-2), v.EndYear, LY);
    check('no donor falls outside the three groups', other, 0);
    console.log('         ' + Object.keys(groups).map(k => k + ' ' + groups[k].length + ' donors').join(', '));
    check('New: ' + cents(avg(groups.New)), cents(v.LYAverageGiftNew), cents(avg(groups.New)));
    check('Retained: ' + cents(avg(groups.Retained)), cents(v.LYAverageGiftRetained), cents(avg(groups.Retained)));
    check('Recovered: ' + (groups.Recovered.length ? cents(avg(groups.Recovered)) : 'blank, nobody is'),
        cents(v.LYAverageGiftRecovered), cents(avg(groups.Recovered)));
    return { v, groups, retainedGifts };
}

const full = run('the whole client, FY17 onwards', 2000);
check('each group has donors in it', Object.values(full.groups).every(a => a.length > 0), true);
// Per donor, not per gift: a donor who gave twice counts once. Split over
// their gifts instead, the retained donors' giving is a smaller figure, and
// the panel must not be that one.
check('per donor, not per gift', cents(full.v.LYAverageGiftRetained),
    cents(full.groups.Retained.reduce((s, x) => s + x, 0) / full.groups.Retained.length));
check('...which differs from the average per gift, as retained donors give more than once a year',
    full.retainedGifts > full.groups.Retained.length
    && cents(full.v.LYAverageGiftRetained) !== cents(full.groups.Retained.reduce((s, x) => s + x, 0) / full.retainedGifts), true);
const two = run('cut to two years, FY24 onwards', 2024);
check('at two years nobody has been Recovered, and the figure is blank', two.v.LYAverageGiftRecovered, '');

console.log('\n' + pass + ' checked, ' + fail + ' failing');
process.exit(fail ? 1 : 0);
