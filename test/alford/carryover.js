/*
 * carryover.js — did the slides that were not redesigned survive the move to
 * the 2.0 template unchanged?
 *
 *   node test/alford/carryover.js <built 2.0 deck.pptx> <delivered 1.0 deck.pptx>
 *
 * seconddeck.js compares two decks slide by slide, which only works while both
 * have the same slides in the same order. Analytics 2.0 moved almost
 * everything - the giving landscape from slide 7 to 5, the gift levels from
 * 8-10 to 14-16 - so position is no longer a shared key.
 *
 * This compares the pairs that are supposed to hold the same thing, named
 * explicitly below, and reports every shape whose text differs. It is the only
 * check that the re-pointing did not quietly hand a slide someone else's
 * numbers, which a diff against nothing would never catch.
 *
 * Slides redesigned in 2.0 are not here: there is no 1.0 slide to compare them
 * to, and inventing one would be worse than admitting it.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const DeckMod = require(path.join(ROOT, 'alford_deck'));
const { Deck } = DeckMod;

const MINE = process.argv[2], THEIRS = process.argv[3];
if (!MINE || !THEIRS) {
    console.error('usage: node test/alford/carryover.js <built 2.0.pptx> <delivered 1.0.pptx>');
    process.exit(2);
}

// 2.0 slide -> the 1.0 slide holding the same thing, by what each is for.
// Only slides whose content was not redesigned.
const PAIRS = [
    ['title',                 1,  1],
    ['about your analytics',  3,  2],
    ['takeaways',             4,  3],
    ['giving landscape',      5,  7],
    ['revenue by constituency', 7, 6],
    ['revenue by fiscal year', 11, 4],
    ['transactions per month', 13, 5],
    ['retention',             23, 14],
    ['retention by gift level', 24, 15],
    ['new, retained and recovered', 25, 16],
    ['donor spotlights',      30, 21],
    ['national footprint',    31, 22],
    ['major gift footprint',  32, 23],
    ['regional footprint',    33, 24],
    ['local footprint',       34, 25],
];

const mine = new Deck(new Uint8Array(fs.readFileSync(MINE)));
const theirs = new Deck(new Uint8Array(fs.readFileSync(THEIRS)));

// Both decks have slides deleted by the time they are delivered, so a slide is
// found by what is on it rather than by its number in the template.
function index(deck) {
    const by = {};
    deck.slideParts().forEach((p, i) => {
        deck.shapeNames(p).forEach(n => {
            const k = n.trim();
            if (k && by[k] === undefined) by[k] = i;
        });
    });
    return by;
}
const mineBy = index(mine), theirsBy = index(theirs);

// A slide's identity, for finding it in a deck that has had slides removed:
// the first of these names present places it.
const ANCHOR = {
    1: ['Month & Year', 'ContactInfo'], 3: ['Fiscal Years Title'], 4: ['Takeaways Title'],
    5: ['GivingbyConstituentcy'], 7: ['RevenuebyConstituency'],
    11: ['TotalRevenueandDonorChart'], 13: ['TransactionsPerMonth'],
    23: ['RetentionRateTrend'], 24: ['RetentionByAmount'], 25: ['AnalysisofDonors'],
    30: ['S21_FindingsBox'], 31: ['AllDonors'], 32: ['MajorDonors'],
    33: ['RegionalDonors'], 34: ['LocalDonors'],
};
const ANCHOR_1 = {
    1: ['Month & Year', 'ContactInfo'], 2: ['Fiscal Years Title'], 3: ['Takeaways Title'],
    7: ['GivingbyConstituentcy'], 6: ['RevenuebyConstituency'],
    4: ['TotalRevenueandDonorChart'], 5: ['TransactionsPerMonth'],
    14: ['RetentionRateTrend'], 15: ['RetentionByAmount'], 16: ['AnalysisofDonors'],
    21: ['S21_FindingsBox'], 22: ['AllDonors'], 23: ['MajorDonors'],
    24: ['RegionalDonors'], 25: ['LocalDonors'],
};
const locate = (by, anchors) => {
    for (const a of anchors || []) if (by[a] !== undefined) return by[a];
    return -1;
};

function textsOf(deck, idx) {
    const part = deck.slideParts()[idx];
    const xml = deck.xml(part);
    const out = {};
    deck.shapeNames(part).forEach(raw => {
        const name = raw.replace(/&amp;/g, '&');
        const sh = DeckMod._findShape(xml, name);
        if (!sh) return;
        // Slide-number fields are recomputed on open, so whatever is cached
        // in either file means nothing.
        if (/<a:fld[^>]*type="slidenum"/.test(sh.xml)) return;
        // Nor does the text inside a hidden shape. Both templates leave their
        // own sample wording in a dial that is switched off - 1.0 an obvious
        // "XX%", 2.0 a realistic "37%" - and neither is on the slide anyone
        // sees. Comparing them reports a difference that is only a difference
        // between two templates' placeholder text.
        if (/<p:cNvPr[^>]*hidden="1"/.test(sh.xml.slice(0, 400))) return;
        const t = (sh.xml.match(/<a:t>[^<]*<\/a:t>/g) || [])
            .map(s => s.replace(/<\/?a:t>/g, '')).join('');
        if (t.trim()) out[name] = t;
    });
    return out;
}

let same = 0, differ = 0, absent = 0, skipped = 0;
const diffs = [];
PAIRS.forEach(([what, a, b]) => {
    const ia = locate(mineBy, ANCHOR[a]), ib = locate(theirsBy, ANCHOR_1[b]);
    if (ia < 0 || ib < 0) {
        skipped++;
        console.log('  --   ' + what.padEnd(30) + ' not in both decks');
        return;
    }
    const ta = textsOf(mine, ia), tb = textsOf(theirs, ib);
    let s = 0, d = 0;
    Object.keys(tb).forEach(name => {
        if (ta[name] === undefined) { absent++; return; }
        if (ta[name] === tb[name]) s++;
        else { d++; diffs.push([what, name, ta[name], tb[name]]); }
    });
    same += s; differ += d;
    console.log('  ' + (d ? 'XX' : 'ok') + ' ' + what.padEnd(30)
        + String(s).padStart(3) + ' same, ' + String(d).padStart(3) + ' differing');
});

if (diffs.length) {
    console.log('\ndifferences:');
    diffs.forEach(([what, name, a, b]) => {
        console.log('   %s / %s\n      2.0 %s\n      1.0 %s', what, name,
            JSON.stringify(a.slice(0, 90)), JSON.stringify(b.slice(0, 90)));
    });
}

console.log('\n%d shapes identical, %d differing, %d on the old deck only, %d pairs skipped',
    same, differ, absent, skipped);
process.exit(differ ? 1 : 0);
