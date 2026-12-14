/*
 * giftpair.js — is slide 12 still a mirror pair?
 *
 *   node test/alford/giftpair.js [deck.pptx]
 *
 * Average and Median Gift are one picture split down the middle: two charts of
 * the same width, a column of type labels dividing the gap, a heading flush
 * with each chart's inner edge, and a note below each chart in its column.
 * Nothing about that survives being nudged - a frame dragged half an inch in
 * PowerPoint looks fine on its own and wrong beside its twin.
 *
 * The designed deck arrived with all of it slightly out, and tools/build_deck_2_0.js
 * squares it up by deriving the geometry from the slide's own centre. This
 * checks the result, so a later revision of the designed deck that defeats
 * that step is caught here rather than in a client's deck.
 *
 * With no argument it reads the committed template; give it a built deck to
 * check one that has been through the fill.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const { Deck } = require(path.join(ROOT, 'alford_deck'));

const FILE = process.argv[2]
    || path.join(ROOT, 'templates/alford/Alford_Analytics_Deck_2.0.pptx');
const deck = new Deck(new Uint8Array(fs.readFileSync(FILE)));

const EMU = 914400;
// A sixteenth of a point. Everything here is derived by halving, so a stray
// unit from an odd total is expected; anything a person could see is not.
const SLOP = 800;
const inch = v => (v / EMU).toFixed(3) + '"';

let pass = 0, fail = 0;
function check(what, got, want, slop) {
    const ok = Math.abs(got - want) <= (slop === undefined ? SLOP : slop);
    if (ok) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + ': ' + inch(got) + ' against ' + inch(want)); }
}
function same(what, got, want) {
    const ok = got === want;
    if (ok) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + ': ' + JSON.stringify(got) + ' against ' + JSON.stringify(want)); }
}

// The slide is found by its charts rather than by number, because the fill
// deletes slides and a built deck's twelfth slide is not the template's.
const SLIDE_W = Number(deck.xml('ppt/presentation.xml').match(/<p:sldSz[^>]*cx="(\d+)"/)[1]);
const p = deck.slideParts().filter(q => deck.shapeNames(q).indexOf('AverageGiftChart') >= 0)[0];
if (!p) { console.log('no slide carries AverageGiftChart'); process.exit(1); }

const box = n => deck.shapeBox(p, n);
const avg = box('AverageGiftChart'), med = box('MedianGiftChart');
const note = { avg: box('TextBox 4'), med: box('TextBox 9') };
const line = { avg: box('Straight Connector 11'), med: box('Straight Connector 13') };

console.log('\n%s\n', path.basename(FILE));

console.log('the two charts');
same('the same width', avg.cx, med.cx);
check('mirrored about the centre of the slide', avg.x, SLIDE_W - (med.x + med.cx));
same('level with each other', avg.y, med.y);
same('the same height', avg.cy, med.cy);

// Each chart's bars start at the edge facing the middle and grow outward, so
// the plot's share of its frame decides both how long a bar is for a given
// amount and how much room is left for the value label on the end of it.
console.log('\nthe plots inside them');
const PLOT = /<c:plotArea>\s*<c:layout>\s*<c:manualLayout>[\s\S]*?<c:x val="([\d.]+)"\/>[\s\S]*?<c:w val="([\d.]+)"\/>/;
const plotOf = name => {
    const m = PLOT.exec(deck.xml(deck.chartPartFor(p, name)));
    return m ? { x: Number(m[1]), w: Number(m[2]) } : null;
};
const ap = plotOf('AverageGiftChart'), mp = plotOf('MedianGiftChart');
if (!ap || !mp) { console.log('  FAIL a chart has no manual plot-area layout'); fail++; }
else {
    same('the same share of their frames', ap.w.toFixed(6), mp.w.toFixed(6));
    check('the average plot flush with the inside edge of its frame',
        avg.x + (ap.x + ap.w) * avg.cx, avg.x + avg.cx, EMU / 100);
    check('the median plot flush with the inside edge of its frame',
        med.x + mp.x * med.cx, med.x, EMU / 100);
    check('the bars mirrored about the centre',
        avg.x + ap.x * avg.cx, SLIDE_W - (med.x + (mp.x + mp.w) * med.cx), EMU / 100);
}

console.log('\nthe column of type labels');
const labels = [0, 1, 2, 3, 4, 5, 6, 7].map(i => box('GiftType' + i)).filter(Boolean);
same('all eight are there', labels.length, 8);
labels.forEach(function (b, i) {
    if (b.x !== labels[0].x || b.cx !== labels[0].cx) {
        fail++; console.log('  FAIL GiftType' + i + ' is out of the column');
    }
});
if (labels.length) {
    pass++; console.log('  ok   all in one column');
    check('centred on the slide', labels[0].x * 2 + labels[0].cx, SLIDE_W);
    check('the same gap either side of it',
        labels[0].x - (avg.x + avg.cx), med.x - (labels[0].x + labels[0].cx));
    const clear = labels[0].x - (avg.x + avg.cx);
    if (clear <= 0) { fail++; console.log('  FAIL the labels overlap a chart'); }
    else { pass++; console.log('  ok   clear of both charts by ' + inch(clear)); }
}

console.log('\nthe headings');
const heads = deck.findShapes(p, 'Text Placeholder 3').map(function (sh) {
    const off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sh.xml);
    const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sh.xml);
    const t = (sh.xml.match(/<a:t>[^<]*<\/a:t>/g) || [])
        .map(s => s.replace(/<\/?a:t>/g, '')).join('').trim();
    return off && ext
        ? { t: t, x: Number(off[1]), y: Number(off[2]), cx: Number(ext[1]), cy: Number(ext[2]) }
        : null;
}).filter(Boolean);
const avgHead = heads.filter(h => h.t === 'Average Gift')[0];
const medHead = heads.filter(h => h.t === 'Median Gift')[0];
if (!avgHead || !medHead) { fail++; console.log('  FAIL a heading is missing'); }
else {
    check('"Average Gift" flush with the inside edge of its chart',
        avgHead.x + avgHead.cx, avg.x + avg.cx);
    check('"Median Gift" flush with the inside edge of its chart', medHead.x, med.x);
    same('level with each other', avgHead.y, medHead.y);
}

// The note under each chart takes that chart's column, which is what makes the
// Average text right-aligned with its chart and the Median text left-aligned
// with its own. They sit centred on their accent lines so the two blocks stay
// level whatever number of lines a client's deck runs to.
console.log('\nthe notes below');
check('the average note takes its chart\'s column', note.avg.x, avg.x);
same('and its width', note.avg.cx, avg.cx);
check('the median note takes its chart\'s column', note.med.x, med.x);
same('and its width', note.med.cx, med.cx);
check('the two notes share a middle',
    note.avg.y + note.avg.cy / 2, note.med.y + note.med.cy / 2);
check('and share it with their accent lines',
    note.avg.y + note.avg.cy / 2, line.avg.y + line.avg.cy / 2);
check('the accent lines mirrored about the centre', line.avg.x, SLIDE_W - line.med.x);
same('the lines level with each other', line.avg.y, line.med.y);

['TextBox 4', 'TextBox 9'].forEach(function (n) {
    const sh = deck.findShapes(p, n)[0];
    const sizes = (sh.xml.match(/ sz="(\d+)"/g) || []).map(s => s.slice(5, -1));
    const odd = sizes.filter(s => s !== '1300');
    if (odd.length) { fail++; console.log('  FAIL ' + n + ' is set in ' + odd.join('/') + ', not 13pt'); }
    else { pass++; console.log('  ok   ' + n + ' is set in 13pt'); }
    if (/<a:bodyPr[^>]*anchor="ctr"/.test(sh.xml)) { pass++; console.log('  ok   ' + n + ' is centred in its box'); }
    else { fail++; console.log('  FAIL ' + n + ' is not centred in its box'); }
});

console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
