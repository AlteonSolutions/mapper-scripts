/*
 * modelingbrand.js — each brand's modeling workbook wears its own colours.
 *
 *   node test/alford/modelingbrand.js [--out <dir>]
 *
 * The modeling workbook is built from a brand's macro file, named by its
 * profile in alford_pipeline.js. HF had none and borrowed Alford's, so HF's
 * clients got Alford's teal rules on Projections by Year and Giving Targets.
 * tools/build_hf_macro.js now makes HF's from Alford's with HF's colours
 * (Duke, 21 Dec 2026). This builds both brands' workbooks from the synthetic
 * upload, through the profile, the way a pilot run does, and checks:
 *
 *   - HF's has no 006D63 anywhere and draws its rules in HF's plum, 56153C
 *   - Alford's still has its teal, twelve times
 *   - the two differ in xl/styles.xml and nowhere else, so HF's workbook is
 *     Alford's model with only the colour changed
 *
 * --out keeps both workbooks, for rendering or for comparing a build before
 * and after a change. Needs no client files.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const fflate = require('fflate');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));
const { build } = require(path.join(ROOT, 'alford_modeling'));
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

const args = process.argv.slice(2);
const OUT = args.indexOf('--out') >= 0 ? args[args.indexOf('--out') + 1]
    : fs.mkdtempSync(path.join(os.tmpdir(), 'modelingbrand-'));
fs.mkdirSync(OUT, { recursive: true });
const FIXTURE = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + g); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
}

// The synthetic upload, in the shapes mapper.js hands computeAnalytics.
const wb = XLSX.readFile(FIXTURE, { cellDates: true });
const rows = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1);
const giftRows = rows('Gift Data').map(r => [r[0], r[1], r[2], r[4], '', '', '']);
const consRows = rows('Constituent Data').map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);
const result = computeAnalytics(giftRows, consRows, {
    fyStartMonth: 'July', threshold: 10000, today: new Date(Date.UTC(2026, 11, 19)), includeLifetimeAndManager: true,
    lastFullYearOnly: true
});
const values = compute(result.gift, result.constituent, {
    fyStartMonth: 'July', threshold: 10000, clientName: 'Synthetic Arts Center',
    returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
    boardMemberNumber: 18, fundraisingExpenses: 250000, eventNames: [], spotlightNames: []
});

const dec = new TextDecoder();
const built = {};
pipeline.brands.forEach(brand => {
    const macro = pipeline.profileFor(brand).macro;
    const out = build(new Uint8Array(fs.readFileSync(path.join(ROOT, macro))), values, result.constituent);
    const file = path.join(OUT, brand + ' Interactive Modeling.xlsx');
    fs.writeFileSync(file, Buffer.from(out.bytes));
    built[brand] = { macro, parts: fflate.unzipSync(out.bytes), file };
});
const styles = b => dec.decode(built[b].parts['xl/styles.xml']);
const times = (s, needle) => s.split(needle).length - 1;

console.log('\nHey Fundraiser!, built from %s', built.hf.macro);
check('its own macro, not Alford\'s', built.hf.macro, 'templates/hf/HF_Analytics_Macro.xlsm');
check('no Alford teal anywhere in the workbook',
    Object.keys(built.hf.parts).filter(p => /006D63/i.test(dec.decode(built.hf.parts[p]))), []);
check('HF\'s plum in its styles', times(styles('hf'), 'rgb="FF56153C"'), 12);

console.log('\nAlford, built from %s', built.alford.macro);
check('Alford\'s teal, as before', times(styles('alford'), 'rgb="FF006D63"'), 12);
check('no HF plum', /56153C/i.test(styles('alford')), false);

console.log('\nthe two side by side');
const names = Object.keys(built.alford.parts).sort();
check('the same parts', Object.keys(built.hf.parts).sort(), names);
const same = (a, b) => a && b && a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
check('identical but for xl/styles.xml',
    names.filter(n => !same(built.alford.parts[n], built.hf.parts[n])), ['xl/styles.xml']);
// Model sheets still Alford's model: the same formulas on both.
['Projections by Year', 'Giving Targets'].forEach(n => {
    const f = b => {
        const w = XLSX.read(fs.readFileSync(built[b].file), { cellFormula: true });
        const s = w.Sheets[n] || {};
        return Object.keys(s).filter(k => k[0] !== '!' && s[k].f).length;
    };
    check(n + ': formulas on both', f('hf') > 0 && f('hf') === f('alford'), true);
});

console.log('\nworkbooks in %s', OUT);
console.log('%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
