// Slides 11-13, the donor journey, against a deck the macro produced.
//
// These slides went untested for the whole build because the client everything
// else was verified against had no journey data, so the macro deleted them and
// the comparison never saw a single one of their shapes. They came out blank on
// the first client that kept them.
//
// The reference is any deck the old pipeline made, plus a workbook holding the
// Constituent Data it was made from - the Interactive Modeling / Giving Circles
// file carries exactly that sheet, which is what these values are computed off.
//
//   node test/alford/donorjourney.js <macro deck.pptx> <workbook with Constituent Data.xlsx>
const fs = require('fs');
const XLSX = require('/home/user/mapper-scripts/node_modules/xlsx');
const C = require('/home/user/mapper-scripts/alford_ppt_compute');
const D = require('/home/user/mapper-scripts/alford_deck');
const { Deck } = D;
const { fill } = require('/home/user/mapper-scripts/alford_deck_fill');

const DECK = process.argv[2], DATA = process.argv[3];
if (!DECK || !DATA) {
  console.error('usage: donorjourney.js <macro deck.pptx> <workbook with Constituent Data.xlsx>');
  process.exit(2);
}

const wb = XLSX.readFile(DATA, { cellFormula: false, cellNF: false, sheets: ['Constituent Data'] });
const a = XLSX.utils.sheet_to_json(wb.Sheets['Constituent Data'], { header: 1, defval: '' });
if (!a.length) { console.error('that workbook has no Constituent Data sheet'); process.exit(2); }
console.log('%d constituents from %s', a.length - 1, DATA.split('/').pop());

// The journey reads only constituent columns, so the gift table can be empty.
// EndYear comes from the year columns on Constituent Data either way.
const values = C.compute(
  { columns: ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Type', 'Event', 'Spotlights'], rows: [] },
  { columns: a[0], rows: a.slice(1) },
  { fyStartMonth: 'July', threshold: 10000, clientName: 'x', returnContact: 'x',
    returnEmail: 'x', boardMemberNumber: 0 });

const mine = new Deck(new Uint8Array(fs.readFileSync('/home/user/mapper-scripts/templates/alford/Alford_Analytics_Deck.pptx')));
fill(mine, values, { XLSX: XLSX, now: new Date(2026, 9, 1), logo: null, maps: false });
const macro = new Deck(new Uint8Array(fs.readFileSync(DECK)));

function shapeText(d, name) {
  const p = d.slideParts().find(p => d.shapeNames(p).indexOf(name) >= 0);
  if (!p) return null;
  const sh = D._findShape(d.xml(p), name);
  if (!sh) return null;
  return (sh.xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || []).map(r => r.slice(5, -6)).join('')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
function chartValues(d, name) {
  const p = d.slideParts().find(p => d.shapeNames(p).indexOf(name) >= 0);
  if (!p) return null;
  const cp = d.chartPartFor(p, name);
  if (!cp) return null;
  const xml = d.xml(cp) || '';
  return (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(s => {
    const v = (s.match(/<c:val>[\s\S]*?<\/c:val>/) || [''])[0];
    return (v.match(/<c:v>([^<]*)<\/c:v>/g) || []).map(x => Number(x.slice(5, -6)));
  }).reduce((acc, x) => acc.concat(x), []);
}

let checked = 0, fails = 0;
function report(label, ok, mineVal, theirs) {
  checked++;
  if (ok) { console.log('  ok   %s', label); return; }
  fails++;
  console.log('  FAIL %s', label);
  console.log('        ours  %s', JSON.stringify(mineVal).slice(0, 150));
  console.log('        macro %s', JSON.stringify(theirs).slice(0, 150));
}

console.log('\ntext:');
for (let y = 1; y <= 5; y++) {
  for (const kind of ['Details', 'Totals']) {
    const n = 'Year' + y + kind;
    const t = shapeText(macro, n);
    if (t === null) { console.log('  --   %s not on the reference deck', n); continue; }
    report(n, shapeText(mine, n) === t, shapeText(mine, n), t);
  }
}

console.log('\ncharts:');
for (let y = 1; y <= 5; y++) {
  const n = 'Year' + y + 'Chart';
  const t = chartValues(macro, n);
  if (t === null) { console.log('  --   %s not on the reference deck', n); continue; }
  const m = chartValues(mine, n);
  const ok = m && m.length === t.length && m.every((x, i) => Math.abs(x - t[i]) < 1e-9);
  report(n, ok, m, t);
  // A chart still carrying the template's even split never got filled. That is
  // how this shipped: four 0.25s and five 0.2s that look like real data.
  if (m && m.length && m.every(x => Math.abs(x - m[0]) < 1e-12)) {
    console.log('       (every segment equal - this chart looks unfilled)');
  }
}

console.log('\n%d checked, %d differing', checked, fails);
process.exit(fails ? 1 : 0);
