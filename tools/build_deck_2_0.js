/*
 * build_deck_2_0.js — the one-off surgery that turns the designed Analytics 2.0
 * deck into a template the fill map can address.
 *
 * Run once, commit the result:
 *
 *   node tools/build_deck_2_0.js <designed.pptx> templates/alford/Alford_Analytics_Deck_2.0.pptx
 *
 * Why a script rather than renaming by hand in PowerPoint: the deck's own build
 * spec says it, and it is right - "do not hand-place in PowerPoint, or names
 * will drift". Doing it here means the next revision of the designed deck can
 * be put through the same pass, and anything that has moved underneath us
 * fails loudly instead of quietly renaming whatever now sits in that slot.
 *
 * Three kinds of edit:
 *
 *   1. Names used twice. PowerPoint hands them out freely when a shape is
 *      copied or a panel duplicated, and the fill map addresses shapes by
 *      name, so the second one is unreachable. Slide 4's right-hand panel
 *      reuses all five of the left panel's names for different metrics, slide
 *      12 has GiftType1 twice, and slide 17 has StatVal0/StatLbl0 twice.
 *   2. A carried-over name. Slide 28's chart is still called S18_Chart.
 *   3. A missing slide. The designed deck has two event spotlights; the flow
 *      wants three and deletes the ones a client has no event for.
 *
 * Every rename asserts what it is about to touch - by the shape's own text
 * where that is unique, and otherwise by its side of the slide.
 *
 * The renames cannot run twice - they assert the designer's names, which the
 * built template no longer has - so the script refuses its own output. A
 * correction made after the template was built, while the designed deck is
 * not to hand, goes in as a PATCH step: written so it holds on either deck,
 * it runs in the full build like any other, and alone with
 *
 *   node tools/build_deck_2_0.js --patch <template.pptx> <out.pptx>
 *
 * on the committed template. The next full rebuild from the designed deck
 * then makes the same correction, so nothing is lost by having patched.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Deck } = require(path.join(__dirname, '..', 'alford_deck'));

const ARGS = process.argv.slice(2);
const PATCH = ARGS.indexOf('--patch') >= 0;
const [SRC, OUT] = ARGS.filter(a => a !== '--patch');
if (!SRC || !OUT) {
    console.error('usage: node tools/build_deck_2_0.js <designed.pptx> <out.pptx>\n'
        + '       node tools/build_deck_2_0.js --patch <template.pptx> <out.pptx>');
    process.exit(2);
}

const deck = new Deck(new Uint8Array(fs.readFileSync(SRC)));
let edits = 0, problems = 0;

function fail(msg) { problems++; console.log('  FAIL  ' + msg); }
function did(msg) { edits++; console.log('  ok    ' + msg); }

function part(n) {
    const p = deck.slideParts()[n - 1];
    if (!p) throw new Error('no slide ' + n);
    return p;
}
// The one slide carrying a shape of this name, or 0.
function slideWith(name) {
    const hits = deck.slideParts().map((p, i) => deck.findShapes(p, name).length ? i + 1 : 0).filter(Boolean);
    return hits.length === 1 ? hits[0] : 0;
}
function textOf(sh) {
    return (sh.xml.match(/<a:t>[^<]*<\/a:t>/g) || [])
        .map(t => t.replace(/<\/?a:t>/g, '')).join('').trim();
}

// Rename the one shape of this name whose text matches, asserting there is
// exactly one. Used wherever the text identifies the row - the gift-type
// labels, the base-year stats.
function renameByText(slide, name, wantText, newName) {
    const p = part(slide);
    const all = deck.findShapes(p, name);
    const hits = all.map((sh, i) => ({ i, t: textOf(sh) }))
                    .filter(x => x.t === wantText);
    if (hits.length !== 1) {
        return fail(`slide ${slide}: expected one "${name}" reading "${wantText}", found ${hits.length}`
            + (all.length ? ' (texts: ' + all.map(textOf).map(s => JSON.stringify(s.slice(0, 24))).join(', ') + ')' : ''));
    }
    if (!deck.renameShapeAt(p, name, hits[0].i, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: "${name}" (${JSON.stringify(wantText)}) -> ${newName}`);
}

// Rename the copy that sits on the far side of a divider shape. Slide 4's two
// panels use the same five names and two of them read the same text, so the
// only honest discriminator is which side of "Beyond the Totals" it falls on.
function renameAfterDivider(slide, dividerText, name, newName) {
    const p = part(slide);
    const xml = deck.xml(p);
    const at = xml.indexOf('<a:t>' + dividerText + '</a:t>');
    if (at < 0) return fail(`slide ${slide}: no divider reading "${dividerText}"`);
    const all = deck.findShapes(p, name);
    const after = all.map((sh, i) => ({ i, sh })).filter(x => x.sh.start > at);
    if (all.length !== 2 || after.length !== 1) {
        return fail(`slide ${slide}: expected two "${name}", one past the divider; `
            + `found ${all.length} with ${after.length} past it`);
    }
    if (!deck.renameShapeAt(p, name, after[0].i, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: "${name}" past "${dividerText}" -> ${newName} (${JSON.stringify(textOf(after[0].sh))})`);
}

// Put a placeholder back where the designed deck carries a sample value.
//
// 1.0's template held tokens - "AAA", "xxx" - and the fill map replaces them,
// which splices across runs and leaves the run's own formatting alone. The
// redesign typed real sample numbers in their place, so there was nothing to
// replace and fourteen values went nowhere. The runs are whole sentences, so
// each is rewritten in full against the text it is expected to hold.
function tokenizeRun(slide, shape, runIndex, wantText, newText) {
    const p = part(slide);
    const xml = deck.xml(p);
    const sh = deck.findShapes(p, shape)[0];
    if (!sh) return fail(`slide ${slide}: no shape "${shape}"`);
    const runs = [];
    const re = /<a:t>([\s\S]*?)<\/a:t>/g;
    let m;
    while ((m = re.exec(sh.xml))) {
        runs.push({ start: m.index + 5, end: m.index + m[0].length - 6, text: m[1] });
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

function renameOnly(slide, name, newName) {
    const p = part(slide);
    const all = deck.findShapes(p, name);
    if (all.length !== 1) return fail(`slide ${slide}: expected one "${name}", found ${all.length}`);
    if (!deck.renameShapeAt(p, name, 0, newName)) return fail(`slide ${slide}: rename ${name} failed`);
    did(`slide ${slide}: ${name} -> ${newName}`);
}

// Steps that hold on the designed deck and on the built template alike. See
// the head of the file; each is defined with the rest of its kind below.
const PATCH_STEPS = [estateFormats, foldColours, closingSlides, comparisonSlide];
if (PATCH) {
    console.log('patch - only the steps that hold on a built template');
    PATCH_STEPS.forEach(step => step());
    console.log('\n%d edits, %d failures', edits, problems);
    if (problems) { console.log('\nnot written - fix the failures above'); process.exit(1); }
    fs.writeFileSync(OUT, Buffer.from(deck.save()));
    console.log('\nwrote ' + OUT);
    process.exit(0);
}

// ---------------------------------------------------------------- slide 4
// The right-hand "Beyond the Totals" panel: five new metrics wearing the left
// panel's five names. BTT_ so it is obvious which panel a name belongs to.
console.log('\nslide 4 - Beyond the Totals panel');
[['Unique Donors',         'BTT_CostToRaiseDollar'],
 ['Total Raised',          'BTT_MedianLifetimeValue'],
 ['Retention Rate',        'BTT_RecurringGiftPct'],
 ['Small Gift Percentage', 'BTT_RelationshipManagers'],
 ['5 Year Donors',         'BTT_DonorsInPortfolio']]
    .forEach(([from, to]) => renameAfterDivider(4, 'Beyond the Totals', from, to));

// The design note stuck to slide 4. It reads "If Clients don't track
// Portfolios or Moves Management - automatically delete the last two Beyond
// the Totals metrics", which is an instruction to whoever wires the slide up,
// not something a client should ever read. Recorded here and taken off the
// slide: the two it means are BTT_RelationshipManagers and
// BTT_DonorsInPortfolio, and the rule belongs in the fill map when that panel
// is built.
console.log('\nslide 4 - design note');
(function () {
    const p = part(4);
    const note = deck.findShapes(p, 'Rectangle: Folded Corner 1');
    if (note.length !== 1) return fail(`slide 4: expected one folded-corner note, found ${note.length}`);
    if (!/Beyond the Totals/.test(textOf(note[0]))) {
        return fail('slide 4: the folded-corner shape is not the note we expected');
    }
    if (deck.removeShape(p, 'Rectangle: Folded Corner 1')) did('slide 4: design note removed');
    else fail('slide 4: could not remove the design note');
})();

// ---------------------------------------------------------------- slide 24
// The retention-by-gift-level chart came back from the redesign as "Chart 3",
// PowerPoint's own default name. Everything is addressed by name, so it needs
// the one it had.
console.log('\nslide 24 - retention by gift level');
renameOnly(24, 'Chart 3', 'RetentionByAmount');

// ---------------------------------------------------------------- slide 12
// Eight label rows now - an "Overall" row above the seven constituent types,
// in the order slide 7 plots them - but only seven distinct names, GiftType1
// serving both "Overall" and "Government". Renumbered top to bottom, 0 for
// Overall, so the name says where the row is. Two passes, because the target
// names are in use by the rows above them.
console.log('\nslide 12 - average and median gift rows');
const ROWS_12 = [
    ['GiftType1', 'Overall',           'GiftType0'],
    ['GiftType7', 'Individual',        'GiftType1'],
    ['GiftType6', 'Family Foundation', 'GiftType2'],
    ['GiftType5', 'Estate',            'GiftType3'],
    ['GiftType4', 'Foundation',        'GiftType4'],
    ['GiftType3', 'Corporation',       'GiftType5'],
    ['GiftType2', 'Organization',      'GiftType6'],
    ['GiftType1', 'Government',        'GiftType7'],
];
ROWS_12.forEach(([from, text], i) => renameByText(12, from, text, '__row12_' + i));
ROWS_12.forEach(([, text, to], i) => renameByText(12, '__row12_' + i, text, to));

// ---------------------------------------------------------------- slide 17
// The base-year slide dropped !!BigNum/!!BigLbl and gained a fourth stat row
// for the cohort count, which left StatVal0/StatLbl0 naming two rows.
// Renumbered 0 to 3 top to bottom: cohort, total giving, median gift, major
// gift donors. The cohort row already holds the 0 it should.
console.log('\nslide 17 - base-year stat rows');
const ROWS_17 = [
    ['!!StatVal0', '1,284',      '!!StatVal0'],
    ['!!StatVal0', '$3,863,179', '!!StatVal1'],
    ['!!StatVal1', '$100',       '!!StatVal2'],
    ['!!StatVal2', '791',        '!!StatVal3'],
    ['!!StatLbl0', 'Total DonorsIn FY20',                   '!!StatLbl0'],
    ['!!StatLbl0', 'Total giving$207 average gift',         '!!StatLbl1'],
    ['!!StatLbl1', 'Median giftHalf gave $100 or more',     '!!StatLbl2'],
    ['!!StatLbl2', 'Major gift donors62% of all donors',    '!!StatLbl3'],
];
ROWS_17.forEach(([from, text], i) => renameByText(17, from, text, '__row17_' + i));
ROWS_17.forEach(([, text, to], i) => renameByText(17, '__row17_' + i, text, to));

// ------------------------------------------------------- slides 17-22 names
// The donor journey's own VBA finds its slides by <p:cSld name>, not by
// position. Free to set, and it keeps that route open.
console.log('\nslides 17-22 - journey slide names');
for (let i = 0; i <= 5; i++) {
    if (deck.setSlideName(part(17 + i), 'DonorJourney_Y' + i)) did(`slide ${17 + i}: named DonorJourney_Y${i}`);
    else fail(`slide ${17 + i}: could not set slide name`);
}

// ------------------------------------------------------------- slides 27-29
// Event spotlight 2's chart is still called S18_Chart, a copy-paste from
// spotlight 1. Then the deck needs a third spotlight: the flow fills as many
// as the client designated and deletes the rest, so the slide has to exist to
// be deleted.
console.log('\nslides 27-29 - event spotlights');
renameOnly(28, 'S18_Chart', 'S19_Chart');

const added = deck.cloneSlideAfter(28);
if (added !== 29) {
    fail('cloning slide 28 put the copy at ' + added + ', expected 29');
} else {
    did('slide 28 cloned to slide 29');
    const p29 = part(29);
    deck.shapeNames(p29).filter(n => n.startsWith('S19_')).forEach(n => {
        const to = 'S20_' + n.slice(4);
        if (deck.renameShapeAt(p29, n, 0, to)) did(`slide 29: ${n} -> ${to}`);
        else fail(`slide 29: rename ${n} failed`);
    });
}

// --------------------------------------------- slide 26 sparkline scaling
// The three cards' sparklines carry a fixed axis maximum, left behind by the
// sample data they were drawn from: 108537, 10328.4 and 0.216. Those are one
// organisation's numbers. A client giving a tenth of that gets five bars of
// nothing, which is how the slide first came out - every bar flat on the
// floor under a figure of $1,546.
//
// Dropping the maximum lets the axis size itself to whatever is plotted. The
// minimum stays at zero, so the shape of a run of years is still honest
// rather than exaggerated by a floating baseline. Slide 24's chart also fixes
// a maximum, at 1, which is a percentage axis and is left alone.
console.log('\nslide 26 - sparkline axis scaling');
['chtTotal', 'chtMedian', 'chtPctTotal'].forEach(function (name) {
    const p = part(26);
    const cp = deck.chartPartFor(p, name);
    if (!cp) return fail(`slide 26: ${name} has no chart`);
    const xml = deck.xml(cp);
    if (!/<c:max val="/.test(xml)) return fail(`slide 26: ${name} has no fixed maximum to drop`);
    deck.setXml(cp, xml.replace(/<c:max val="[^"]*"\/>/g, ''));
    did(`slide 26: ${name} axis maximum dropped, so it scales to the client`);
});

// ------------------------------------------------ slide 12 explainer text
// The two boxes under the bars described a measure the deck does not use.
// They said "divided by the number of gifts" and "when all gifts are ranked
// by size", which is per gift; the figures are per donor per year, the way
// 1.0 measured them, so a constituent giving twelve monthly gifts counts once
// at the sum of them. Reworded to say what is actually shown. The headings
// still read "Average Gift" and "Median Gift", which is the wording the
// client knows.
console.log('\nslide 12 - what the explainer boxes claim');
tokenizeRun(12, 'TextBox 4', 0,
    'Total dollars raised divided by the number of gifts. Useful for tracking '
    + 'overall giving trends but can be inflated by a few large donations.',
    'Total dollars raised divided by the number of donors who gave, counted for '
    + 'each year they gave. Useful for tracking overall giving trends but can be '
    + 'inflated by a few large donations.');
tokenizeRun(12, 'TextBox 9', 0,
    'The middle gift amount when all gifts are ranked by size. Less affected by '
    + 'outlier gifts, so it better reflects what a typical donor gives.',
    'The middle amount when every donor’s giving for a year is ranked by size. '
    + 'Less affected by outlier gifts, so it better reflects what a typical donor gives.');

// ------------------------------------------------------- restoring tokens
// Fourteen values had nowhere to land because the designed deck carries
// sample text where 1.0 held placeholders.
console.log('\nplaceholders the redesign typed over');

// Title slide: the contact name and email.
tokenizeRun(1, 'ContactInfo', 1, 'Duke Bonaventura ', 'xxx ');
tokenizeRun(1, 'ContactInfo', 2, ' |  duke@getdatabasey.com', ' |  yyy');

// Takeaways: the donor counts sit in their own emphasised run.
tokenizeRun(4, 'Net Donor Gain', 2, '68', 'AAA');
tokenizeRun(4, 'Net Donor Loss', 2, '98', 'AAA');

// Donor spotlights: four sentences each, one per run, and the fiscal year in
// the third of them moves with the client. The spotlight names stay as the
// template has them - they come from a fixed list per client type, which is
// how 1.0 carried them too.
[[1, 'Season Ticket Holder', 'Season Ticket Holders', '$3,598', '15%', '25%', '5%',
  ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']],
 [2, 'Ticket', 'Ticket', '$2,470', '5%', '28%', '8%',
  ['FFF', 'GGG', 'HHH', 'III', 'JJJ']]]
    .forEach(function (s) {
        var base = s[0] === 1 ? 1 : 6;      // run 0 and run 5 are the names
        var one = s[1], many = s[2], avg = s[3], ret = s[4], mult = s[5], rev = s[6], t = s[7];
        tokenizeRun(30, 'S21_FindingsBox', base,
            'Average ' + one + ' revenue is ' + avg + '.',
            'Average ' + one + ' revenue is ' + t[0] + '.');
        tokenizeRun(30, 'S21_FindingsBox', base + 1,
            'Retention rate for ' + many + ' donors is ' + ret + '.',
            'Retention rate for ' + many + ' donors is ' + t[1] + '.');
        tokenizeRun(30, 'S21_FindingsBox', base + 2,
            mult + ' of retained ' + one + ' donors gave multiple gifts in FY25.',
            t[2] + ' of retained ' + one + ' donors gave multiple gifts in ' + t[3] + '.');
        tokenizeRun(30, 'S21_FindingsBox', base + 3,
            one + ' revenue accounts for ' + rev + ' of total philanthropic revenue.'
                + (s[0] === 2 ? ' ' : ''),
            one + ' revenue accounts for ' + t[4] + ' of total philanthropic revenue.'
                + (s[0] === 2 ? ' ' : ''));
    });

// ------------------------------------------- hand-placed chart data labels
// On the stacked charts the designer nudged individual labels into place by
// hand - Government has a manual offset on four of its five years on the
// institutional slide. Those offsets were measured against the sample
// client's numbers. A real client's bars are different heights, so the nudge
// that cleared a sliver there drops a label into the middle of a tall band
// here, and the slide reads as though the labels were scattered.
//
// Cleared, so every label starts where the chart puts it and only the
// automation moves one - which it does for exactly the segments too short to
// hold their own label, and for no others.
//
// Only the charts whose labels the fill manages. Everything else keeps the
// placement it was drawn with.
console.log('\nhand-placed data labels');
[[7, 'RevenuebyConstituency'], [8, 'RevenuebyConstituency'], [9, 'RevenuebyConstituency'],
 [27, 'S18_Chart'], [28, 'S19_Chart'], [29, 'S20_Chart']].forEach(function (pair) {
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

// --------------------------------------------- a label that says the wrong thing
// "Recurring Gift Percentage" on slide 4 is not a recurring gift percentage.
// The figure under it is the share of the year's gifts that came from donors
// who also gave the year before - retention, not a giving plan. Recurring has
// a settled meaning in fundraising, so a development director reading
// "Recurring Gift Percentage: 36%" would take it for a sustainer base of
// thirty-six per cent, which the organisation does not have.
//
// The number is right and only the label is wrong, which is the worse way
// round: nothing downstream will ever catch it.
console.log('\nlabels that say the wrong thing');
(function () {
    const p = part(4);
    const WAS = 'Recurring Gift Percentage', NOW = 'Gifts from Retained Donors';
    const hits = deck.findShapes(p, 'TextBox 54');
    if (hits.length !== 1) return fail(`slide 4: expected one "TextBox 54", found ${hits.length}`);
    const had = textOf(hits[0]);
    if (had === NOW) return did('slide 4: the label already reads "' + NOW + '"');
    if (had !== WAS) return fail(`slide 4: TextBox 54 reads ${JSON.stringify(had)}, not ${JSON.stringify(WAS)}`);
    if (!deck.setText(p, 'TextBox 54', NOW)) return fail('slide 4: could not rewrite TextBox 54');
    did(`slide 4: ${JSON.stringify(WAS)} -> ${JSON.stringify(NOW)}`);
})();

// ------------------------------------------------- cents on one series
// Every figure in the deck is whole dollars, except the Gift Revenue series
// on the three event spotlights, which carries a two-decimal currency format.
// Against a sponsorship band of $138,017 it reads "$250.00", and the two
// numbers sitting on one bar disagree about what a dollar looks like.
//
// A format the fill does not write and cannot see, so it is corrected here.
console.log('\ncurrency formats');
(function () {
    let fixed = 0, charts = 0;
    [[27, 'S18_Chart'], [28, 'S19_Chart'], [29, 'S20_Chart']].forEach(function (pair) {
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

// Estate on the constituency charts. Every other series there caches its
// values as "$"#,##0; Estate's say General, and with no format of their own
// the bar labels take that one - "409664" in a column of "$323,798". The fill
// keeps whatever format the template caches, so it is corrected here.
// A PATCH step: it holds on the built template too.
estateFormats();
function estateFormats() {
    const MONEY = '"$"#,##0';
    [[7, 'RevenuebyConstituency'], [8, 'RevenuebyConstituency']].forEach(function (pair) {
        const cp = deck.chartPartFor(part(pair[0]), pair[1]);
        if (!cp) return fail(`slide ${pair[0]}: ${pair[1]} has no chart`);
        const xml = deck.xml(cp);
        const sers = xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [];
        const nameOf = s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1];
        const fmtOf = s => (/<c:val>[\s\S]*?<c:formatCode>([^<]*)<\/c:formatCode>/.exec(s) || [])[1];
        const estate = sers.filter(s => nameOf(s) === 'Estate');
        if (estate.length !== 1) return fail(`slide ${pair[0]}: expected one Estate series, found ${estate.length}`);
        // The rest must agree on the format Estate is being brought into line
        // with; if the designer has changed theirs, so should this step.
        const others = sers.filter(s => s !== estate[0]).map(fmtOf);
        if (!others.length || others.some(f => f !== MONEY)) {
            return fail(`slide ${pair[0]}: the other series are not all ${MONEY} (${JSON.stringify(others)})`);
        }
        const had = fmtOf(estate[0]);
        if (had === MONEY) return did(`slide ${pair[0]}: Estate already ${MONEY}`);
        if (had !== 'General') return fail(`slide ${pair[0]}: Estate's format is ${JSON.stringify(had)}, not General`);
        // Only the value cache's format - the category cache keeps its own.
        const fixedSer = estate[0].replace(/(<c:val>[\s\S]*?<c:formatCode>)General(<\/c:formatCode>)/,
            (m, a, b) => a + MONEY + b);
        deck.setXml(cp, xml.replace(estate[0], () => fixedSer));
        did(`slide ${pair[0]}: Estate General -> ${MONEY}`);
    });
}

// The colour tabs - the icon tabs on slide 3, the FY and change tabs on
// slide 23 - fold over the card's edge, and the fold is a trapezoid or a pair
// of small right triangles behind the tab. A fold reads as one only when it
// is darker than its tab (Duke, 21 Dec 2026, from HF's review). Five of
// Alford's are drawn that way; four are not: "1,700" and "July - June" on
// slide 3 take their group's fill, tab and fold alike, Corporations and
// Foundations on slide 23 are the tab's own colour, and Individuals' is
// lighter than its tab. Those become the tab's colour 35% darker, the step
// HF's take. The triangles in the corner of slides 31-34 are not folds.
// A PATCH step: it holds on the built template too.
console.log('\nslide 3 and 23 - folds a shade darker than their tabs');
foldColours();
function foldColours() {
    const THEME = {};
    (deck.xml('ppt/theme/theme1.xml') || '').replace(/<a:(accent\d)><a:srgbClr val="([0-9A-F]{6})"/g,
        (m, k, v) => { THEME[k] = v; return m; });
    // srgb, a theme accent, or tx1 with the luminance mods the grey tabs use
    const hexOf = fill => {
        if (!fill) return null;
        const s = /<a:srgbClr val="([0-9A-F]{6})"\/>/.exec(fill);
        if (s) return s[1];
        const t = /<a:schemeClr val="(accent\d)"\/>/.exec(fill);
        if (t) return THEME[t[1]] || null;
        const tx = /<a:schemeClr val="tx1"><a:lumMod val="(\d+)"\/><a:lumOff val="(\d+)"\/><\/a:schemeClr>/.exec(fill);
        if (tx) {
            const v = Math.round(255 * Number(tx[2]) / 100000);
            return [v, v, v].map(c => c.toString(16).padStart(2, '0')).join('').toUpperCase();
        }
        return null;
    };
    // HSL lightness times k, hue and saturation kept - as build_hf_deck.js.
    const darker = (hex, k) => {
        const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
        const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
        const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let h = 0;
        if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        if (h < 0) h += 6;
        const L = l * k, C = (1 - Math.abs(2 * L - 1)) * sat, X = C * (1 - Math.abs(h % 2 - 1)), m = L - C / 2;
        const [R, G, B] = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X]
            : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
        return [R, G, B].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
    };
    const lightness = hex => {
        const v = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
        return (Math.max(...v) + Math.min(...v)) / 510;
    };
    // A shape's own fill, straight after its geometry; a group's, after its xfrm.
    const fillOf = sh => (/^<p:grpSp\b/.test(sh.xml)
        ? /^<p:grpSp>[\s\S]*?<p:grpSpPr>[\s\S]*?<\/a:xfrm>(<a:solidFill>[\s\S]*?<\/a:solidFill>)?/.exec(sh.xml)
        : /<\/a:prstGeom>(<a:solidFill>[\s\S]*?<\/a:solidFill>|<a:grpFill\/>)/.exec(sh.xml) || [])[1];
    const one = (slide, name) => {
        const all = deck.findShapes(part(slide), name);
        if (all.length !== 1) { fail(`slide ${slide}: expected one "${name}", found ${all.length}`); return null; }
        return all[0];
    };

    // [slide, the shape whose fill is the tab's colour, its folds, the fold's
    //  fill as designed]. For the two grouped tabs the colour is the group's.
    const TABS = [
        [3, 'Group 56', ['Trapezoid 57'], 'grpFill'],
        [3, 'Group 11', ['Trapezoid 12'], 'grpFill'],
        [23, 'CorporationsChange', ['Right Triangle 69', 'Right Triangle 70'], '30B887'],
        [23, 'FoundationsChange', ['Right Triangle 73', 'Right Triangle 74'], 'F99E33'],
        [23, 'IndividualsChange', ['Right Triangle 44', 'Right Triangle 45'], '30B887'],
    ];
    // and the ones the designer already folded darker, left alone - checked,
    // so a redesign that changes them is noticed rather than missed
    const ALREADY = [
        [3, 'Round Same Side Corner Rectangle 45', 'Trapezoid 51'],     // 9 Years
        [3, 'Round Same Side Corner Rectangle 102', 'Trapezoid 72'],    // Process
        [3, 'Round Same Side Corner Rectangle 97', 'Trapezoid 67'],     // What's Not Included
        [3, 'Round Same Side Corner Rectangle 107', 'Trapezoid 77'],    // Counting & Accounting
        [23, 'FYBox', 'Right Triangle 76'], [23, 'FYBox', 'Right Triangle 77'],
        [23, 'OrganizationsChange', 'Right Triangle 65'], [23, 'OrganizationsChange', 'Right Triangle 66'],
        [23, 'FamilyFoundationChange', 'Right Triangle 48'], [23, 'FamilyFoundationChange', 'Right Triangle 51'],
        [23, 'Round Same Side Corner Rectangle 52', 'Right Triangle 8'],  // Historical Overall Retention
        [23, 'Round Same Side Corner Rectangle 52', 'Right Triangle 9'],
    ];
    ALREADY.forEach(([slide, tabName, foldName]) => {
        const tab = one(slide, tabName), fold = one(slide, foldName);
        if (!tab || !fold) return;
        const t = hexOf(fillOf(tab)), f = hexOf(fillOf(fold));
        if (!t || !f || !(lightness(f) < lightness(t))) {
            fail(`slide ${slide}: ${foldName} (${f}) was expected darker than its tab ${tabName} (${t})`);
        }
    });
    TABS.forEach(([slide, tabName, folds, was]) => {
        const tab = one(slide, tabName);
        if (!tab) return;
        const tabHex = hexOf(fillOf(tab));
        if (!tabHex) return fail(`slide ${slide}: ${tabName} has no solid fill`);
        const to = darker(tabHex, 0.65);
        let changed = 0;
        folds.forEach(foldName => {
            const fold = one(slide, foldName);
            if (!fold) return;
            if (!/prst="(trapezoid|rtTriangle)"/.test(fold.xml)) return fail(`slide ${slide}: ${foldName} is not a fold shape`);
            const fill = fillOf(fold);
            const now = fill === '<a:grpFill/>' ? 'grpFill' : hexOf(fill);
            if (now === to) return;
            if (now !== was) return fail(`slide ${slide}: ${foldName} is ${now}, expected ${was}`);
            const xml = deck.xml(part(slide));
            const body = fold.xml.replace(fill, '<a:solidFill><a:srgbClr val="' + to + '"/></a:solidFill>');
            deck.setXml(part(slide), xml.slice(0, fold.start) + body + xml.slice(fold.end));
            changed++;
        });
        did(changed ? `slide ${slide}: ${tabName} (${tabHex}) folds ${was} -> ${to}`
                    : `slide ${slide}: ${tabName} folds already ${to}`);
    });
}

// The two closing slides, static but for these. On Key Findings (35) the
// ATTENTION pill is pale yellow (accent5) and its text takes the shape
// style's white, which cannot be read; BEHIND and ON TRACK are dark enough
// to carry it. Its text goes the dark grey the deck's other yellow tabs use
// (FYBox, Historical Overall Retention: tx1 at 75%). On Key Findings &
// Takeaways (36) each number sits in a circle whose text box is the square
// inside it, less the default insets: about 42pt for "03" in 32pt bold, which
// broke it over two lines in LibreOffice and leaves PowerPoint no margin. The
// three numbers never wrap and lose their side insets, alike so they stay
// alike; centred either way. A PATCH step: it holds on the built template too.
console.log('\nslides 35 and 36 - readable ATTENTION pills, unbroken numbers');
closingSlides();
function closingSlides() {
    // By what is on them rather than by number: the comparison slide, added
    // after this, moves both one further on (35 and 36 in the designed deck).
    const FINDINGS = slideWith('S_F1_Pill_BG'), TAKEAWAYS = slideWith('S_KT1_Bg');
    if (!FINDINGS || !TAKEAWAYS) return fail('no findings or takeaways slide');
    const DARK = '<a:solidFill><a:schemeClr val="tx1"><a:lumMod val="75000"/><a:lumOff val="25000"/></a:schemeClr></a:solidFill>';
    const one = (slide, name) => {
        const all = deck.findShapes(part(slide), name);
        if (all.length !== 1) { fail(`slide ${slide}: expected one "${name}", found ${all.length}`); return null; }
        return all[0];
    };
    const put = (slide, sh, body) => {
        const xml = deck.xml(part(slide));
        deck.setXml(part(slide), xml.slice(0, sh.start) + body + xml.slice(sh.end));
    };
    ['S_F1_Pill_BG', 'S_F3_Pill_BG'].forEach(name => {
        const sh = one(FINDINGS, name);
        if (!sh) return;
        if (textOf(sh) !== 'ATTENTION') return fail(`slide ${FINDINGS}: ${name} reads ${JSON.stringify(textOf(sh))}, not ATTENTION`);
        if (!/<\/a:prstGeom><a:solidFill><a:schemeClr val="accent5"\/><\/a:solidFill>/.test(sh.xml)) {
            return fail(`slide ${FINDINGS}: ${name} is no longer the pale yellow pill`);
        }
        const runs = sh.xml.match(/<a:(rPr|endParaRPr)\b[^>]*?(\/>|>[\s\S]*?<\/a:\1>)/g) || [];
        if (!runs.length) return fail(`slide ${FINDINGS}: ${name} has no run properties`);
        if (runs.every(r => r.indexOf(DARK) >= 0)) return did(`slide ${FINDINGS}: ${name} already dark`);
        if (runs.some(r => /<a:solidFill>/.test(r))) return fail(`slide ${FINDINGS}: ${name} has a text colour of its own already`);
        // the fill goes after <a:ln> and before the fonts, where CT_TextCharacterProperties has it
        const body = sh.xml.replace(/<a:(rPr|endParaRPr)\b([^>]*?)(\/>|>([\s\S]*?)<\/a:\1>)/g, (m, tag, attrs, close, inner) => {
            if (close === '/>') return '<a:' + tag + attrs + '>' + DARK + '</a:' + tag + '>';
            const ln = /^<a:ln\b[\s\S]*?(<\/a:ln>|\/>)/.exec(inner);
            const at = ln ? ln[0].length : 0;
            return '<a:' + tag + attrs + '>' + inner.slice(0, at) + DARK + inner.slice(at) + '</a:' + tag + '>';
        });
        put(FINDINGS, sh, body);
        did(`slide ${FINDINGS}: ${name} text white -> dark grey`);
    });
    const PLAIN = '<a:bodyPr rtlCol="0" anchor="ctr"/>', FIXED = '<a:bodyPr wrap="none" lIns="0" rIns="0" rtlCol="0" anchor="ctr"/>';
    [['S_KT1_Bg', '01'], ['S_KT2_Bg', '02'], ['S_KT3_Bg', '03']].forEach(([name, num]) => {
        const sh = one(TAKEAWAYS, name);
        if (!sh) return;
        if (textOf(sh) !== num) return fail(`slide ${TAKEAWAYS}: ${name} reads ${JSON.stringify(textOf(sh))}, not ${num}`);
        if (sh.xml.indexOf(FIXED) >= 0) return did(`slide ${TAKEAWAYS}: ${name} already unbroken`);
        if (sh.xml.indexOf(PLAIN) < 0) return fail(`slide ${TAKEAWAYS}: ${name}'s text box is not the designed one`);
        put(TAKEAWAYS, sh, sh.xml.replace(PLAIN, FIXED));
        did(`slide ${TAKEAWAYS}: ${name} "${num}" no wrap, no side insets`);
    });
}

// --------------------------------------------- slide 12 squared up
// Average and Median Gift are a mirror pair with a column of type labels down
// the middle, and in the designed deck nothing about them is symmetrical.
//
// The two chart frames are different widths (3.65" against 3.41"), so the
// plots inside them are different widths too; the label column sits 0.17" left
// of the middle of the gap it is supposed to divide; and the pair as a whole
// is centred on 4.97" of a 10" slide rather than on 5". Separately, the median
// chart keeps only 0.35" outside its bars for a value label where the average
// keeps 0.57" - enough room for "$818" and not for "$13,989", so the longest
// median label on a client with big foundation gifts runs out of frame.
//
// Everything here is derived from two things the designer did choose - the
// left margin, and the breathing room either side of the label column - and
// then mirrored about the centre of the slide, so the result is symmetrical by
// construction rather than by arithmetic that has to be checked.
//
// The description boxes below take the same column as the chart above them,
// which is what makes "right aligned with the chart" true for the Average text
// and "left aligned" true for the Median; they are centred vertically on their
// own accent lines, so the two blocks sit level with each other whatever
// number of lines a client's text runs to.
console.log('\nslide 12 squared up');
(function () {
    const p = part(12);
    const SLIDE_W = Number((deck.xml('ppt/presentation.xml')
        .match(/<p:sldSz[^>]*cx="(\d+)"/) || [])[1]);
    if (!SLIDE_W) return fail('slide 12: no slide width in presentation.xml');

    const box = n => deck.shapeBox(p, n);
    // The two headings are both still called "Text Placeholder 3", so each is
    // picked out by the words in it.
    function shapeByText(name, wantText) {
        const hits = deck.findShapes(p, name).filter(sh => textOf(sh) === wantText);
        if (hits.length !== 1) {
            fail(`slide 12: expected one "${name}" reading "${wantText}", found ${hits.length}`);
            return null;
        }
        return hits[0];
    }
    function rewrite(sh, body) {
        const xml = deck.xml(p);
        deck.setXml(p, xml.slice(0, sh.start) + body + xml.slice(sh.end));
    }
    function extentOf(sh) {
        const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sh.xml);
        return ext ? { cx: Number(ext[1]), cy: Number(ext[2]) } : null;
    }
    function setBoxOf(sh, x, cx) {
        rewrite(sh, sh.xml
            .replace(/<a:off x="-?\d+"/, `<a:off x="${Math.round(x)}"`)
            .replace(/<a:ext cx="\d+"/, `<a:ext cx="${Math.round(cx)}"`));
    }

    const avg = box('AverageGiftChart'), med = box('MedianGiftChart');
    const label = box('GiftType0');
    const avgText = shapeByText('Text Placeholder 3', 'Average Gift');
    const medText = shapeByText('Text Placeholder 3', 'Median Gift');
    const avgNote = box('TextBox 4'), medNote = box('TextBox 9');
    const avgLine = box('Straight Connector 11'), medLine = box('Straight Connector 13');
    if (!avg || !med || !label || !avgText || !medText || !avgNote || !medNote
        || !avgLine || !medLine) return fail('slide 12: a shape of the pair is missing');

    // The bars of each chart start at the edge facing the middle, so a frame's
    // inner edge and its plot's inner edge are the same line. That is what the
    // headings and the accent lines are hung on, and what has to be mirrored.
    const inset = Math.round((((avg.x + avg.cx) - avgLine.x) + (medLine.x - med.x)) / 2);
    const gap = Math.round(((med.x - (avg.x + avg.cx)) - label.cx) / 2);
    const L = avg.x;
    const frame = Math.round(((SLIDE_W - 2 * L) - (label.cx + 2 * gap)) / 2);
    const avgRight = L + frame, medLeft = SLIDE_W - L - frame;
    if (frame <= 0 || gap <= 0 || avgRight >= medLeft) {
        return fail('slide 12: the pair does not leave room for the label column');
    }

    setBoxOf(deck.findShapes(p, 'AverageGiftChart')[0], L, frame);
    setBoxOf(deck.findShapes(p, 'MedianGiftChart')[0], medLeft, frame);
    did(`charts both ${(frame / 914400).toFixed(3)}" wide, mirrored about the centre`
        + ` (were ${(avg.cx / 914400).toFixed(3)}" and ${(med.cx / 914400).toFixed(3)}")`);

    // The label column divides the gap, so it is centred on the slide.
    const labelX = Math.round((SLIDE_W - label.cx) / 2);
    let moved = 0;
    for (let i = 0; i < 8; i++) if (deck.moveShape(p, 'GiftType' + i, labelX, null)) moved++;
    if (moved !== 8) return fail(`slide 12: moved ${moved} of 8 gift-type labels`);
    did(`the type labels centred on the slide, ${(gap / 914400).toFixed(3)}" clear of either chart`);

    // Each heading keeps the designer's rule: flush with the inner edge of the
    // chart it names.
    const avgHead = extentOf(avgText), medHead = extentOf(medText);
    if (!avgHead || !medHead) return fail('slide 12: a heading has no extent of its own');
    setBoxOf(shapeByText('Text Placeholder 3', 'Average Gift'), avgRight - avgHead.cx, avgHead.cx);
    setBoxOf(shapeByText('Text Placeholder 3', 'Median Gift'), medLeft, medHead.cx);
    did('"Average Gift" and "Median Gift" flush with their charts');

    // The median plot is given the same share of its frame as the average, so
    // the two sets of bars are the same length for the same money and the
    // median gets the same room for a value label.
    const avgPart = deck.chartPartFor(p, 'AverageGiftChart');
    const medPart = deck.chartPartFor(p, 'MedianGiftChart');
    if (!avgPart || !medPart) return fail('slide 12: a gift chart has no chart part');
    // Scoped to the plot area's own layout - a chart can carry others.
    const PLOT = /(<c:plotArea>\s*<c:layout>\s*<c:manualLayout>[\s\S]*?<c:w val=")([\d.]+)(")/;
    const w = (PLOT.exec(deck.xml(avgPart)) || [])[2];
    const medPlot = deck.xml(medPart);
    const was = (PLOT.exec(medPlot) || [])[2];
    if (!w || !was) return fail('slide 12: a chart has no manual plot-area layout');
    deck.setXml(medPart, medPlot.replace(PLOT, (m, a, _old, b) => a + w + b));
    did(`median plot takes ${(+w * 100).toFixed(1)}% of its frame, as the average does`
        + ` (was ${(+was * 100).toFixed(1)}%)`);

    // The notes take the column of the chart above them, and sit centred on
    // their own accent line rather than hanging off the top of a fixed box.
    const centre = Math.round(avgLine.y + avgLine.cy / 2);
    let notesOk = true;
    [['TextBox 4', L], ['TextBox 9', medLeft]].forEach(function (pair) {
        const sh = deck.findShapes(p, pair[0])[0];
        const b = box(pair[0]);
        let body = sh.xml
            .replace(/<a:off x="-?\d+" y="-?\d+"\/>/,
                `<a:off x="${pair[1]}" y="${Math.round(centre - b.cy / 2)}"/>`)
            .replace(/<a:ext cx="\d+"/, `<a:ext cx="${frame}"`)
            .replace(/<a:bodyPr\b([^>]*?)(\/?)>/, function (m, attrs, slash) {
                return '<a:bodyPr' + attrs.replace(/\s*anchor="[^"]*"/, '') + ' anchor="ctr"' + slash + '>';
            });
        const sized = body.replace(/ sz="1400"/g, ' sz="1300"');
        if (sized === body) { notesOk = false; return fail(`slide 12: ${pair[0]} is not set in 14pt`); }
        rewrite(sh, sized);
    });
    if (notesOk) did('both notes in 13pt, the width of their chart, centred on their accent line');

    // The accent lines keep the inset the designer gave them, mirrored.
    if (!deck.moveShape(p, 'Straight Connector 11', avgRight - inset, null)
        || !deck.moveShape(p, 'Straight Connector 13', medLeft + inset, null)) {
        return fail('slide 12: an accent line would not move');
    }
    did(`accent lines ${(inset / 914400).toFixed(3)}" inside the chart edges, mirrored`);
})();

// ----------------------------------------------------- notes and comments
// The designed deck carries the conversation that produced it: twenty-five
// speaker-notes pages and two comments, among them "Duplicative slide with no
// outlier" and "Add a map for MGT Portfolio analysis". None of that is for a
// client, and a notes page travels with the file whether or not anybody opens
// the notes pane.
//
// Taken out here rather than in PowerPoint, so a later revision of the
// designed deck cannot reintroduce them by being saved with the notes still
// in it. collectGarbage drops the parts once nothing points at them.
console.log('\nnotes and comments');
(function () {
    let notes = 0, comments = 0;

    deck.slideParts().forEach(function (p) {
        // A comment thread is anchored in the slide body as well as named in
        // its relationships - <p188:commentRel r:id="..."/> inside the
        // slide's extension list. Dropping only the relationship leaves the
        // slide pointing at an id that no longer exists, which is a broken
        // package rather than a tidy one.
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
        // A slide reaches its notes page, and its comments, through its own
        // relationships; cutting those is what orphans the parts.
        const cut = rels.replace(
            /<Relationship\b[^>]*Type="[^"]*\/(?:notesSlide|comments|modernComments)"[^>]*\/>/g,
            function (m) {
                if (/notesSlide/.test(m)) notes++; else comments++;
                return '';
            });
        if (cut !== rels) deck.setXml(relsPart, cut);
    });

    // The presentation itself names the comment authors.
    const presRels = 'ppt/_rels/presentation.xml.rels';
    const pr = deck.xml(presRels);
    if (pr !== null) {
        const cut = pr.replace(
            /<Relationship\b[^>]*Type="[^"]*\/(?:commentAuthors|authors)"[^>]*\/>/g, '');
        if (cut !== pr) deck.setXml(presRels, cut);
    }

    did(`${notes} notes pages and ${comments} comment threads detached`);
})();

// ------------------------------------------------------------- slide 25
// "How [client] compares" (Duke, 29 Dec 2026; OPEN_ITEMS.md): the client's
// figures for its last full year against other Alford clients like it. The
// designed deck has no such slide, so it is made here from Retention by Gift
// Level (24) - its title placeholder, page numbers and layout, without its
// chart - and goes right after it, after the retention slides (Duke, 30 Dec).
// Last of all, so every number above is the deck's before it; every slide
// from 25 on is one further on, which is how alford_deck_fill.js counts them.
//
// Six rows, each a group, so a row the client cannot fill comes off whole and
// the rest close up. A group's own coordinates are the slide's, so the fill
// places a band or a dot inside it without converting anything. The sample
// text is what the fill replaces: a figure that survives reads as a sample.
// A PATCH step: on a deck that has the slide already it checks and stops.
console.log('\nslide 25 - how the client compares');
comparisonSlide();
function comparisonSlide() {
    const ROWS = [['Donor retention', 'share who gave again'], ['Median gift', 'per donor'],
                  ['New donors', 'share of donors'], ['Revenue per donor', 'average for the year'],
                  ['Top 1% share', 'of revenue; lower is better'], ['Cost to raise $1', 'lower is better']];
    const EXPECT = [['CompareTitle', 'How Client Name compares'], ['CompareSubtitle', /^FY26, among 14 /],
                    ['CompareFooter', /^Peers are other organizations Alford/]]
        .concat(ROWS.map(([label], i) => ['Compare' + (i + 1) + '_Label', label]));
    function verify(p, n) {
        EXPECT.forEach(([name, want]) => {
            const all = deck.findShapes(p, name), t = all.length === 1 ? textOf(all[0]) : null;
            if (t === null || !(want instanceof RegExp ? want.test(t) : t === want)) fail(`slide ${n}: ${name} reads ${JSON.stringify(t)}, found ${all.length}`);
            else did(`slide ${n}: ${name} (${JSON.stringify(t)})`);
        });
    }
    const already = slideWith('CompareTitle');
    if (already) {
        if (already !== 25) return fail('the comparison slide is slide ' + already + ', expected 25');
        did('slide 25 already the comparison slide');
        return verify(part(25), 25);
    }
    const src = part(24);
    if (!deck.chartPartFor(src, 'RetentionByAmount')) return fail('slide 24: no RetentionByAmount chart; is it still Retention by Gift Level?');
    const was = deck.findShapes(src, 'Text Placeholder 86');
    if (was.length !== 1 || textOf(was[0]) !== 'Retention by Gift Level') {
        return fail('slide 24: expected one "Text Placeholder 86" reading "Retention by Gift Level"');
    }
    const added = deck.cloneSlideAfter(24);
    if (added !== 25) return fail('cloning slide 24 put the copy at ' + added + ', expected 25');
    const p = part(25);
    deck.removeShape(p, 'RetentionByAmount');
    // the chart's own parts go when the deck is saved, once nothing points at them
    const relsPart = 'ppt/slides/_rels/' + p.split('/').pop() + '.rels';
    const rels = deck.xml(relsPart);
    const cut = rels.replace(/<Relationship\b[^>]*Type="[^"]*\/chart"[^>]*\/>/g, '');
    if (cut === rels) return fail('slide 25: no chart relationship to take off');
    deck.setXml(relsPart, cut);
    if (!deck.renameShapeAt(p, 'Text Placeholder 86', 0, 'CompareTitle')) return fail('slide 25: rename title failed');
    deck.setText(p, 'CompareTitle', 'How Client Name compares');

    // Alford's own: the dark teal of its titles and figures, its green, its
    // orange for the client, and the slate of the average gift heading.
    const TEAL = '006E63', ORANGE = 'F99E33', SLATE = '34505E', GREY = '595959';
    // Alford's green (2FB886) at about a fifth and at about a half
    const WIDE = 'D5F1E6', MIDDLE = '97DCC2';
    let id = Math.max(...[...deck.xml(p).matchAll(/<p:cNvPr id="(\d+)"/g)].map(m => Number(m[1])));
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const box = (x, y, cx, cy) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
    const face = '<a:latin typeface="Avenir Next LT Pro" panose="020B0504020202020204" pitchFamily="34" charset="0"/>';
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
    const out = [words('CompareSubtitle', LEFT, 1260000, WIDTH, 300000,
        'FY26, among 14 organizations that Alford has worked with', { size: 1100, color: GREY, anchor: 't' })];

    // The key: what a band, a tick and a dot are.
    const KY = 1790000;
    out.push(solid('CompareKeyDot', 'ellipse', 2480000, KY - 62000, 124000, 124000, ORANGE),
        words('CompareKeyClient', 2650000, KY - 90000, 950000, 180000, 'Your figure', { size: 800, color: GREY }),
        solid('CompareKeyTick', 'rect', 3560000, KY - 75000, 25400, 150000, TEAL),
        words('CompareKeyMedian', 3640000, KY - 90000, 1000000, 180000, 'Peer median', { size: 800, color: GREY }),
        solid('CompareKeyMiddle', 'rect', 4590000, KY - 50000, 230000, 100000, MIDDLE),
        words('CompareKeyHalf', 4870000, KY - 90000, 1200000, 180000, 'Middle half of peers', { size: 800, color: GREY }),
        solid('CompareKeyWide', 'rect', 6190000, KY - 50000, 230000, 100000, WIDE),
        words('CompareKeyEighty', 6470000, KY - 90000, 1500000, 180000, 'Middle 80% of peers', { size: 800, color: GREY }));

    // Rows are drawn evenly down the slide; the fill spaces the ones it keeps.
    const TOP = 2020000, PITCH = 620000, TALL = 560000;
    const TRACK = { x: 2480000, cx: 3360000 };
    ROWS.forEach(([label, note], i) => {
        const n = 'Compare' + (i + 1), y = TOP + PITCH * i, mid = y + TALL / 2;
        const at = f => Math.round(TRACK.x + TRACK.cx * f);
        out.push(`<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${++id}" name="${n}_Row"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
            + `<p:grpSpPr><a:xfrm><a:off x="${LEFT}" y="${y}"/><a:ext cx="${WIDTH}" cy="${TALL}"/>`
            + `<a:chOff x="${LEFT}" y="${y}"/><a:chExt cx="${WIDTH}" cy="${TALL}"/></a:xfrm></p:grpSpPr>`
            + words(n + '_Label', LEFT, mid - 200000, 1780000, 220000, label, { size: 1200, bold: true, color: TEAL, anchor: 'b' })
            + words(n + '_Note', LEFT, mid + 35000, 1780000, 160000, note, { size: 800, color: GREY, anchor: 't' })
            + solid(n + '_Track', 'rect', TRACK.x, mid - 6350, TRACK.cx, 12700, 'D9D9D9')
            + solid(n + '_Wide', 'rect', at(0.12), mid - 75000, at(0.88) - at(0.12), 150000, WIDE)
            + solid(n + '_Middle', 'rect', at(0.3), mid - 75000, at(0.7) - at(0.3), 150000, MIDDLE)
            + solid(n + '_Median', 'rect', at(0.5) - 12700, mid - 110000, 25400, 220000, TEAL)
            + solid(n + '_Dot', 'ellipse', at(0.6) - 95000, mid - 95000, 190000, 190000, ORANGE, 'FFFFFF')
            + words(n + '_DotValue', at(0.6) - 400000, mid - 265000, 800000, 150000, '000', { size: 900, bold: true, color: SLATE, align: 'ctr' })
            + words(n + '_MedianValue', at(0.5) - 400000, mid + 125000, 800000, 140000, '000', { size: 800, color: GREY, align: 'ctr' })
            + words(n + '_Value', 6200000, mid - 130000, 860000, 260000, '000', { size: 1400, bold: true, color: TEAL, wrap: 'none' })
            + words(n + '_Verdict', 7080000, mid - 200000, 1454400, 400000, 'In line with peers', { size: 1000, color: SLATE })
            + '</p:grpSp>');
    });
    out.push(words('CompareFooter', LEFT, 5800000, WIDTH, 320000,
        'Peers are other organizations Alford has worked with.', { size: 800, italic: true, color: GREY, anchor: 't' }));

    const xml = deck.xml(p);
    deck.setXml(p, xml.replace('</p:spTree>', () => out.join('') + '</p:spTree>'));
    did('slide 24 cloned to slide 25, chart off, six rows on');
    verify(p, 25);
}

// ------------------------------------------------------------------ check
// Nothing we fill may carry a name twice. Slides past the last automated one
// are the static closing slides - Key Findings, Takeaways, Thank You - and are
// left exactly as designed. The four map slides are the last ones filled.
const LAST_AUTOMATED = 35;   // the four maps, 32-35
console.log('\nremaining duplicate names on automated slides');
let dupes = 0;
deck.slideParts().forEach((p, i) => {
    if (i + 1 > LAST_AUTOMATED) return;
    const count = {};
    deck.shapeNames(p).forEach(n => { count[n] = (count[n] || 0) + 1; });
    const dup = Object.keys(count).filter(k => count[k] > 1 && k.trim());
    if (!dup.length) return;
    // Decorative repeats inside the designed artwork - placeholders, icon
    // circles, connectors. They carry no data, so a shared name costs nothing.
    const real = dup.filter(n => !/^(Text Placeholder|Round Same Side|Graphic|Group|Trapezoid|Rectangle|Right Triangle|Straight Connector|Oval|Freeform|Picture|TextBox|Card|Slide Number)/.test(n)
                                 && !/Circle$/.test(n));
    if (real.length) { dupes += real.length; console.log('  slide %d: %s', i + 1, real.join(', ')); }
});
if (!dupes) console.log('  none');

console.log('\n%d slides, %d edits, %d failures, %d data-bearing duplicate names',
    deck.slideParts().length, edits, problems, dupes);

if (problems) {
    console.log('\nnot written - fix the failures above');
    process.exit(1);
}
fs.writeFileSync(OUT, Buffer.from(deck.save()));
console.log('\nwrote ' + OUT);
