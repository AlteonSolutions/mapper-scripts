/*
 * build_hf_macro.js — Hey Fundraiser!'s modeling workbook source, made from
 * Alford's macro by swapping Alford's colours for HF's.
 *
 *   node tools/build_hf_macro.js templates/alford/Alford_Analytics_Macro.xlsm templates/hf/HF_Analytics_Macro.xlsm
 *
 * HF has no macro of its own. Its modeling workbook is built from Alford's,
 * whose two delivered sheets - Projections by Year and Giving Targets - carry
 * through byte for byte and so kept Alford's look. Duke decided HF gets its
 * own colours (21 Dec 2026). The workbook names no brand; the only thing of
 * Alford's in it is colour, and all of that is in xl/styles.xml:
 *
 *   - FF006D63, Alford's theme accent 1 (its teal), eleven times as border
 *     colours. Projections by Year draws its rules with 26 of the cell styles
 *     that use them and Giving Targets with 9. No fill, font or conditional
 *     format uses it, and there is no lighter teal tint anywhere.
 *   - Alford's accents 1-5 in <mruColors>, the "Recent Colours" row of
 *     Excel's colour picker. No cell uses them, but an HF client opening the
 *     picker would be offered Alford's palette.
 *
 * Every other colour is an Excel or Office default: the built-in Good, Bad,
 * Neutral, Input, Output, Calculation, Linked Cell, Check Cell, Note and
 * Warning styles, Office 2023's table blues on the hidden Constituent Data
 * sheet, and the Office 2013-2022 theme, which is the workbook's theme. Those
 * are left alone.
 *
 * Each Alford colour becomes HF's colour in the same theme slot of HF's own
 * design, templates/hf/HF_Analytics_Deck.pptx: accent 1 is 56153C, the plum
 * mapper.js themes HF's pages with. Nothing is invented. The script reads
 * both decks' themes and fails if either has moved.
 *
 * Only xl/styles.xml changes. Every other part is written back with the bytes
 * it had, which the script checks after writing; vbaProject.bin and the rest
 * are carried as they were, and alford_modeling.js strips the VBA as it
 * always did. Like build_deck_2_0.js, it asserts exactly what it is about to
 * touch and writes nothing if any of it has changed. Do not edit the
 * workbook in Excel instead: Excel rewrites every part on save.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const fflate = require('fflate');

const ROOT = path.join(__dirname, '..');
const [SRC, OUT] = process.argv.slice(2);
if (!SRC || !OUT) {
    console.error('usage: node tools/build_hf_macro.js <Alford_Analytics_Macro.xlsm> <HF_Analytics_Macro.xlsm>');
    process.exit(2);
}

let edits = 0, problems = 0;
function fail(msg) { problems++; console.log('  FAIL  ' + msg); }
function did(msg) { edits++; console.log('  ok    ' + msg); }

const dec = new TextDecoder('utf-8'), enc = new TextEncoder();
const unzip = file => fflate.unzipSync(new Uint8Array(fs.readFileSync(file)));
const count = (s, needle) => s.split(needle).length - 1;

// A deck's theme accents, by slot.
function accents(deckFile) {
    const z = unzip(path.join(ROOT, deckFile));
    const t = dec.decode(z['ppt/theme/theme1.xml']);
    const out = {};
    for (const m of t.matchAll(/<a:(accent\d)>[\s\S]*?(?:val|lastClr)="([0-9A-Fa-f]{6})"[\s\S]*?<\/a:\1>/g)) {
        out[m[1]] = m[2].toUpperCase();
    }
    return out;
}

// ---- the two designs ------------------------------------------------------
console.log('\nthe two designs\' theme accents');
const ALFORD = accents('templates/alford/Alford_Analytics_Deck_2.0.pptx');
const HF = accents('templates/hf/HF_Analytics_Deck.pptx');
const WANT_ALFORD = { accent1: '006D63', accent2: '2FB886', accent3: 'C1E11D', accent4: 'F99E33', accent5: 'FFEF6C' };
const WANT_HF = { accent1: '56153C', accent2: 'BA2785', accent3: 'BBA16F', accent4: '2B2B2B', accent5: 'FFC4EA' };
for (const k of Object.keys(WANT_ALFORD)) {
    if (ALFORD[k] !== WANT_ALFORD[k]) fail('Alford\'s ' + k + ' is ' + ALFORD[k] + ', expected ' + WANT_ALFORD[k]);
    if (HF[k] !== WANT_HF[k]) fail('HF\'s ' + k + ' is ' + HF[k] + ', expected ' + WANT_HF[k]);
}
// mapper.js themes HF's pages with accent 1; the workbook should match them.
const mapper = fs.readFileSync(path.join(ROOT, 'mapper.js'), 'utf8');
if (!/isHF \? '#56153C'/.test(mapper)) fail('mapper.js no longer themes HF with #56153C');
if (!problems) did('Alford accents 1-5 ' + Object.values(ALFORD).slice(0, 5).join(' ')
    + ' -> HF ' + Object.values(HF).slice(0, 5).join(' '));

// ---- the macro --------------------------------------------------------------
const zip = unzip(SRC);
let styles = dec.decode(zip['xl/styles.xml']);
const mru = (/<mruColors>[\s\S]*?<\/mruColors>/.exec(styles) || [''])[0];
const outsideMru = styles.replace(mru, '');

console.log('\nwhat is about to change');
// The teal: eleven border colours and one recent colour, and nowhere else.
const teal = 'rgb="FF006D63"';
const borders = (/<borders\b[\s\S]*?<\/borders>/.exec(styles) || [''])[0];
if (count(styles, teal) !== 12) fail('expected FF006D63 12 times in xl/styles.xml, found ' + count(styles, teal));
else if (count(borders, teal) !== 11 || count(mru, teal) !== 1) {
    fail('expected FF006D63 11 times in <borders> and once in <mruColors>, found '
        + count(borders, teal) + ' and ' + count(mru, teal));
} else did('FF006D63: 11 border colours and 1 recent colour, nowhere else');
// The other four Alford accents: once each, in the recent colours, never on a cell.
['accent2', 'accent3', 'accent4', 'accent5'].forEach(k => {
    const c = 'rgb="FF' + ALFORD[k] + '"';
    if (count(mru, c) !== 1 || count(outsideMru, c) !== 0) {
        fail('expected FF' + ALFORD[k] + ' (Alford ' + k + ') once, in <mruColors> only; found '
            + count(mru, c) + ' there and ' + count(outsideMru, c) + ' elsewhere');
    }
});
// None of HF's colours already there, or a swap could not be told from a carry-over.
Object.values(WANT_HF).forEach(c => {
    if (count(styles, 'FF' + c) !== 0) fail('FF' + c + ' is already in xl/styles.xml');
});
// The workbook's theme is still Office's, so no Alford colour hides in it.
const theme = dec.decode(zip['xl/theme/theme1.xml']);
if (!/<a:clrScheme name="Office 2013 - 2022"/.test(theme) || /006D63/i.test(theme)) fail('xl/theme/theme1.xml is no longer the Office 2013 - 2022 scheme');
else did('the workbook\'s theme is Office\'s, with no Alford colour in it');

if (problems) {
    console.log('\n%d edits, %d failures\n\nnot written - fix the failures above', edits, problems);
    process.exit(1);
}

// ---- the swap ---------------------------------------------------------------
console.log('\nswapping');
const borderSwapped = borders.split(teal).join('rgb="FF' + HF.accent1 + '"');
styles = styles.replace(borders, () => borderSwapped);
did('border colours FF006D63 -> FF' + HF.accent1 + ' (11)');
let newMru = mru;
['accent1', 'accent2', 'accent3', 'accent4', 'accent5'].forEach(k => {
    newMru = newMru.replace('rgb="FF' + ALFORD[k] + '"', 'rgb="FF' + HF[k] + '"');
});
styles = styles.replace(mru, () => newMru);
did('recent colours: Alford accents 1-5 -> HF accents 1-5');
zip['xl/styles.xml'] = enc.encode(styles);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(fflate.zipSync(zip, { level: 6 })));

// ---- what was written -------------------------------------------------------
console.log('\nchecking what was written');
const before = unzip(SRC), after = unzip(OUT);
const names = Object.keys(before);
const same = (a, b) => a && b && a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const changed = names.filter(n => !same(before[n], after[n]));
const added = Object.keys(after).filter(n => !(n in before));
if (changed.length !== 1 || changed[0] !== 'xl/styles.xml' || added.length) {
    fail('expected only xl/styles.xml to differ; changed: ' + changed.join(', ') + (added.length ? '; added: ' + added.join(', ') : ''));
} else did('only xl/styles.xml differs; the other ' + (names.length - 1) + ' parts are byte-identical');
const st = dec.decode(after['xl/styles.xml']);
if (/006D63/i.test(st)) fail('006D63 is still in the written styles');
Object.keys(WANT_ALFORD).forEach(k => { if (st.indexOf('FF' + ALFORD[k]) >= 0) fail('Alford ' + k + ' is still there'); });
if (count(st, 'rgb="FF' + HF.accent1 + '"') !== 12) fail('expected FF' + HF.accent1 + ' 12 times');
else did('FF' + HF.accent1 + ' 12 times, no Alford accent left');

console.log('\n%d edits, %d failures', edits, problems);
if (problems) { fs.unlinkSync(OUT); console.log('\nremoved ' + OUT + ' - fix the failures above'); process.exit(1); }
console.log('\nwrote ' + OUT);
