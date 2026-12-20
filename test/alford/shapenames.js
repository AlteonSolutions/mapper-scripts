/*
 * shapenames.js — does every shape the fill map writes to actually exist?
 *
 *   node test/alford/shapenames.js              every brand the pipeline has a profile for
 *   node test/alford/shapenames.js hf           one brand, against its own template
 *   node test/alford/shapenames.js <x.pptx>     Alford's fill map against another template
 *
 * The fill map addresses every shape by name. A shape renamed in the template
 * is a write that goes nowhere: fill() records it in log.missing and carries
 * on, so the deck comes out looking finished with a blank where a number
 * belongs. PowerPoint renames shapes whenever one is copied, grouped or
 * duplicated, which a redesigned deck is full of, so this is a question of
 * when and not whether.
 *
 * This asks the question directly, against the template, with no client data
 * and nothing to compare to. Every name in textOps, chartOps and hiddenShapes
 * has to resolve on the slide it is aimed at - and every chart shape has to
 * actually carry a chart, since a text box called RetentionRateTrend would
 * satisfy a name check and still take no data.
 *
 * It also reports names the template has and the fill map never writes. Those
 * are not failures - most of a slide is artwork, and some shapes are filled
 * only on some runs - but it is the list to read when a new deck arrives and
 * the question is what is not wired up yet.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const DeckMod = require(path.join(ROOT, 'alford_deck'));
const { Deck } = DeckMod;

// Which fill map against which template comes from the pipeline's own brand
// registry, so a brand is checked against exactly the deck a run would use.
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

// No argument: every brand. A brand key: that brand. Anything else is a
// template for Alford's map - the 1.0 deck is still in the repository for the
// regression diffs against Power Automate, and can be passed this way.
const ARG = process.argv[2];
const RUNS = !ARG ? pipeline.brands.map(b => ({ brand: b }))
    : pipeline.brands.indexOf(ARG.toLowerCase()) >= 0 ? [{ brand: ARG.toLowerCase() }]
    : [{ brand: 'alford', template: ARG }];

let totalBad = 0;
RUNS.forEach(run => {
    const profile = pipeline.profileFor(run.brand);
    const TEMPLATE = run.template || path.join(ROOT, profile.deck);
    const Fill = require(path.join(ROOT, profile.fillModule));
    console.log('\n==== %s (%s)', profile.label, profile.fillModule);
    totalBad += checkOne(Fill, TEMPLATE);
});
console.log('\n%d problem%s across %d brand%s', totalBad, totalBad === 1 ? '' : 's',
    RUNS.length, RUNS.length === 1 ? '' : 's');
process.exit(totalBad ? 1 : 0);

function checkOne(Fill, TEMPLATE) {
const deck = new Deck(new Uint8Array(fs.readFileSync(TEMPLATE)));
const parts = deck.slideParts();
console.log('%s — %d slides\n', path.basename(TEMPLATE), parts.length);

// Slides 9 and 10 carry no gift-level chart of their own: fill() copies it and
// its legend over from slide 8 before giving each copy its own slice of the
// data. So the copy happens here too, or those four shapes read as missing
// when they are about to be created. This is the state fill() actually works
// on, which is the state worth checking.
const SL = Fill.slides;
['Distribution by Gift Level', 'Legend'].forEach(name => {
    const src = parts[SL.giftLevelAll - 1];
    [SL.giftLevelMajor, SL.giftLevelBelow].forEach(n => {
        if (!parts[n - 1] || !src) return;
        if (!deck.findShapes(parts[n - 1], name).length) deck.copyShape(src, parts[n - 1], name);
    });
});

// The fill map is data, so it can be walked without running a build. The
// values it would be given are irrelevant here: only the slide-and-shape
// pairs matter, and those do not depend on a client.
const wanted = [];          // {slide, shape, kind}
Fill.textOps().forEach(o => wanted.push({ slide: o.slide, shape: o.shape, kind: 'text' }));

// chartOps needs a values object to build from. A skeleton with the right
// shape is enough to enumerate which charts get written; the numbers in it
// never reach a file.
const zeros = n => new Array(n).fill(0);
const blanks = n => new Array(n).fill('');
const skeleton = {
    charts: {
        slide4: { categories: blanks(5), rest: zeros(5), large: zeros(5), donors: zeros(5) },
        slide4b: { categories: blanks(7), average: zeros(7), median: zeros(7) },
        slide5: { categories: blanks(12), years: [1, 2, 3], series: [zeros(12), zeros(12), zeros(12)] },
        slide6: { categories: blanks(5), rows: blanks(7).map((_, i) => ({ type: 't' + i, values: zeros(5) })) },
        slide7: { categories: blanks(4), values: zeros(4) },
        slide8: { levels: [{ label: 'L', years: [{ count: 0, label: '' }, { count: 0, label: '' }, { count: 0, label: '' }] }], thresholdIndex: 0, years: [1, 2, 3] },
        slide14: { categories: blanks(4), values: zeros(4) },
        slide15: { categories: blanks(3), rows: blanks(6).map((_, i) => ({ label: 'b' + i, values: zeros(3) })) },
        slide16: { categories: blanks(4), newDonors: zeros(4), retained: zeros(4), recovered: zeros(4), total: zeros(4) },
        slide17: { categories: blanks(3), total: zeros(3) },
        slide18: { categories: blanks(10), values: zeros(10) },
        slide19: { categories: blanks(10), values: zeros(10) },
        slide20: { categories: blanks(10), values: zeros(10) },
        slide21: { categories: blanks(10), series: [{ values: zeros(10) }, { values: zeros(10) }] },
        journey: [zeros(4), zeros(5), zeros(5), zeros(5), zeros(5)],
    },
};
['Individual', 'FamilyFoundation', 'Foundation', 'Corporation', 'Organization']
    .forEach(t => { skeleton[t + 'Retention'] = 0.4; });

Fill.chartOps(skeleton).forEach(o => wanted.push({ slide: o.slide, shape: o.shape, kind: 'chart' }));
Fill.tableOps(skeleton).forEach(o => wanted.push({ slide: o.slide, shape: o.shape, kind: 'table' }));
Fill.hiddenShapes({
    charts: { slide4b: { categories: blanks(7), average: zeros(7), median: zeros(7) } },
    Individual: '', FamilyFoundation: '', Foundation: '', Corporation: '', Organization: '',
    IndividualRetention: '', FamilyFoundationRetention: '', FoundationRetention: '',
    CorporationRetention: '', OrganizationRetention: '',
}).forEach(o => wanted.push({ slide: o.slide, shape: o.shape, kind: 'hidden' }));

const S = Fill.slides;
if (Fill.requiredShapes) {
    // A fill map that lists its own: everything written outside the three
    // op lists - for HF, the journey, the board, More Takeaways, the pictures.
    Fill.requiredShapes().forEach(w => wanted.push(w));
    [S.giftLevelAll, S.giftLevelMajor, S.giftLevelBelow].forEach(slide => {
        wanted.push({ slide, shape: 'Distribution by Gift Level', kind: 'chart' });
        wanted.push({ slide, shape: 'Legend', kind: 'text' });
    });
} else {
// Beyond the Totals is addressed by name like everything else: five figures,
// five labels under them, and the heading and rule that go when none is left.
Fill.beyondTheTotalsMetrics.forEach(m => {
    wanted.push({ slide: SL.takeaways, shape: m.shape, kind: 'text' });
    wanted.push({ slide: SL.takeaways, shape: m.label, kind: 'hidden' });
});
Fill.bttFrame.forEach(name => wanted.push({ slide: SL.takeaways, shape: name, kind: 'hidden' }));

// The pictures fill() replaces or removes, which are named in its image pass.
[[S.title, 'ClientLogo'], [S.maps.all, 'AllDonors'], [S.maps.major, 'MajorDonors'],
 [S.maps.regional, 'RegionalDonors'], [S.maps.local, 'LocalDonors']]
    .forEach(([slide, shape]) => wanted.push({ slide, shape, kind: 'image' }));
// Copied from the first gift-level slide onto the two beneath it.
[S.giftLevelAll, S.giftLevelMajor, S.giftLevelBelow].forEach(slide => {
    wanted.push({ slide, shape: 'Distribution by Gift Level', kind: 'copy' });
    wanted.push({ slide, shape: 'Legend', kind: 'copy' });
});
// Read for their geometry when a hidden neighbour has to be closed up.
wanted.push({ slide: S.retention, shape: 'ChartFrame', kind: 'geometry' });
for (let i = 1; i <= 7; i++) wanted.push({ slide: S.avgMedianGift, shape: 'GiftType' + i, kind: 'geometry' });
['Individuals', 'Family Foundations', 'Foundations', 'Corporations', 'Organizations']
    .forEach(shape => wanted.push({ slide: S.retention, shape, kind: 'geometry' }));
}

// ---- check ---------------------------------------------------------------
const seen = new Set();
const missing = [], notCharts = [], dupes = [];
wanted.forEach(w => {
    const key = w.slide + '\u0000' + w.shape;
    if (seen.has(key)) return;
    seen.add(key);
    const part = parts[w.slide - 1];
    if (!part) { missing.push({ ...w, why: 'no such slide' }); return; }
    const all = deck.findShapes(part, w.shape);
    if (!all.length) { missing.push({ ...w, why: 'not on the slide' }); return; }
    if (all.length > 1) dupes.push({ ...w, count: all.length });
    // A chart write needs a shape that carries a chart, not merely the name.
    if (w.kind === 'chart' && !deck.chartPartFor(part, w.shape)) notCharts.push(w);
});

function report(title, rows, line) {
    console.log('%s: %d', title, rows.length);
    rows.forEach(r => console.log('   ' + line(r)));
    if (rows.length) console.log('');
}
console.log('fill map writes to %d shapes across %d slides\n',
    seen.size, new Set(wanted.map(w => w.slide)).size);
report('missing', missing, r => `slide ${r.slide}  ${r.shape}  (${r.kind}) — ${r.why}`);
report('named more than once', dupes, r => `slide ${r.slide}  ${r.shape} ×${r.count} (${r.kind})`);
report('named but carries no chart', notCharts, r => `slide ${r.slide}  ${r.shape}`);

// Not a failure, but the list worth reading when a new deck lands.
const unwired = [];
parts.forEach((p, i) => {
    const slide = i + 1;
    deck.shapeNames(p).forEach(raw => {
        // shapeNames reports the name as the XML holds it, so "Month & Year"
        // comes back as "Month &amp; Year" and would read as unwired.
        const n = raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                     .replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        if (!n.trim() || seen.has(slide + '\u0000' + n)) return;
        if (/^(Text Placeholder|Slide Number|Rectangle|Group|Graphic|Trapezoid|Oval|Straight Connector|Right Triangle|Freeform|Picture|Round Same Side|TextBox|Card|Table|Chart \d)/.test(n)) return;
        if (/Circle$/.test(n)) return;
        unwired.push(slide + ': ' + n);
    });
});
console.log('template shapes the fill map never writes: %d', unwired.length);
if (process.env.VERBOSE) unwired.forEach(u => console.log('   ' + u));
else console.log('   (set VERBOSE=1 to list them)');

const bad = missing.length + notCharts.length + dupes.length;
console.log('\n%d problem%s', bad, bad === 1 ? '' : 's');
return bad;
}
