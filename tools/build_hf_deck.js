/*
 * build_hf_deck.js — the one-off surgery that turns the designed Hey
 * Fundraiser! 360° Analytics deck into a template the fill map can address.
 *
 * Run once, commit the result:
 *
 *   node tools/build_hf_deck.js <designed.pptx> templates/hf/HF_Analytics_Deck.pptx
 *
 * The same rule as tools/build_deck_2_0.js, for the same reason: never rename
 * by hand in PowerPoint, because names drift the moment a shape is copied or
 * grouped. Doing it here means the next revision of the design goes through
 * the same pass, and anything that has moved underneath us fails loudly
 * instead of quietly renaming whatever now sits in that slot.
 *
 * What makes this deck different from Alford's: it was rebuilt in Google
 * Slides, which exports every shape as "Google Shape;<id>;p<page>". Of the
 * 140 names Alford's fill map addresses, 25 survived. So the names have to be
 * put back, and there are two honest ways of doing it:
 *
 *   1. By carrying them across from Alford's own template. Most of the HF
 *      slides are Alford's slides re-skinned - the donor journey, the
 *      retention dials, the event spotlights - with every shape exactly where
 *      it was. A name is carried only when exactly one HF shape on the
 *      matching slide has the same kind, the same preset geometry and the
 *      same position and size, to the EMU, as the named Alford shape. Two
 *      candidates, or none, and the name is not carried: that is a shape the
 *      designer moved, and it is named explicitly below or not at all.
 *
 *   2. Explicitly, asserting the shape's current name AND its text. Used for
 *      everything the designer redrew, and for every text shape a value is
 *      written into, because a sample figure is the best evidence there is
 *      that it is the shape meant.
 *
 * Explicit names go first, so a carried name never lands on a shape that has
 * already been told what it is.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { Deck } = require(path.join(ROOT, 'alford_deck'));

const SRC = process.argv[2];
const OUT = process.argv[3];
const ALFORD = path.join(ROOT, 'templates/alford/Alford_Analytics_Deck_2.0.pptx');
if (!SRC || !OUT) {
    console.error('usage: node tools/build_hf_deck.js <designed.pptx> <out.pptx>');
    process.exit(2);
}

const deck = new Deck(new Uint8Array(fs.readFileSync(SRC)));
const alford = new Deck(new Uint8Array(fs.readFileSync(ALFORD)));
let edits = 0, problems = 0;

function fail(msg) { problems++; console.log('  FAIL  ' + msg); }
function did(msg) { edits++; console.log('  ok    ' + msg); }

// The designed deck has 34 slides. Every slide number below is the designed
// deck's - the third event spotlight and the comparison slide are added at the
// very end, so nothing above has to allow for them.
const DESIGNED_SLIDES = 34;
if (deck.slideParts().length !== DESIGNED_SLIDES) {
    console.log(`expected the designed deck's ${DESIGNED_SLIDES} slides, found ${deck.slideParts().length}`);
    process.exit(1);
}

function part(n) {
    const p = deck.slideParts()[n - 1];
    if (!p) throw new Error('no slide ' + n);
    return p;
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function textOf(sh) {
    return unxml((sh.xml.match(/<a:t>[^<]*<\/a:t>/g) || [])
        .map(t => t.replace(/<\/?a:t>/g, '')).join('').trim());
}
const kindOf = sh => (sh.xml.match(/^<p:(\w+)/) || [])[1];

// Rename the one shape of this name whose text matches, asserting there is
// exactly one. want is a string to match exactly, or a RegExp.
function rename(slide, name, want, newName, kind) {
    const p = part(slide);
    const all = deck.findShapes(p, name);
    const ok = t => (want instanceof RegExp ? want.test(t) : t === want);
    const hits = all.map((sh, i) => ({ i, sh, t: textOf(sh) })).filter(x => ok(x.t));
    if (hits.length !== 1) {
        return fail(`slide ${slide}: expected one "${name}" reading ${JSON.stringify(String(want))}, found ${hits.length}`
            + (all.length ? ' (texts: ' + all.map(textOf).map(s => JSON.stringify(s.slice(0, 40))).join(', ') + ')' : ''));
    }
    if (kind && kindOf(hits[0].sh) !== kind) {
        return fail(`slide ${slide}: "${name}" is a ${kindOf(hits[0].sh)}, expected a ${kind}`);
    }
    if (!deck.renameShapeAt(p, name, hits[0].i, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: "${name}" (${JSON.stringify(hits[0].t.slice(0, 40))}) -> ${newName}`);
}
// A chart has no text; it is identified by carrying a chart part at all.
function renameChart(slide, name, newName) {
    const p = part(slide);
    const all = deck.findShapes(p, name);
    if (all.length !== 1) return fail(`slide ${slide}: expected one "${name}", found ${all.length}`);
    if (!deck.chartPartFor(p, name)) return fail(`slide ${slide}: "${name}" carries no chart`);
    if (!deck.renameShapeAt(p, name, 0, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: chart "${name}" -> ${newName}`);
}
function renamePicture(slide, name, newName) {
    const p = part(slide);
    const all = deck.findShapes(p, name);
    if (all.length !== 1) return fail(`slide ${slide}: expected one "${name}", found ${all.length}`);
    if (kindOf(all[0]) !== 'pic') return fail(`slide ${slide}: "${name}" is not a picture`);
    if (!deck.renameShapeAt(p, name, 0, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: picture "${name}" -> ${newName}`);
}

// Put a placeholder back where the design carries a sample value, as 2.0's
// build did: the run is rewritten whole, against the text it is expected to
// hold, and the fill map then replaces the token inside it.
function tokenizeRun(slide, shape, runIndex, wantText, newText) {
    const p = part(slide);
    const xml = deck.xml(p);
    const sh = deck.findShapes(p, shape)[0];
    if (!sh) return fail(`slide ${slide}: no shape "${shape}"`);
    const runs = [];
    const re = /<a:t>([\s\S]*?)<\/a:t>/g;
    let m;
    while ((m = re.exec(sh.xml))) {
        runs.push({ start: m.index + 5, end: m.index + m[0].length - 6, text: unxml(m[1]) });
    }
    const r = runs[runIndex];
    if (!r) return fail(`slide ${slide}: ${shape} has no run ${runIndex} (${runs.length} runs)`);
    if (r.text !== wantText) {
        return fail(`slide ${slide}: ${shape} run ${runIndex} reads ${JSON.stringify(r.text)}, `
            + `expected ${JSON.stringify(wantText)}`);
    }
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const body = sh.xml.slice(0, r.start) + esc(newText) + sh.xml.slice(r.end);
    deck.setXml(p, xml.slice(0, sh.start) + body + xml.slice(sh.end));
    did(`slide ${slide}: ${shape} run ${runIndex} -> ${JSON.stringify(newText)}`);
}

// ---------------------------------------------------------------- slide 1
// "Confidentially Provided For:" over the client's logo. It and the first
// line of the privacy disclaimer were both exported as Google Shape;60;p1, so
// the text is what tells them apart. Named so the fill can take the label off
// with the logo: a client who sends no logo should not get a heading over a
// blank.
console.log('\nslide 1 - title');
renamePicture(1, 'Google Shape;57;p1', 'ClientLogo');
rename(1, 'Google Shape;60;p1', 'Confidentially Provided For:', 'ClientLogoLabel');

// ---------------------------------------------------------------- slide 3
console.log('\nslide 3 - about your analytics');
rename(3, 'Google Shape;102;p3', '9 Years', 'Fiscal Years Title');
rename(3, 'Google Shape;112;p3', '4,887', 'Constituents Title');
rename(3, 'Google Shape;134;p3', 'January - December', 'Fiscal Months Title');

// ---------------------------------------------------------------- slide 4
// Redrawn rather than re-skinned: three columns where Alford has a third
// "Beyond the Totals" of five. HF's "More Takeaways" holds two figures every
// client has and two that need the pilot's inputs - cost to raise a dollar
// (fundraising expenses) and median lifetime value (lifetime giving). Each of
// those two is a group of its own, icon and figure and label, which is what
// the fill removes when a client cannot supply it.
console.log('\nslide 4 - takeaways');
[['Google Shape;152;p4', '[CLIENT]',                                   'Client Name'],
 ['Google Shape;209;p4', 'Takeaways from FY25',                        'Takeaways Title'],
 ['Google Shape;210;p4', 'Comparison of Retained Donors FY24 to FY25', 'Retained Donors Title'],
 ['Google Shape;204;p4', '415',                                        'Unique Donors'],
 ['Google Shape;197;p4', '$789,594',                                   'Total Raised'],
 ['Google Shape;183;p4', '27%',                                        'Retention Rate'],
 ['Google Shape;191;p4', '$335,000 in Revenue',                        'Top 1% Donor Revenue'],
 ['Google Shape;169;p4', '53%',                                        'Small Gift Percentage'],
 ['Google Shape;176;p4', '75 Donors',                                  '5 Year Donors'],
 ['Google Shape;158;p4', '$109,021',                                   'Donor Increase Giving'],
 ['Google Shape;159;p4', 'Net gain from 68 donors who increased',      'Net Donor Gain'],
 ['Google Shape;164;p4', '$172,277',                                   'Donor Decrease Giving'],
 ['Google Shape;165;p4', 'Net loss from 98 donors who decreased',      'Net Donor Loss'],
 ['Takeaway 234',        '$4.15',                                      'BTT_CostToRaiseDollar'],
 ['Takeaway 232',        '$4.15Cost to Raise a Dollar',                'BTT_CostToRaiseDollar_Metric'],
 ['Takeaway 241',        '$789,594',                                   'BTT_MedianLifetimeValue'],
 ['Takeaway 242',        'Donor Lifetime Value',                       'BTT_MedianLifetimeValue_Label'],
 ['Takeaway 239',        '$789,594Donor Lifetime Value',               'BTT_MedianLifetimeValue_Metric']]
    .forEach(([from, text, to]) => rename(4, from, text, to));
// The donor counts sit in their own emphasised run, as on Alford's slide.
tokenizeRun(4, 'Net Donor Gain', 1, '68', 'AAA');
tokenizeRun(4, 'Net Donor Loss', 1, '98', 'AAA');

// "Donor Lifetime Value" over a median is the label claiming more than the
// figure does. The value is BTTMedianLifetimeValue - the median of what each
// donor has given over their lifetime - and the sample under it was simply a
// copy of Total Raised. Alford's slide says "Median Donor Lifetime Value",
// which is what it is, and the same correction 2.0's build made to
// "Recurring Gift Percentage": a right number under a wrong label is the
// failure nothing downstream catches.
console.log('\nslide 4 - a label that claims more than its figure');
// Each of those two groups draws its coloured circle, but the white glyph on
// top of it was exported as a loose picture beside the group, not in it. Take
// the group off and the glyph stays, white on white; move the group and the
// glyph stays behind. Named, so the fill can take each with its group - and
// asserted to sit inside its group's box, so the pairing is the design's.
[['Graphic 246', 'BTT_CostToRaiseDollar_Metric',   'BTT_CostToRaiseDollar_Icon'],
 ['Graphic 247', 'BTT_MedianLifetimeValue_Metric', 'BTT_MedianLifetimeValue_Icon']].forEach(function (r) {
    const p = part(4);
    const g = deck.shapeBox(p, r[1]), i = deck.shapeBox(p, r[0]);
    if (!g || !i) return fail(`slide 4: cannot place "${r[0]}" against ${r[1]}`);
    if (i.x < g.x || i.y < g.y || i.x + i.cx > g.x + g.cx || i.y + i.cy > g.y + g.cy) {
        return fail(`slide 4: "${r[0]}" does not sit inside ${r[1]}`);
    }
    renamePicture(4, r[0], r[2]);
});

(function () {
    const p = part(4);
    const WAS = 'Donor Lifetime Value', NOW = 'Median Donor Lifetime Value';
    const hits = deck.findShapes(p, 'BTT_MedianLifetimeValue_Label');
    if (hits.length !== 1) return fail('slide 4: no lifetime value label to correct');
    if (textOf(hits[0]) !== WAS) return fail(`slide 4: the label reads ${JSON.stringify(textOf(hits[0]))}`);
    if (!deck.setText(p, 'BTT_MedianLifetimeValue_Label', NOW)) return fail('slide 4: could not rewrite the label');
    did(`slide 4: ${JSON.stringify(WAS)} -> ${JSON.stringify(NOW)}`);
})();

// ---------------------------------------------------------------- slide 5
// Two doughnuts, the client's and the nation's. The client's is the one the
// "CLIENT" label sits inside, on the left half of the slide.
console.log('\nslide 5 - giving landscape');
rename(5, 'Google Shape;238;p5', 'FY25 Giving Compared to FY25 National Landscape', 'Title');
rename(5, 'Google Shape;242;p5', 'CLIENT', 'Client Name');
rename(5, 'Google Shape;241;p5', '$0.79 Million by source of contributions', 'Client Total Giving');
(function () {
    const p = part(5);
    const SLIDE_W = Number((deck.xml('ppt/presentation.xml').match(/<p:sldSz[^>]*cx="(\d+)"/) || [])[1]);
    const b = deck.shapeBox(p, 'Google Shape;237;p5');
    if (!b || b.x + b.cx / 2 >= SLIDE_W / 2) return fail('slide 5: Google Shape;237;p5 is not the left-hand doughnut');
    renameChart(5, 'Google Shape;237;p5', 'GivingbyConstituentcy');
})();

// ---------------------------------------------------------------- slide 6
// The national landscape's heading carries a year: written by the fill, so a
// calendar-year client reads 2025 here as everywhere else.
console.log('\nslide 6 - national landscape');
rename(6, 'Google Shape;252;p6', 'FY25 National Landscape', 'Landscape Title');

// ------------------------------------------------------------ slides 7, 8
// The two constituency stacks. The totals and changes above the bars carry
// across from Alford's slides 8 and 9 by position - all but one, which the
// designer nudged by a hair.
console.log('\nslides 7, 8 - constituency stacks');
renameChart(7, 'Google Shape;275;p7', 'RevenuebyConstituency');
renameChart(8, 'Google Shape;292;p8', 'RevenuebyConstituency');
rename(8, 'Google Shape;289;p8', '+10.0%', 'TPRYear4Change');

// ---------------------------------------------------------------- slide 9
console.log('\nslide 9 - constituency table');
rename(9, 'Google Shape;300;p9', /^FY21FY22FY23FY24FY25Individual\$801,246/, 'ConstituencyTable', 'graphicFrame');

// --------------------------------------------------------------- slide 10
console.log('\nslide 10 - revenue by fiscal year');
renameChart(10, 'Google Shape;306;p10', 'TotalRevenueandDonorChart');

// ----------------------------------------------------------- slides 12-14
// Each gift-level slide draws its own chart and legend, so all three are named
// - Alford's fill copied the first slide's onto the other two, and only ever
// wrote the years into the first legend.
console.log('\nslides 12-14 - gift levels');
[[12, 13, 344, 345, 348, 351, 354], [13, 14, 363, 364, 367, 370, 373],
 [14, 15, 382, 383, 386, 389, 392]].forEach(([slide, page, chart, legend, y3, y2, y1]) => {
    const G = n => `Google Shape;${n};p${page}`;
    renameChart(slide, G(chart), 'Distribution by Gift Level');
    rename(slide, G(legend), 'FY25FY24FY23', 'Legend');
    rename(slide, G(y3), 'FY25', 'Year3');
    rename(slide, G(y2), 'FY24', 'Year2');
    rename(slide, G(y1), 'FY23', 'Year1');
});

// ----------------------------------------------------------- slides 15-20
// The donor journey. The grid of figures and the timeline carry across from
// Alford's slides 17-22 below; the text is named here, by what it says.
//
// The base year's panel is not Alford's: the cohort is a big number at the
// top ("1,284 donors gave in FY20") and three stat rows under it, where
// Alford has four rows. So it takes the follow-up slides' BigNum and BigLbl,
// and rows 1 to 3.
console.log('\nslides 15-20 - donor journey text');
rename(15, 'Google Shape;613;p16', '1,284',                 '!!BigNum');
rename(15, 'Google Shape;614;p16', 'donors gave in FY20',   '!!BigLbl');
rename(15, 'Google Shape;615;p16', /^Each figure stands for 1 of every 100/, '!!Commentary');
rename(15, 'Google Shape;616;p16', '$3,863,179',            '!!StatVal1');
rename(15, 'Google Shape;617;p16', 'Total giving$207 average gift', '!!StatLbl1');
rename(15, 'Google Shape;618;p16', '$100',                  '!!StatVal2');
rename(15, 'Google Shape;619;p16', 'Median giftHalf gave $100 or more', '!!StatLbl2');
rename(15, 'Google Shape;620;p16', '791',                   '!!StatVal3');
rename(15, 'Google Shape;621;p16', 'Major gift donors62% of all donors', '!!StatLbl3');

// The five follow-up slides share a layout but not a single Google id, so the
// text is found by its role: the status label by its first words, the count
// by being the shape drawn immediately before that label, and checked to be a
// count. Every follow-up slide in HF carries all five statuses - including
// "Came back" on the first, which Alford's slide leaves out.
const STATUS = ['Gave more', 'Gave the same', 'Gave less', 'Came back', 'Lapsed'];
for (let slide = 16; slide <= 20; slide++) {
    const p = part(slide);
    const shapes = deck.shapeNames(p).map((n, i) => n)
        .filter(n => /^Google Shape;/.test(n))
        .map(n => ({ n, sh: deck.findShapes(p, n)[0] }))
        .filter(x => x.sh)
        .map(x => ({ n: x.n, t: textOf(x.sh) }));
    const one = (test, label) => {
        const hits = shapes.filter(x => test(x.t));
        if (hits.length !== 1) { fail(`slide ${slide}: expected one ${label}, found ${hits.length}`); return null; }
        return hits[0];
    };
    const big = one(t => /^\d+$/.test(t) && shapes.some(y => y.t === 'of every 100 still giving'
        && shapes.indexOf(y) === shapes.findIndex(z => z.t === t) + 1), 'big number');
    if (big) rename(slide, big.n, big.t, '!!BigNum');
    const lbl = one(t => t === 'of every 100 still giving', 'big-number label');
    if (lbl) rename(slide, lbl.n, lbl.t, '!!BigLbl');
    const com = one(t => /still giving|came back|stopped giving|outweighed|leveling off|steepest|scaled back|stepped up/i.test(t)
        && t.length > 40 && !/^Each figure/.test(t), 'commentary');
    if (com) rename(slide, com.n, com.t, '!!Commentary');
    const foot = one(t => /^Each figure represents about 1% of the/.test(t), 'footnote');
    if (foot) rename(slide, foot.n, foot.t, '!!Footnote');
    STATUS.forEach((s, k) => {
        const at = shapes.findIndex(x => x.t.indexOf(s) === 0 && (s !== 'Gave more' || !/the same/.test(x.t)));
        if (at < 1) return fail(`slide ${slide}: no "${s}" label`);
        if (!/^\d+$/.test(shapes[at - 1].t)) {
            return fail(`slide ${slide}: the shape before "${s}" reads ${JSON.stringify(shapes[at - 1].t)}, not a count`);
        }
        rename(slide, shapes[at - 1].n, shapes[at - 1].t, '!!Cnt' + k);
        rename(slide, shapes[at].n, shapes[at].t, '!!Lbl' + k);
    });
}
// The title on each. Alford's is a placeholder with no position of its own,
// so it cannot be carried; HF's is a plain text box.
[[15, 397, 16], [16, 627, 17], [17, 871, 18], [18, 1115, 19], [19, 1359, 20], [20, 1603, 21]]
    .forEach(([slide, id, page]) => rename(slide, `Google Shape;${id};p${page}`,
        'Donor Journey FY20 through FY25', '!!Title'));
// The journey's slide names, as 2.0 sets them: free to set, and they let a
// macro find the slides by name rather than position.
for (let i = 0; i <= 5; i++) {
    if (deck.setSlideName(part(15 + i), 'DonorJourney_Y' + i)) did(`slide ${15 + i}: named DonorJourney_Y${i}`);
    else fail(`slide ${15 + i}: could not set slide name`);
}

// --------------------------------------------------------------- slide 21
// Three of the five change badges share their child coordinates exactly, so
// position alone cannot tell them apart; the sample figure can.
console.log('\nslide 21 - retention');
rename(21, 'Google Shape;1857;p22', 'FY25', 'FYBox');
rename(21, 'Google Shape;1862;p22', '-11%', 'OrganizationsChange');
rename(21, 'Google Shape;1870;p22', '-5%',  'CorporationsChange');
rename(21, 'Google Shape;1878;p22', '-24%', 'FoundationsChange');
// The percentage inside each dial. The designer named these, and each sits
// exactly over an empty text box of the same size, so neither position nor a
// Google id picks them out - their own names and figures do.
[['Retention 43% label', '43%', 'OrganizationsLabel'], ['Retention 37% label', '37%', 'CorporationsLabel'],
 ['Retention 33% label', '33%', 'FoundationsLabel'], ['Retention 29% label', '29%', 'FamilyFoundationsLabel'],
 ['Retention 25% label', '25%', 'IndividualsLabel']]
    .forEach(([from, text, to]) => rename(21, from, text, to));

// --------------------------------------------------------------- slide 24
// Redesigned: a fiscal-year heading, four lines of findings, and one bar
// chart of three years of board giving.
console.log('\nslide 24 - board giving');
rename(24, 'Google Shape;1938;p25', 'FY25', 'BoardFY');
rename(24, 'Google Shape;1937;p25',
    '10.2% of Total Giving100% Board Participation$80,928 Total Board Giving$4,250 Median Board Gift',
    'BoardFindings');
renameChart(24, 'Google Shape;1936;p25', 'chtBoardTotal');

// ----------------------------------------------------------- slides 25-26
console.log('\nslides 25, 26 - event spotlights');
rename(25, 'Google Shape;1946;p26', 'Event Spotlight | Annual Gala', 'S18_EventName');
rename(25, 'Google Shape;1958;p26', 'FY25 Findings', 'S18_FYBox');
renameChart(25, 'Google Shape;1947;p26', 'S18_Chart');
rename(26, 'Google Shape;1978;p27', 'Event Spotlight | Golf Tournament', 'S19_EventName');
rename(26, 'Google Shape;1976;p27', 'FY25 Findings', 'S19_FYBox');
renameChart(26, 'Google Shape;1980;p27', 'S19_Chart');

// --------------------------------------------------------------- slide 27
console.log('\nslide 27 - donor spotlight');
rename(27, 'Google Shape;1988;p28', 'FY25 Findings', 'S21_FYBox');
rename(27, 'Google Shape;1989;p28', /^Season Ticket HoldersAverage Season Ticket Holder revenue is \$3,598\./,
    'S21_FindingsBox');
renameChart(27, 'Google Shape;1987;p28', 'S21_Chart');
// The same four sentences a spotlight as Alford's, one per run, so the same
// tokens go back in the same places.
[[1, 'Season Ticket Holder', 'Season Ticket Holders', '$3,598', '15%', '25%', '5%',
  ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']],
 [2, 'Ticket', 'Ticket', '$2,470', '5%', '28%', '8%',
  ['FFF', 'GGG', 'HHH', 'III', 'JJJ']]]
    .forEach(function (s) {
        const base = s[0] === 1 ? 1 : 6;      // run 0 and run 5 are the names
        const one = s[1], many = s[2], avg = s[3], ret = s[4], mult = s[5], rev = s[6], t = s[7];
        tokenizeRun(27, 'S21_FindingsBox', base,
            'Average ' + one + ' revenue is ' + avg + '.',
            'Average ' + one + ' revenue is ' + t[0] + '.');
        tokenizeRun(27, 'S21_FindingsBox', base + 1,
            'Retention rate for ' + many + ' donors is ' + ret + '.',
            'Retention rate for ' + many + ' donors is ' + t[1] + '.');
        tokenizeRun(27, 'S21_FindingsBox', base + 2,
            mult + ' of retained ' + one + ' donors gave multiple gifts in FY25.',
            t[2] + ' of retained ' + one + ' donors gave multiple gifts in ' + t[3] + '.');
        tokenizeRun(27, 'S21_FindingsBox', base + 3,
            one + ' revenue accounts for ' + rev + ' of total philanthropic revenue.'
                + (s[0] === 2 ? ' ' : ''),
            one + ' revenue accounts for ' + t[4] + ' of total philanthropic revenue.'
                + (s[0] === 2 ? ' ' : ''));
    });

// ----------------------------------------------------------- slides 28-31
console.log('\nslides 28-31 - donor maps');
[[28, 'Google Shape;1998;p29', 'AllDonors'], [29, 'Google Shape;2006;p30', 'MajorDonors'],
 [30, 'Google Shape;2015;p31', 'RegionalDonors'], [31, 'Google Shape;2024;p32', 'LocalDonors']]
    .forEach(([slide, from, to]) => renamePicture(slide, from, to));
[[28, 'Google Shape;1995;p29', 'National Footprint of FY25 Donors'],
 [29, 'Google Shape;2003;p30', 'National Footprint of FY25 Major Gift Donors'],
 [30, 'Google Shape;2012;p31', 'Regional Footprint of FY25 Donors'],
 [31, 'Google Shape;2021;p32', 'Local Footprint of FY25 Donors']]
    .forEach(([slide, from, text]) => rename(slide, from, text, 'Title'));

// ------------------------------------------- carried across from Alford
// What is left - the hundred figures on each journey slide, the timeline, the
// retention dials, the constituency totals, the event figures - sits exactly
// where Alford's template has it. Carried only on an exact, unique match.
console.log('\ncarried across from Alford 2.0 by position');
(function () {
    // HF slide <- Alford 2.0 slide, for the slides HF re-skinned rather than
    // redrew. Slide 4, 5, 9, 10, 24 and 27 are absent on purpose: they were
    // redrawn, and are named in full above.
    const PAIRS = [[7, 8], [8, 9], [11, 13], [12, 14], [13, 15], [14, 16],
                   [15, 17], [16, 18], [17, 19], [18, 20], [19, 21], [20, 22],
                   [21, 23], [22, 24], [23, 25], [25, 27], [26, 28]];
    // Names PowerPoint hands out, which mean nothing and are not carried.
    const DEFAULT = /^(Google Shape|Text Placeholder|Slide Number|Rectangle|Group|Graphic|Trapezoid|Oval|Straight Connector|Right Triangle|Freeform|Picture|Round Same Side|TextBox|Card|Table \d|Chart \d)/;
    function sig(sh) {
        const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sh.xml);
        const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sh.xml);
        if (!off || !ext) return null;
        return [kindOf(sh), (sh.xml.match(/prstGeom prst="(\w+)"/) || [])[1] || '',
                off[1], off[2], ext[1], ext[2]].join('|');
    }
    function shapesOf(d, p) {
        const seen = {}, out = [];
        d.shapeNames(p).forEach(raw => {
            const k = seen[raw] = (seen[raw] || 0); seen[raw]++;
            const sh = d.findShapes(p, unxml(raw))[k];
            if (sh) out.push({ name: unxml(raw), k, sig: sig(sh) });
        });
        return out;
    }
    let carried = 0, unmatched = 0, ambiguous = 0;
    PAIRS.forEach(([h, a]) => {
        const hp = part(h), ap = alford.slideParts()[a - 1];
        const have = new Set(deck.shapeNames(hp).map(unxml));
        // Read once: a Google Shape name is unique on its slide but for a
        // stray few, and a rename changes the name and never the signature.
        //
        // Every shape on the slide is in the pool, named or not, so a match
        // is unique against the whole slide: a designer's own twin of the
        // shape - slide 21 has an empty text box exactly under each dial's
        // percentage - makes the match ambiguous instead of letting the name
        // land on whichever of the two is a Google Shape. Only a Google Shape
        // can receive a name.
        const pool = shapesOf(deck, hp);
        const bySig = {};
        pool.forEach(x => { (bySig[x.sig] = bySig[x.sig] || []).push(x); });
        shapesOf(alford, ap).forEach(s => {
            if (DEFAULT.test(s.name) || /Circle$/.test(s.name) || !s.sig) return;
            if (have.has(s.name)) return;                 // named explicitly above
            // The journey's status keys are not carried. Nothing writes to
            // them, and HF's first follow-up slide has a Came back row that
            // Alford's lacks, so Alford's fourth key - Lapsed - sits exactly
            // where HF's Came back key does.
            if (/^!!Key/.test(s.name)) return;
            const cands = (bySig[s.sig] || []).filter(x => !x.taken);
            if (cands.length === 0) { unmatched++; return; }
            if (cands.length > 1) { ambiguous++; return; }
            const c = cands[0];
            if (!/^Google Shape;/.test(c.name)) { unmatched++; return; }
            // Only by occurrence when the name really is shared; a unique
            // name is renamed as itself.
            const k = deck.findShapes(hp, c.name).length > 1 ? c.k : 0;
            if (deck.renameShapeAt(hp, c.name, k, s.name)) { carried++; have.add(s.name); c.taken = true; }
            else fail(`slide ${h}: could not carry ${s.name}`);
        });
    });
    did(`${carried} names carried; ${unmatched} Alford names with no exact match and ${ambiguous} with `
        + 'more than one were left alone - anything the fill needs among them is named above, '
        + 'and test/alford/shapenames.js fails on any it still cannot find');
})();

// ------------------------------------------- hand-placed chart data labels
// The designer nudged individual labels on the constituency stacks into place
// against the sample client's bar heights. A real client's bars differ, so the
// nudge lands a label in the middle of a band. Cleared, so only the
// automation moves a label - the same as 2.0's build.
console.log('\nhand-placed data labels');
[[7, 'RevenuebyConstituency'], [8, 'RevenuebyConstituency'],
 [25, 'S18_Chart'], [26, 'S19_Chart']].forEach(function (pair) {
    const cp = deck.chartPartFor(part(pair[0]), pair[1]);
    if (!cp) return fail(`slide ${pair[0]}: ${pair[1]} has no chart`);
    const xml = deck.xml(cp);
    let cleared = 0;
    const cut = xml.replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, function (lbl) {
        const out = lbl.replace(/<c:layout>[\s\S]*?<\/c:layout>/, '<c:layout/>');
        if (out !== lbl) cleared++;
        return out;
    });
    if (cleared) deck.setXml(cp, cut);
    did(`slide ${pair[0]}: ${cleared} hand-placed label${cleared === 1 ? '' : 's'} reset on ${pair[1]}`);
});

// ------------------------------------------------- cents on one series
// Every figure in the deck is whole dollars except the event charts' Gift
// Revenue, which carries a two-decimal format - "$250.00" on a bar beside
// "$138,017". Squared off, as 2.0's build does.
console.log('\ncurrency formats');
(function () {
    let fixed = 0, charts = 0;
    [[25, 'S18_Chart'], [26, 'S19_Chart']].forEach(function (pair) {
        const cp = deck.chartPartFor(part(pair[0]), pair[1]);
        if (!cp) return fail(`slide ${pair[0]}: ${pair[1]} has no chart`);
        const xml = deck.xml(cp);
        const out = xml.replace(/<c:formatCode>[^<]*<\/c:formatCode>/g, function (fc) {
            if (!/0\.00/.test(fc)) return fc;
            fixed++;
            return '<c:formatCode>"$"#,##0</c:formatCode>';
        });
        if (out !== xml) { deck.setXml(cp, out); charts++; }
    });
    did(`${fixed} two-decimal currency format${fixed === 1 ? '' : 's'} squared off on ${charts} chart${charts === 1 ? '' : 's'}`);
})();

// ------------------------------------- label defaults on the slide 7 stack
// The designer darkened the Family Foundation bars to navy and whitened their
// labels point by point, leaving the series' own default dark - and left the
// Estate series' figures in "General" where its neighbours are whole dollars.
// The fill rewrites the points, so the point labels go and the defaults show:
// dark figures on navy, and "420499" between "$232,953" and the navy band.
// The designer's own choices are promoted to the series, asserting each is
// what the design shows before changing it.
console.log('\nlabel defaults');
(function () {
    const cp = deck.chartPartFor(part(7), 'RevenuebyConstituency');
    if (!cp) return fail('slide 7: RevenuebyConstituency has no chart');
    let xml = deck.xml(cp);
    const series = name => (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [])
        .filter(s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1] === name);
    const ff = series('Family Foundation');
    if (ff.length !== 1) return fail('slide 7: no single Family Foundation series');
    const labels = (/<c:dLbls>[\s\S]*?<\/c:dLbls>/.exec(ff[0]) || [''])[0];
    const points = labels.match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g) || [];
    const pointColors = points.map(p => (/<a:rPr[^>]*>\s*<a:solidFill>\s*<a:schemeClr val="([^"]*)"/.exec(p) || [])[1]);
    // the series' own settings follow its last point label
    const cut = labels.lastIndexOf('</c:dLbl>') + '</c:dLbl>'.length;
    const own = labels.slice(cut);
    const def = /(<a:defRPr[^>]*>\s*<a:solidFill>\s*<a:schemeClr val=")([^"]*)(")/.exec(own);
    if (!points.length || pointColors.some(c => c !== 'bg1')) {
        fail('slide 7: Family Foundation labels are not all white in the design: ' + pointColors.join(','));
    } else if (!def || def[2] !== 'tx1') {
        fail('slide 7: Family Foundation default label colour is ' + (def && def[2]) + ', expected tx1');
    } else {
        const fixed = labels.slice(0, cut) + own.replace(def[0], def[1] + 'bg1' + def[3]);
        xml = xml.replace(ff[0], () => ff[0].replace(labels, () => fixed));
        did('slide 7: Family Foundation labels white by default, as the design draws them');
    }
    const est = series('Estate');
    const fc = est.length === 1 && /<c:val>[\s\S]*?<c:formatCode>([^<]*)<\/c:formatCode>/.exec(est[0]);
    if (!fc || fc[1] !== 'General') {
        fail('slide 7: Estate values are not the lone "General" format: ' + (fc && fc[1]));
    } else {
        const money = fc[0].replace('<c:formatCode>General<', () => '<c:formatCode>"$"#,##0<');
        xml = xml.replace(est[0], () => est[0].replace(fc[0], () => money));
        did('slide 7: Estate figures in whole dollars, like Individual and Family Foundation');
    }
    deck.setXml(cp, xml);
})();

// ----------------------------------------------------- notes and comments
// Google Slides exports a speaker-notes page for every slide that had one.
// None of it is for a client, and a notes page travels with the file whether
// or not anybody opens the notes pane.
console.log('\nnotes and comments');
(function () {
    let notes = 0, comments = 0;
    deck.slideParts().forEach(function (p) {
        const body = deck.xml(p);
        if (body !== null) {
            const cleaned = body.replace(
                /<p:ext uri="\{6950BFC3-D8DA-4A85-94F7-54DA5524770B\}">[\s\S]*?<\/p:ext>/g, '')
                .replace(/<p:extLst><\/p:extLst>/g, '');
            if (cleaned !== body) deck.setXml(p, cleaned);
        }
        const relsPart = 'ppt/slides/_rels/' + p.split('/').pop() + '.rels';
        const rels = deck.xml(relsPart);
        if (rels === null) return;
        const cut = rels.replace(
            /<Relationship\b[^>]*Type="[^"]*\/(?:notesSlide|comments|modernComments)"[^>]*\/>/g,
            function (m) { if (/notesSlide/.test(m)) notes++; else comments++; return ''; });
        if (cut !== rels) deck.setXml(relsPart, cut);
    });
    did(`${notes} notes pages and ${comments} comment threads detached`);
})();

// ------------------------------------------------------------ polish
// Duke's review of the first built deck, 21 Dec 2026.

// The colour tabs - the icon tabs on slide 3, the change tabs and the FY tab
// on slide 21 - fold over the card's edge, and the fold is a trapezoid or a
// pair of small triangles behind the tab. Where the designer drew the fold
// darker than its tab ("Counting & Accounting", "What's Not Included",
// "Historical Retention", Organizations) it reads as a fold. Elsewhere the
// fold is the tab's own colour, so the tab looks pasted on - or, under
// Individuals, lighter than the tab. Every fold that is not already darker
// becomes its tab's colour 35% darker, the step the designer's own folds take.
console.log('\npolish - folds a shade darker than their tabs');
(function () {
    const THEME = {};
    const theme = deck.xml('ppt/theme/theme1.xml') || '';
    theme.replace(/<a:(accent\d)><a:srgbClr val="([0-9A-F]{6})"/g, (m, k, v) => { THEME[k] = v; return m; });
    const hexOf = fill => {
        const s = /<a:srgbClr val="([0-9A-F]{6})"\/>/.exec(fill);
        if (s) return s[1];
        const t = /<a:schemeClr val="(accent\d)"\/>/.exec(fill);
        return t ? THEME[t[1]] : null;
    };
    // HSL lightness times k, hue and saturation kept.
    const darker = (hex, k) => {
        const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
        const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
        const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let h = 0;
        if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        if (h < 0) h += 6;
        const L = l * k, C = (1 - Math.abs(2 * L - 1)) * s, X = C * (1 - Math.abs(h % 2 - 1)), m = L - C / 2;
        const [R, G, B] = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X]
            : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
        return [R, G, B].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
    };
    const lightness = hex => {
        const v = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
        return (Math.max(...v) + Math.min(...v)) / 510;
    };
    const fillOf = sh => (/<p:spPr>[\s\S]*?(<a:solidFill>[\s\S]*?<\/a:solidFill>)/.exec(sh.xml) || [])[1];

    // [slide, tab, its folds, the fold colour the design has now]
    const TABS = [
        [3, 'Google Shape;107;p3', ['Google Shape;106;p3'], '272D40'],
        [3, 'Google Shape;117;p3', ['Google Shape;116;p3'], 'BA2785'],
        [3, 'Google Shape;123;p3', ['Google Shape;122;p3'], 'BBA16F'],
        [3, 'Google Shape;143;p3', ['Google Shape;142;p3'], '2B2B2B'],
        [21, 'FYBox', ['Google Shape;1858;p22', 'Google Shape;1859;p22'], '272D40'],
        [21, 'CorporationsChange', ['Google Shape;1871;p22', 'Google Shape;1872;p22'], 'BA2785'],
        [21, 'FoundationsChange', ['Google Shape;1879;p22', 'Google Shape;1880;p22'], 'BBA16F'],
        [21, 'FamilyFoundationChange', ['Google Shape;1887;p22', 'Google Shape;1888;p22'], 'BBA16F'],
        [21, 'IndividualsChange', ['Google Shape;1895;p22', 'Google Shape;1896;p22'], 'BA2785'],
    ];
    // and the ones the designer already folded darker, left alone - checked,
    // so a redesign that changes them is noticed rather than missed
    const ALREADY = [
        [3, 'Google Shape;126;p3', 'Google Shape;125;p3'], [3, 'Google Shape;133;p3', 'Google Shape;132;p3'],
        [21, 'OrganizationsChange', 'Google Shape;1863;p22'], [21, 'Google Shape;1852;p22', 'Google Shape;1853;p22'],
    ];
    const one = (slide, name) => {
        const all = deck.findShapes(part(slide), name);
        if (all.length !== 1) { fail(`slide ${slide}: expected one "${name}", found ${all.length}`); return null; }
        return all[0];
    };
    ALREADY.forEach(([slide, tabName, foldName]) => {
        const tab = one(slide, tabName), fold = one(slide, foldName);
        if (!tab || !fold) return;
        const t = hexOf(fillOf(tab) || ''), f = hexOf(fillOf(fold) || '');
        if (!t || !f || !(lightness(f) < lightness(t))) {
            fail(`slide ${slide}: ${foldName} (${f}) was expected darker than its tab ${tabName} (${t})`);
        }
    });
    TABS.forEach(([slide, tabName, folds, was]) => {
        const tab = one(slide, tabName);
        if (!tab) return;
        if (!/round2SameRect/.test(tab.xml)) return fail(`slide ${slide}: ${tabName} is not a tab shape`);
        const tabHex = hexOf(fillOf(tab) || '');
        if (!tabHex) return fail(`slide ${slide}: ${tabName} has no solid fill`);
        const to = darker(tabHex, 0.65);
        folds.forEach(foldName => {
            const fold = one(slide, foldName);
            if (!fold) return;
            if (!/prst="(trapezoid|rtTriangle)"/.test(fold.xml)) return fail(`slide ${slide}: ${foldName} is not a fold shape`);
            const fill = fillOf(fold);
            if (!fill || hexOf(fill) !== was) {
                return fail(`slide ${slide}: ${foldName} is ${fill && hexOf(fill)}, expected ${was}`);
            }
            const xml = deck.xml(part(slide));
            const body = fold.xml.replace(fill, '<a:solidFill><a:srgbClr val="' + to + '"/></a:solidFill>');
            deck.setXml(part(slide), xml.slice(0, fold.start) + body + xml.slice(fold.end));
        });
        did(`slide ${slide}: ${tabName} (${tabHex}) folds ${was} -> ${to}`);
    });
})();

// Slide 2's six cards are sized for the design's sample wording in Google
// Slides' rendering of Montserrat. PowerPoint sets Montserrat wider, and the
// Growth card ran out of its grey box, with Loyalty touching the bottom.
// Every card steps down together so the six stay alike: heading, the italic
// list of measures, and the body.
console.log('\npolish - slide 2 card text');
(function () {
    const CARDS = ['Google Shape;73;p2', 'Google Shape;77;p2', 'Google Shape;81;p2',
                   'Google Shape;85;p2', 'Google Shape;89;p2', 'Google Shape;93;p2'];
    const SIZES = { 1200: 1100, 900: 800, 1000: 900 };
    CARDS.forEach(name => {
        const all = deck.findShapes(part(2), name);
        if (all.length !== 1) return fail(`slide 2: expected one "${name}", found ${all.length}`);
        const sh = all[0];
        const found = [...new Set((sh.xml.match(/\bsz="(\d+)"/g) || []).map(s => s.slice(4, -1)))].sort();
        if (found.join() !== '1000,1200,900') return fail(`slide 2: ${name} has sizes ${found.join()}, expected 1000,1200,900`);
        const xml = deck.xml(part(2));
        const body = sh.xml.replace(/\bsz="(\d+)"/g, (m, v) => 'sz="' + SIZES[v] + '"');
        deck.setXml(part(2), xml.slice(0, sh.start) + body + xml.slice(sh.end));
        did(`slide 2: ${name} ${JSON.stringify(textOf(sh).slice(0, 28))} 12/9/10pt -> 11/8/9pt`);
    });
})();

// Retention by Gift Level labels its bars at 12pt, as large as its axis, and
// three bars a level with a label each crowd the slide.
console.log('\npolish - retention by gift level labels');
(function () {
    const cp = deck.chartPartFor(part(22), 'RetentionByAmount');
    if (!cp) return fail('slide 22: RetentionByAmount has no chart');
    const xml = deck.xml(cp);
    let n = 0;
    const out = xml.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/g, function (lbls) {
        if (!/<c:showVal val="1"\/>/.test(lbls)) return lbls;
        return lbls.replace(/\bsz="1200"/g, () => { n++; return 'sz="1000"'; });
    });
    if (n !== 3) return fail(`slide 22: expected 12pt labels on three series, found ${n}`);
    deck.setXml(cp, out);
    did('slide 22: data labels 12pt -> 10pt on all three years');
})();

// The footnote's rule was one nothing uses: the chart and the panel beside it
// count a donor as Recovered after a single year away (Duke, 23 Dec 2026).
console.log('\nslide 23 - what Recovered means');
(function () {
    const NAME = 'Google Shape;1089;p18';
    const WAS = 'Recovered donors are lapsed for 2+ years and come back to give.';
    const NOW = 'Recovered donors lapsed for a year or more and came back to give.';
    const all = deck.findShapes(part(23), NAME);
    if (all.length !== 1) return fail(`slide 23: expected one "${NAME}", found ${all.length}`);
    const sh = all[0];
    if (sh.xml.split(WAS).length !== 2) return fail(`slide 23: ${NAME} does not say ${JSON.stringify(WAS)} once, in one run`);
    const xml = deck.xml(part(23));
    deck.setXml(part(23), xml.slice(0, sh.start) + sh.xml.replace(WAS, NOW) + xml.slice(sh.end));
    did(`slide 23: ${JSON.stringify(NOW)}`);
})();

// ------------------------------------------------------------- slide 27
// A third event spotlight, cloned from the second, as 2.0's build does: the
// flow fills as many as the client designated and deletes the rest, so the
// slide has to exist to be deleted. Last, so every slide number above is the
// designed deck's.
console.log('\nslide 27 - a third event spotlight');
(function () {
    const added = deck.cloneSlideAfter(26);
    if (added !== 27) return fail('cloning slide 26 put the copy at ' + added + ', expected 27');
    did('slide 26 cloned to slide 27');
    const p27 = part(27);
    deck.shapeNames(p27).filter(n => n.startsWith('S19_')).forEach(n => {
        const to = 'S20_' + n.slice(4);
        if (deck.renameShapeAt(p27, n, 0, to)) did(`slide 27: ${n} -> ${to}`);
        else fail(`slide 27: rename ${n} failed`);
    });
})();

// ------------------------------------------------------------- slide 23
// "How [client] compares" (Duke, 29 Dec 2026; OPEN_ITEMS.md): the client's
// figures against its peers. The designed deck has no such slide, so it is
// built here from Retention by Gift Level - its title, page numbers and
// layout, without its chart - and goes right after it. After slide 27's
// clone, so every number above is still the designed deck's; every slide past
// 22 is one further on from here, which is how hf_deck_fill.js counts them.
//
// Six rows, each a group so a row the client cannot fill comes off whole and
// the rest close up. A group's own coordinates are the slide's, so the fill
// places a band or a dot inside it without converting anything. The sample
// text is what the fill replaces: a figure that survives reads as a sample.
console.log('\nslide 23 - how the client compares');
(function () {
    const TITLE = 'Google Shape;1907;p23';
    const src = part(22);
    const was = deck.findShapes(src, TITLE);
    if (was.length !== 1 || textOf(was[0]) !== 'Retention by Gift Level') {
        return fail(`slide 22: expected one "${TITLE}" reading "Retention by Gift Level"`);
    }
    const added = deck.cloneSlideAfter(22);
    if (added !== 23) return fail('cloning slide 22 put the copy at ' + added + ', expected 23');
    const p = part(23);
    if (!deck.chartPartFor(p, 'RetentionByAmount')) return fail('slide 23: the copy has no RetentionByAmount to take off');
    deck.removeShape(p, 'RetentionByAmount');
    // the chart's own parts go when the deck is saved, once nothing points at them
    const relsPart = 'ppt/slides/_rels/' + p.split('/').pop() + '.rels';
    const rels = deck.xml(relsPart);
    const cut = rels.replace(/<Relationship\b[^>]*Type="[^"]*\/chart"[^>]*\/>/g, '');
    if (cut === rels) return fail('slide 23: no chart relationship to take off');
    deck.setXml(relsPart, cut);
    if (!deck.renameShapeAt(p, TITLE, 0, 'CompareTitle')) return fail('slide 23: rename title failed');
    deck.setText(p, 'CompareTitle', 'How Client Name compares');

    const PLUM = '56153C', MAGENTA = 'BA2785', INK = '2B2B2B', GREY = '595959';
    // HF's tan (BBA16F) at a quarter and at three quarters
    const WIDE = 'EEE7DB', MIDDLE = 'CCB993';
    let id = Math.max(...[...deck.xml(p).matchAll(/<p:cNvPr id="(\d+)"/g)].map(m => Number(m[1])));
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const box = (x, y, cx, cy) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
    const face = '<a:latin typeface="Montserrat"/><a:ea typeface="Montserrat"/><a:cs typeface="Montserrat"/><a:sym typeface="Montserrat"/>';
    function words(name, x, y, cx, cy, s, o) {
        const props = `lang="en-US" sz="${o.size}"${o.bold ? ' b="1"' : ''}${o.italic ? ' i="1"' : ''} dirty="0"`;
        return `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
            + `<p:spPr>${box(x, y, cx, cy)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>`
            + `<p:txBody><a:bodyPr wrap="${o.wrap || 'square'}" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${o.anchor || 'ctr'}" anchorCtr="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>`
            + `<a:p><a:pPr marL="0" indent="0" algn="${o.align || 'l'}"><a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/></a:pPr>`
            + `<a:r><a:rPr ${props}><a:solidFill><a:srgbClr val="${o.color}"/></a:solidFill>${face}</a:rPr><a:t>${esc(s)}</a:t></a:r></a:p></p:txBody></p:sp>`;
    }
    function solid(name, prst, x, y, cx, cy, fill, line) {
        return `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
            + `<p:spPr>${box(x, y, cx, cy)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>`
            + (line ? `<a:ln w="15875"><a:solidFill><a:srgbClr val="${line}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>')
            + '</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>';
    }

    const LEFT = 609600, WIDTH = 7924800;
    const out = [words('CompareSubtitle', LEFT, 1216000, WIDTH, 400000,
        'FY2026, among 14 organizations that Hey Fundraiser! has worked with', { size: 1100, color: GREY, anchor: 't' })];

    // The key: what a band, a tick and a dot are.
    const KY = 1810000;
    out.push(solid('CompareKeyDot', 'ellipse', 2480000, KY - 62000, 124000, 124000, MAGENTA),
        words('CompareKeyClient', 2650000, KY - 90000, 950000, 180000, 'Your figure', { size: 800, color: GREY }),
        solid('CompareKeyTick', 'rect', 3560000, KY - 75000, 25400, 150000, PLUM),
        words('CompareKeyMedian', 3640000, KY - 90000, 1000000, 180000, 'Peer median', { size: 800, color: GREY }),
        solid('CompareKeyMiddle', 'rect', 4590000, KY - 50000, 230000, 100000, MIDDLE),
        words('CompareKeyHalf', 4870000, KY - 90000, 1200000, 180000, 'Middle half of peers', { size: 800, color: GREY }),
        solid('CompareKeyWide', 'rect', 6190000, KY - 50000, 230000, 100000, WIDE),
        words('CompareKeyEighty', 6470000, KY - 90000, 1500000, 180000, 'Middle 80% of peers', { size: 800, color: GREY }));

    // Rows are drawn evenly down the slide; the fill spaces the ones it keeps.
    const TOP = 2040000, PITCH = 620000, TALL = 560000;
    const TRACK = { x: 2480000, cx: 3360000 };
    const ROWS = [['Donor retention', 'share who gave again'], ['Median gift', 'per donor'],
                  ['New donors', 'share of donors'], ['Revenue per donor', 'average for the year'],
                  ['Top 1% share', 'of revenue; lower is better'], ['Cost to raise $1', 'lower is better']];
    ROWS.forEach(([label, note], i) => {
        const n = 'Compare' + (i + 1), y = TOP + PITCH * i, mid = y + TALL / 2;
        const at = f => Math.round(TRACK.x + TRACK.cx * f);
        out.push(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${++id}" name="${n}_Row"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
            + `<p:grpSpPr><a:xfrm><a:off x="${LEFT}" y="${y}"/><a:ext cx="${WIDTH}" cy="${TALL}"/>`
            + `<a:chOff x="${LEFT}" y="${y}"/><a:chExt cx="${WIDTH}" cy="${TALL}"/></a:xfrm></p:grpSpPr>`
            + words(n + '_Label', LEFT, mid - 200000, 1780000, 220000, label, { size: 1200, bold: true, color: PLUM, anchor: 'b' })
            + words(n + '_Note', LEFT, mid + 35000, 1780000, 160000, note, { size: 800, color: GREY, anchor: 't' })
            + solid(n + '_Track', 'rect', TRACK.x, mid - 6350, TRACK.cx, 12700, 'D9D9D9')
            + solid(n + '_Wide', 'rect', at(0.12), mid - 75000, at(0.88) - at(0.12), 150000, WIDE)
            + solid(n + '_Middle', 'rect', at(0.3), mid - 75000, at(0.7) - at(0.3), 150000, MIDDLE)
            + solid(n + '_Median', 'rect', at(0.5) - 12700, mid - 110000, 25400, 220000, PLUM)
            + solid(n + '_Dot', 'ellipse', at(0.6) - 95000, mid - 95000, 190000, 190000, MAGENTA, 'FFFFFF')
            + words(n + '_DotValue', at(0.6) - 400000, mid - 265000, 800000, 150000, '000', { size: 900, bold: true, color: MAGENTA, align: 'ctr' })
            + words(n + '_MedianValue', at(0.5) - 400000, mid + 125000, 800000, 140000, '000', { size: 800, color: GREY, align: 'ctr' })
            + words(n + '_Value', 6200000, mid - 130000, 860000, 260000, '000', { size: 1400, bold: true, color: PLUM, wrap: 'none' })
            + words(n + '_Verdict', 7080000, mid - 200000, 1454400, 400000, 'In line with peers', { size: 1000, color: INK })
            + '</p:grpSp>');
    });
    out.push(words('CompareFooter', LEFT, 5850000, WIDTH, 320000,
        'Peers are other organizations Hey Fundraiser! has worked with.', { size: 800, italic: true, color: GREY, anchor: 't' }));

    const xml = deck.xml(p);
    deck.setXml(p, xml.replace('</p:spTree>', () => out.join('') + '</p:spTree>'));
    // every shape is there, once, saying what was written
    const EXPECT = [['CompareTitle', 'How Client Name compares'], ['CompareFooter', /^Peers are other/], ['CompareSubtitle', /^FY2026, among 14/]]
        .concat(ROWS.map(([label], i) => ['Compare' + (i + 1) + '_Label', label]));
    EXPECT.forEach(([name, want]) => {
        const all = deck.findShapes(p, name), t = all.length === 1 ? textOf(all[0]) : null;
        if (t === null || !(want instanceof RegExp ? want.test(t) : t === want)) fail(`slide 23: ${name} reads ${JSON.stringify(t)}, found ${all.length}`);
        else did(`slide 23: ${name} (${JSON.stringify(t)})`);
    });
})();

// ------------------------------------------------------------------ check
// Nothing the fill writes to may carry a name twice. Past the last map slide
// are the static closing slides - Ways to work with Mary, Thank You - left
// exactly as designed.
const LAST_AUTOMATED = 33;
console.log('\nremaining duplicate names on automated slides');
let dupes = 0;
deck.slideParts().forEach((p, i) => {
    if (i + 1 > LAST_AUTOMATED) return;
    const count = {};
    deck.shapeNames(p).forEach(n => { count[n] = (count[n] || 0) + 1; });
    const real = Object.keys(count).filter(k => count[k] > 1 && k.trim()
        && !/^(Google Shape|Shape \d|Text Placeholder|Graphic|Group|Rectangle|Straight Connector|Oval|Freeform|Picture|TextBox|Slide Number)/.test(k));
    if (real.length) { dupes += real.length; console.log('  slide %d: %s', i + 1, real.join(', ')); }
});
if (!dupes) console.log('  none');

console.log('\n%d slides, %d edits, %d failures, %d data-bearing duplicate names',
    deck.slideParts().length, edits, problems, dupes);

if (problems || dupes) {
    console.log('\nnot written - fix the failures above');
    process.exit(1);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(deck.save()));
console.log('\nwrote ' + OUT);
