/*
 * alfordfill.js — Alford's deck built from the synthetic client, read back.
 *
 *   node test/alford/alfordfill.js [--out <dir>]
 *
 * Needs no client files: it runs the synthetic upload in fixtures/ through
 * the same compute and fill a pilot run uses, on Alford's own template, and
 * reads the finished slides. Three times - the full nine years; cut to the
 * last four, a client whose first constituency year raised nothing; and
 * ending in FY24, so the template's own FY23-FY25 legends cannot pass for
 * written ones. Checks what was found wrong in Alford's fill while porting it to
 * Hey Fundraiser! (20 Dec 2026):
 *
 *   - every gift-level slide's legend names its three years as fiscal years
 *     ("FY23"), not "2023" on the first and the template's fixed FY23-FY25
 *     on the other two
 *   - a constituency change box with no year before it to compare against
 *     is blank, not the template's sample figure
 *   - a client with less than five years starts the constituency charts,
 *     the boxes under them and the table at its own first year (Duke,
 *     December 2026), with each box under its bar; firstyear.js scans every
 *     chart and table of every brand for the same rule
 *   - every series on a constituency chart formats its labels as whole
 *     dollars; Estate's came out as bare numbers ("409664") until the
 *     template's format was corrected
 *
 * The journey's "the most of any year" tie is a sentence, checked in
 * journey.js. The decks are left in --out (a temp folder by default) for
 * rendering.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));
const PROFILE = pipeline.profileFor('alford');
const Fill = require(path.join(ROOT, PROFILE.fillModule));

const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? args[oi + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'alfordfill-'));
fs.mkdirSync(OUT, { recursive: true });
const UPLOAD = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');

let pass = 0, fail = 0;
function check(name, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + name); }
    else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

// ---- the upload, as the mapper hands it to computeAnalytics -----------------
const wb = XLSX.readFile(UPLOAD, { cellDates: true });
const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1)
    .filter(r => r.some(c => c !== ''));
const gifts = sheet('Gift Data'), cons = sheet('Constituent Data');
const EVENTS = { 'Gala Tickets': ['Annual Gala', 'Gift'], 'Gala Sponsorship': ['Annual Gala', 'Sponsorship'],
                 'Golf Registration': ['Golf Tournament', 'Gift'], 'Golf Sponsorship': ['Golf Tournament', 'Sponsorship'] };
const SPOTS = { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' };
// Fiscal years start in July, so a gift dated July 2021 or later is FY22 on.
const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);

function build(label, fromFY, toFY) {
    const g = gifts.filter(r => fyOf(r[1]) >= fromFY && fyOf(r[1]) <= (toFY || 9999));
    const giftRows = g.map(r => {
        const ev = EVENTS[String(r[3]).trim()] || ['', ''];
        return [r[0], r[1], r[2], r[4], ev[0], SPOTS[String(r[3]).trim()] || '', ev[0] ? ev[1] : ''];
    });
    const ids = new Set(giftRows.map(r => String(r[0]).trim()));
    const consRows = cons.filter(r => ids.has(String(r[0]).trim()))
        .map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);
    const result = computeAnalytics(giftRows, consRows, {
        fyStartMonth: 'July', threshold: 10000, today: new Date(Date.UTC(2026, 11, 19)),
        includeLifetimeAndManager: true, lastFullYearOnly: true
    });
    const values = compute(result.gift, result.constituent, {
        fyStartMonth: 'July', threshold: 10000, clientName: 'Synthetic Arts Center',
        returnContact: 'Test Contact', returnEmail: 'test@example.invalid',
        boardMemberNumber: 18, eventNames: ['Annual Gala', 'Golf Tournament'],
        spotlightNames: ['Season Ticket Holders', 'Tickets']
    });
    const deck = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, PROFILE.deck))));
    const log = Fill.fill(deck, values, { XLSX, now: new Date(2026, 11, 19), maps: false });
    const file = path.join(OUT, 'Alford ' + label + '.pptx');
    fs.writeFileSync(file, Buffer.from(deck.save()));
    return { values, log, file, deck: new Deck(new Uint8Array(fs.readFileSync(file))) };
}

// Slides are found by a shape only they carry; deletions shift the numbers.
const partsWith = (d, name) => d.slideParts().filter(p => d.findShapes(p, name).length);
const T = (d, p, name) => d.shapeText(p, name);

function checkDeck(label, b) {
    const d = b.deck, v = b.values;
    console.log('\n' + label + ' (' + v.StartYear + '-' + v.EndYear + ')');
    check('nothing in the fill map went missing', b.log.missing, []);

    // Legends: three gift-level slides, each "FY" + the last three years.
    const want = [1, 2, 3].map(k => 'FY' + String(v['DistributionByLevelYear' + k]).slice(-2));
    const gl = partsWith(d, 'Distribution by Gift Level');
    check('three gift-level slides', gl.length, 3);
    gl.forEach((p, i) => check('gift-level slide ' + (i + 1) + ' legend',
        [1, 2, 3].map(k => T(d, p, 'Year' + k)), want));

    // Change boxes: each is the change against the year before, or blank.
    const rows = (v.charts && v.charts.slide6 && v.charts.slide6.rows) || [];
    const order = Fill.constituencyOrder;
    const total = (types, k) => rows.filter(r => types.indexOf(r.type) >= 0)
        .reduce((a, r) => a + (Number(r.values[k]) || 0), 0);
    const expect = (types, k) => {
        const prior = total(types, k - 1);
        if (!prior) return '';
        const s = Fill._format.pct((total(types, k) - prior) / prior, 1);
        return s.charAt(0) === '-' ? s : '+' + s;
    };
    const S = Fill.slides;
    const deleted = Fill.slidesToDelete(v, {});
    // Years before the client's first are not drawn.
    const lead = Math.max(0, Math.min(4, Number(v.StartYear) - (Number(v.EndYear) - 4)));
    const years = v.charts.slide6.categories.slice(lead);
    const cur = Fill._format.cur;
    [[S.constituency, order, 'all'], [S.constituencyIndFF, order.slice(0, 3), 'individuals & FF'],
     [S.constituencyInst, order.slice(3), 'institutions']].forEach(([n, types, name]) => {
        if (deleted.indexOf(n) >= 0) return;
        // slide n's position among survivors
        const idx = n - 1 - deleted.filter(x => x < n).length;
        const p = d.slideParts()[idx];
        // Box i is the i-th year charted; a box past the last year is gone.
        const at = i => (i - 1 + lead > 4 ? -1 : i - 1 + lead);
        check('constituency (' + name + ') totals', [1, 2, 3, 4, 5].map(i => T(d, p, 'TPRYear' + i + 'Total')),
            [1, 2, 3, 4, 5].map(i => at(i) < 0 ? null : cur(total(types, at(i)))));
        check('constituency (' + name + ') change boxes', [2, 3, 4, 5].map(i => T(d, p, 'TPRYear' + i + 'Change')),
            [2, 3, 4, 5].map(i => at(i) < 0 ? null : expect(types, at(i))));
        const cats = (/<c:cat>[\s\S]*?<\/c:cat>/.exec(d.xml(d.chartPartFor(p, 'RevenuebyConstituency'))) || [''])[0]
            .match(/<c:v>[^<]*<\/c:v>/g).map(x => x.slice(5, -6));
        check('constituency (' + name + ') chart starts at the client\'s first year', cats, years);
        const mids = [1, 2, 3, 4, 5].map(i => d.shapeBox(p, 'TPRYear' + i + 'Total')).filter(Boolean)
            .map(b => b.x + b.cx / 2);
        const gaps = mids.slice(1).map((m, i) => m - mids[i]);
        check('constituency (' + name + ') boxes evenly spaced under the bars',
            mids.length === years.length && gaps.every(g => g > 0 && Math.abs(g - gaps[0]) < 50000), true);
        // The labels take their format from the value cache, series by series.
        const cp = d.chartPartFor(p, 'RevenuebyConstituency');
        const fmts = {};
        (d.xml(cp).match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).forEach(s => {
            const nm = (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1];
            const fc = (/<c:val>[\s\S]*?<c:formatCode>([^<]*)<\/c:formatCode>/.exec(s) || [])[1];
            if (fc !== '"$"#,##0') fmts[nm] = fc;
        });
        check('constituency (' + name + ') labels all in whole dollars', fmts, {});
    });
    // Donor Spotlight: its years read FY17-style like the rest of the deck,
    // from the first year either spotlight has anything.
    const sp = partsWith(d, 'S21_Chart')[0];
    if (sp) {
        const b21 = v.charts.slide21;
        const from = b21.series[0].values.findIndex(x => x !== '' && x !== null);
        const got = ((/<c:cat>[\s\S]*?<\/c:cat>/.exec(d.xml(d.chartPartFor(sp, 'S21_Chart'))) || [''])[0]
            .match(/<c:v>[^<]*<\/c:v>/g) || []).map(x => x.slice(5, -6));
        check('donor spotlight years read FY17-style', got, b21.categories.slice(from).map(y => 'FY' + String(y).slice(-2)));
    } else check('donor spotlight slide present', false);

    // The table: one column per year charted, and the totals beneath.
    const tp = partsWith(d, 'Table 17')[0];
    const tsh = tp && d.findShapes(tp, 'Table 17')[0];
    const trs = tsh ? (tsh.xml.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || []).map(tr =>
        (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || []).map(tc =>
            (tc.match(/<a:t>[^<]*<\/a:t>/g) || []).map(x => x.slice(5, -6)).join('').trim())) : [];
    check('table header starts at the client\'s first year', trs.length ? trs[0].slice(1) : null, years);
    check('table totals', trs.length ? trs[trs.length - 1].slice(1) : null, years.map((_, i) => cur(total(order, lead + i))));
    return b;
}

const full = checkDeck('Full history', build('full', 0));
const short = checkDeck('Four years', build('four years', 2022));
// The template's legends read FY23-FY25, so a client ending in FY25 cannot
// tell a written legend from one left alone. This one ends a year earlier.
checkDeck('Ending FY24', build('ending FY24', 0, 2024));
// A year with nothing to compare against - the types on a slide raised
// nothing the year before - writes the box blank, so the template's sample
// figure goes. No synthetic build has such a year, so the op is asked
// directly: institutions gave nothing in the second of five years.
(function () {
    const S = Fill.slides, order = Fill.constituencyOrder;
    const rows = order.map(t => ({ type: t, values: order.slice(3).indexOf(t) >= 0
        ? [500, 0, 700, 800, 900] : [100, 200, 300, 400, 500] }));
    const v = { StartYear: 2017, EndYear: 2025, charts: { slide6: { categories: ['FY21', 'FY22', 'FY23', 'FY24', 'FY25'], rows } } };
    const box = n => Fill.textOps().find(o => o.slide === S.constituencyInst && o.shape === 'TPRYear' + n + 'Change');
    check('nothing the year before: the change box is written blank', box(3).text(v, {}), '');
    check('...and the next box still compares', box(4).text(v, {}), '+14.3%');
})();
void short;

console.log('\ndecks in %s', OUT);
console.log('%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
