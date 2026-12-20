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
        includeLifetimeAndManager: true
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
    [[S.constituency, order, 'all'], [S.constituencyIndFF, order.slice(0, 3), 'individuals & FF'],
     [S.constituencyInst, order.slice(3), 'institutions']].forEach(([n, types, name]) => {
        if (deleted.indexOf(n) >= 0) return;
        // slide n's position among survivors
        const idx = n - 1 - deleted.filter(x => x < n).length;
        const p = d.slideParts()[idx];
        const got = [2, 3, 4, 5].map(i => T(d, p, 'TPRYear' + i + 'Change'));
        check('constituency (' + name + ') change boxes', got, [1, 2, 3, 4].map(k => expect(types, k)));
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
    return b;
}

const full = checkDeck('Full history', build('full', 0));
const short = checkDeck('Four years', build('four years', 2022));
// The template's legends read FY23-FY25, so a client ending in FY25 cannot
// tell a written legend from one left alone. This one ends a year earlier.
checkDeck('Ending FY24', build('ending FY24', 0, 2024));
// The point of the short build: its first box has nothing to compare against.
check('the four-year client\'s first change box is blank',
    [Fill.slides.constituency].map(n => {
        const deleted = Fill.slidesToDelete(short.values, {});
        const p = short.deck.slideParts()[n - 1 - deleted.filter(x => x < n).length];
        return short.deck.shapeText(p, 'TPRYear2Change');
    }), ['']);

console.log('\ndecks in %s', OUT);
console.log('%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
