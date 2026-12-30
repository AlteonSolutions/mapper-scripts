/*
 * alfordcompare.js – the slide "How [client] compares" in Alford's deck.
 *
 *   node test/alford/alfordcompare.js [--out <dir>]
 *
 * The slide sets the client's figures against its peer group, handed to the
 * fill as values.benchmark (OPEN_ITEMS.md, "The comparison slide";
 * benchmarkchoice.js covers which group is chosen). The groups here are made
 * up, and every verdict and dot position below was worked out by hand from
 * them, not by the code under test. Read back out of the finished deck:
 *
 *   - a full group: six rows in order, each with its values, verdict, band,
 *     tick and dot, and the subtitle and footer naming who the peers are;
 *   - a group with only three figures: three rows, the gaps closed;
 *   - null, or two rows: no slide, and the rest of the deck as it was;
 *   - the wording at every level, and FY26-style for a January client too,
 *     as every year in Alford's deck;
 *   - a client with one year of data, whose own figures come from
 *     benchmarkYears: no retention or new donors to show, the rest right. The
 *     slide holds one year, so leadYears (firstyear.js) has nothing to trim;
 *   - on a whole client, the figures the slide shares with the rest of the
 *     deck read the same in both places.
 *
 * Hey Fundraiser!'s slide is the same arithmetic in its own files; the
 * groups and the hand-worked figures here are the ones its test uses.
 *
 * --out keeps the decks, to render and look at. Needs no client files.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute, benchmarkYears } = require(path.join(ROOT, 'alford_ppt_compute'));
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));
const profile = pipeline.profileFor('alford');
const Fill = require(path.join(ROOT, profile.fillModule));
const template = new Uint8Array(fs.readFileSync(path.join(ROOT, profile.deck)));

const at = process.argv.indexOf('--out');
const OUT = at > 0 ? process.argv[at + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'alfordcompare-'));
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

// ---- the synthetic client, whole or cut to its last year -------------------
const wb = XLSX.readFile(path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx'), { cellDates: true });
const sheet = n => {
    const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
    return { h: a[0].map(x => String(x).trim()), rows: a.slice(1).filter(r => r.some(c => c !== '')) };
};
const G = sheet('Gift Data'), C = sheet('Constituent Data');
const pick = (t, names) => t.rows.map(r => names.map(n => (t.h.indexOf(n) < 0 ? '' : r[t.h.indexOf(n)])));
function client(firstFy, month) {
    const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);
    const gifts = pick(G, ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Type'])
        .filter(r => fyOf(r[1]) >= firstFy).map(r => r.concat(['', '', '']));
    const ids = new Set(gifts.map(r => String(r[0]).trim()));
    const cons = pick(C, ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Board Member?',
        'Street Address', 'City', 'State', 'Zip Code', 'Deceased?', 'Lifetime Giving', 'Relationship Manager'])
        .filter(r => ids.has(String(r[0]).trim()));
    const run = computeAnalytics(gifts, cons, { fyStartMonth: month || 'July', threshold: 10000,
        today: new Date(Date.UTC(2026, 11, 19)), includeLifetimeAndManager: true, lastFullYearOnly: true });
    const params = { fyStartMonth: month || 'July', threshold: 10000, clientName: 'Synthetic Arts Center',
        boardMemberNumber: 18, fundraisingExpenses: 250000, eventNames: [], spotlightNames: [] };
    return { values: compute(run.gift, run.constituent, params), years: benchmarkYears(run.gift, run.constituent, params) };
}
const whole = client(0);

// The decks written out, which deckchecks.js runs its file checks on.
const KEEP = ['six rows', 'three rows', 'no group', 'long name', 'one year'];
function build(name, benchmark, over, from) {
    const values = Object.assign({}, (from || whole).values, { benchmark }, over);
    const deck = new Deck(template.slice());
    const log = Fill.fill(deck, values, { XLSX, images: false, maps: false });
    const bytes = deck.save();
    if (KEEP.includes(name)) fs.writeFileSync(path.join(OUT, name + '.pptx'), Buffer.from(bytes));
    const d = new Deck(new Uint8Array(bytes));
    const part = d.slideParts().find(p => d.findShapes(p, 'CompareTitle').length) || null;
    return { log, d, part, text: n => (part && d.findShapes(part, n).length ? d.shapeText(part, n).replace(/&amp;/g, '&') : null) };
}
// The rows down the slide, as [label, value, value by the dot, median, verdict].
function rows(b) {
    return [1, 2, 3, 4, 5, 6].map(i => ({ i, box: b.d.shapeBox(b.part, 'Compare' + i + '_Row') })).filter(r => r.box)
        .sort((p, q) => p.box.y - q.box.y)
        .map(r => ['Label', 'Value', 'DotValue', 'MedianValue', 'Verdict'].map(n => b.text('Compare' + r.i + '_' + n)));
}
// Where a shape sits along its row's track, 0 to 1, to three places: the
// middle of it, or its left and right ends.
const along = (b, i, name) => {
    const t = b.d.shapeBox(b.part, 'Compare' + i + '_Track'), s = b.d.shapeBox(b.part, 'Compare' + i + '_' + name);
    return Math.round((s.x + s.cx / 2 - t.x) / t.cx * 1000) / 1000;
};
const ends = (b, i, name) => {
    const t = b.d.shapeBox(b.part, 'Compare' + i + '_Track'), s = b.d.shapeBox(b.part, 'Compare' + i + '_' + name);
    return [s.x, s.x + s.cx].map(x => Math.round((x - t.x) / t.cx * 1000) / 1000);
};

const P = (p10, p25, p50, p75, p90) => ({ n: 14, p10, p25, p50, p75, p90 });
const FIGURES = {
    retentionRate: P(0.30, 0.40, 0.50, 0.60, 0.70), medianGift: P(50, 80, 110, 150, 250),
    newDonorShare: P(0.10, 0.15, 0.20, 0.30, 0.40), avgGiftPerDonor: P(200, 400, 600, 900, 1500),
    top1PctShare: P(0.15, 0.20, 0.30, 0.40, 0.50), costToRaiseDollar: P(0.05, 0.10, 0.15, 0.20, 0.30),
};
const full = { brand: 'alford', fy: 2026, level: 'sector_size', sector: 'arts_culture', size: '1m_5m', region: '', orgs: 14,
    figures: FIGURES,
    client: { retentionRate: 0.64, medianGift: 68, newDonorShare: 0.25, avgGiftPerDonor: 2000, top1PctShare: 0.17, costToRaiseDollar: 0.35 } };

console.log('\na full group: six rows');
const six = build('six rows', full);
check('nothing the fill writes is missing', six.log.missing, []);
check('title', six.text('CompareTitle'), 'How Synthetic Arts Center compares');
check('subtitle names the year, the count, the peers and the source', six.text('CompareSubtitle'),
    'FY26, among 14 arts and culture organizations raising $1\u20135M that Alford has worked with');
check('footer', six.text('CompareFooter'), 'Peers are other organizations Alford has worked with in the same sector '
    + 'and size. None is named or identifiable; a group is shown only with 10 or more.');
// Retention 64%: four tenths of the way from p75 to p90, so 75 + 6 = 81.
// Median gift $68: six tenths from p10 to p25, so 19 below and 81 above.
// Top 1% at 17%, where lower is better: four tenths from p10 to p25, 16 below.
check('every row in order, with its values and verdict', rows(six), [
    ['Donor retention', '64%', '64%', '50%', 'Ahead of 81% of peers'],
    ['Median gift', '$68', '$68', '$110', 'Behind 81% of peers'],
    ['New donors', '25%', '25%', '20%', 'In line with peers'],
    ['Revenue per donor', '$2,000', '$2,000', '$600', 'Ahead of more than 90% of peers'],
    ['Top 1% share', '17%', '17%', '30%', 'Ahead of 84% of peers'],
    ['Cost to raise $1', '$0.35', '$0.35', '$0.15', 'Behind more than 90% of peers']]);
// p10 sits at 0.12 of the track and p90 at 0.88 on every row. Retention:
// 0.12 + 0.76 x (0.64 - 0.30) / 0.40 = 0.766. The two past p90 sit at the end.
check('each dot where its value falls', [1, 2, 3, 4, 5, 6].map(i => along(six, i, 'Dot')), [0.766, 0.188, 0.5, 1, 0.163, 1]);
check('its value above it', [1, 2, 3, 4, 5, 6].map(i => along(six, i, 'DotValue')), [0.766, 0.188, 0.5, 1, 0.163, 1]);
check('each median tick', [1, 2, 3, 4, 5, 6].map(i => along(six, i, 'Median')), [0.5, 0.348, 0.373, 0.354, 0.446, 0.424]);
check('the light band from p10 to p90', [1, 2, 3, 4, 5, 6].map(i => ends(six, i, 'Wide')), Array(6).fill([0.12, 0.88]));
check('the darker band from p25 to p75', [1, 2, 3, 4, 5, 6].map(i => ends(six, i, 'Middle')),
    [[0.31, 0.69], [0.234, 0.5], [0.247, 0.627], [0.237, 0.529], [0.229, 0.663], [0.272, 0.576]]);
const order = six.d.slideParts(), holds = n => order.findIndex(p => six.d.findShapes(p, n).length);
check('right after Retention by Gift Level', holds('CompareTitle') - holds('RetentionByAmount'), 1);
check('...and before Analysis of New, Retained and Recovered Donors', holds('AnalysisofDonors') - holds('CompareTitle'), 1);

console.log('\nthree figures: three rows, closed up');
const short = Object.assign({}, full, { figures: { retentionRate: FIGURES.retentionRate, medianGift: FIGURES.medianGift, costToRaiseDollar: FIGURES.costToRaiseDollar },
    client: Object.assign({}, full.client, { retentionRate: 0.2, medianGift: 150, costToRaiseDollar: 0.24 }) });
const three = build('three rows', short);
check('nothing missing', three.log.missing, []);
// $0.24 is four tenths of the way from p75 to p90, and lower is better.
check('the three, exactly at p75 still in line', rows(three), [
    ['Donor retention', '20%', '20%', '50%', 'Behind more than 90% of peers'],
    ['Median gift', '$150', '$150', '$110', 'In line with peers'],
    ['Cost to raise $1', '$0.24', '$0.24', '$0.15', 'Behind 81% of peers']]);
check('below p10, the dot sits at the start of its track', along(three, 1, 'Dot'), 0);
const ys = [1, 2, 6].map(i => three.d.shapeBox(three.part, 'Compare' + i + '_Row').y);
check('evenly spaced, no hole where the others were', ys[1] - ys[0] === ys[2] - ys[1], true);
check('a figure the client has not got drops its row too', rows(build('no expenses', Object.assign({}, full,
    { client: Object.assign({}, full.client, { costToRaiseDollar: undefined }) }))).map(r => r[0]),
    ['Donor retention', 'Median gift', 'New donors', 'Revenue per donor', 'Top 1% share']);

console.log('\nnothing to compare: no slide');
const none = build('no group', null);
check('null: the slide comes out', [none.part, none.log.missing, none.d.slideParts().length], [null, [], order.length - 1]);
const two = build('two rows', Object.assign({}, short, { client: { retentionRate: 0.5, medianGift: 100 } }));
check('two rows: the same', [two.part, two.d.slideParts().length], [null, order.length - 1]);
const gone = build('never run', undefined);
check('a run with no benchmark at all: the same', [gone.part, gone.d.slideParts().length], [null, order.length - 1]);

console.log('\nwho the peers are, at each level');
const said = (over, values) => { const b = build('wording', Object.assign({}, full, over), values); return [b.text('CompareSubtitle'), b.text('CompareFooter').split('. ')[0]]; };
check('sector, size and region', said({ level: 'sector_size_region', region: 'west', size: '25m_plus', orgs: 11 }),
    ['FY26, among 11 arts and culture organizations in the West raising $25M or more that Alford has worked with',
     'Peers are other organizations Alford has worked with in the same sector, size and region']);
check('sector only: no size claimed', said({ level: 'sector', sector: 'family_foundation', size: '', orgs: 20 }),
    ['FY26, among 20 community foundations that Alford has worked with',
     'Peers are other organizations Alford has worked with in the same sector']);
check('all the brand\'s clients: no sector or size claimed', said({ level: 'brand', sector: '', size: '', orgs: 31 }),
    ['FY26, among 31 organizations that Alford has worked with',
     'Peers are other organizations Alford has worked with']);
check('a January client reads FY26 too, as the rest of Alford\'s deck', said({}, { FYStartMonthNumber: 1 })[0],
    'FY26, among 14 arts and culture organizations raising $1\u20135M that Alford has worked with');
const { SECTORS } = require(path.join(ROOT, 'monitor/server/lib/bench.js'));
check('every sector the monitor takes has its own words', [...SECTORS].filter(sector =>
    / 14 organizations /.test(said({ sector, level: 'sector' })[0])), []);

console.log('\na long client name');
const long = build('long name', full, { ClientName: 'The Greater Metropolitan Symphony Orchestra & Chorus Association' });
const run = /<a:rPr[^>]*>/.exec(long.d.findShapes(long.part, 'CompareTitle')[0].xml)[0];
check('whole, in a size that keeps it to one line', [long.text('CompareTitle'), /sz="1300"/.test(run)],
    ['How The Greater Metropolitan Symphony Orchestra & Chorus Association compares', true]);

console.log('\nthe client\'s own figures');
const group = fy => ({ groups: [Object.assign({}, full, { client: undefined, fy, level: 'brand', sector: '', size: '' })] });
const choose = c => pipeline.benchmark.choose(group(c.years[c.years.length - 1].fy), { brand: 'alford', sector: '', state: '', years: c.years });
const real = build('whole client', choose(whole));
const byLabel = Object.fromEntries(rows(real).map(r => [r[0], r[1]]));
const elsewhere = n => { const p = real.d.slideParts().find(x => real.d.findShapes(x, n).length); return real.d.shapeText(p, n); };
check('six rows', Object.keys(byLabel).length, 6);
check('retention is the deck\'s Retention Rate', byLabel['Donor retention'], elsewhere('Retention Rate'));
check('cost to raise $1 is the deck\'s Cost to Raise a Dollar', byLabel['Cost to raise $1'], elsewhere('BTT_CostToRaiseDollar'));

const lastFy = whole.years[whole.years.length - 1].fy;
const oneYear = client(lastFy);
check('a client with one year of data', oneYear.years.map(y => y.fy), [lastFy]);
const one = build('one year', choose(oneYear), {}, oneYear);
check('retention and new donors need a year before, so four rows', rows(one).map(r => r[0]),
    ['Median gift', 'Revenue per donor', 'Top 1% share', 'Cost to raise $1']);
const totals = {};
pick(G, ['Constituent ID', 'Gift Date', 'Gift Amount']).forEach(([id, d, amt]) => {
    if (d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0) === lastFy) totals[String(id).trim()] = (totals[String(id).trim()] || 0) + Number(amt);
});
const v = Object.values(totals).filter(x => x > 0), sum = v.reduce((a, b) => a + b, 0);
check('revenue per donor again, from the gift rows', rows(one)[1][1], '$' + Math.round(sum / v.length).toLocaleString('en-US'));
check('the year is that one', one.text('CompareSubtitle').slice(0, 4), 'FY' + String(lastFy).slice(-2));

console.log('\ndecks in %s', OUT);
console.log('%d passed, %d failed', pass, fail);
process.exit(fail ? 1 : 0);
