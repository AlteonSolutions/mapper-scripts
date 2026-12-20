// Diffs the ported chart blocks against the "For PPT" cells the reference run
// left behind. Each block is read back out of the reference workbook at the
// addresses SetChartRanges points its named ranges at, so this compares the
// numbers the charts were actually drawn from, not a re-derivation of them.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate Analytics.xlsm';
const wb = XLSX.readFile(REF, { cellFormula: false, cellNF: false });
const sheet = n => {
  const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
  return { columns: a[0], rows: a.slice(1) };
};
const PPT = wb.Sheets['For PPT'];
const cell = (c, r) => {
  const v = PPT[XLSX.utils.encode_cell({ c: c - 1, r: r - 1 })];
  return v === undefined ? '' : v.v;
};
const row = (r, c0, c1) => { const o = []; for (let c = c0; c <= c1; c++) o.push(cell(c, r)); return o; };

const got = compute(sheet('Gift Data'), sheet('Constituent Data'), {
  fyStartMonth: 'July', threshold: 10000,
  eventNames: ['Webinars', 'All Other Events', ''], spotlightNames: ['', ''],
  clientName: 'Pulmonary Fibrosis Foundation - Corporate',
  returnContact: 'Mary Petersen', boardMemberNumber: 18,
});
const ch = got.charts;
const DY = got.DataYears;

const blank = v => v === null || v === undefined || String(v).trim() === '';
const near = (a, b) => {
  if (blank(a) && blank(b)) return true;
  const n = v => typeof v === 'number' ? v : parseFloat(String(v).replace(/[$,%]/g, ''));
  const x = n(a), y = n(b);
  if (isFinite(x) && isFinite(y)) return Math.abs(x - y) <= Math.max(1e-6, Math.abs(y) * 1e-9);
  return String(a).trim() === String(b).trim();
};

let pass = 0, fail = 0;
const fails = [];
function check(name, mine, theirs) {
  const n = Math.max(mine.length, theirs.length);
  let ok = true;
  for (let i = 0; i < n; i++) if (!near(mine[i], theirs[i])) ok = false;
  if (ok) pass++;
  else { fail++; fails.push([name, mine, theirs]); }
}

// Slide 4 | R39:42, the last DataYears columns ending at N
check('s4 fy labels', ch.slide4.categories, row(39, 15 - DY, 14));
check('s4 revenue', ch.slide4.rest, row(40, 15 - DY, 14));
check('s4 large gifts', ch.slide4.large, row(41, 15 - DY, 14));
check('s4 donors', ch.slide4.donors, row(42, 15 - DY, 14));

// Slide 4 second chart | R45:46 C5:11
check('s4b average', ch.slide4b.average, row(45, 5, 11));
check('s4b median', ch.slide4b.median, row(46, 5, 11));

// Slide 5 | R50:62 C2:7 - month name in B, three years in E..G
check('s5 months', ch.slide5.categories, [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62].map(r => cell(2, r)));
for (let s = 0; s < 3; s++) {
  check('s5 ' + ch.slide5.years[s],
    ch.slide5.series[s],
    [51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62].map(r => cell(5 + s, r)));
}

// Slide 6 | R67:74 C5:9
check('s6 fy labels', ch.slide6.categories, row(67, 5, 9));
ch.slide6.rows.forEach((r, i) => check('s6 ' + r.type, r.values, row(68 + i, 5, 9)));

// Slide 7 | R83:86 C5
check('s7 shares', ch.slide7.values, [83, 84, 85, 86].map(r => cell(5, r)));

// Slides 8-10 | R100:145 C2:10, staggered three rows per level
ch.slide8.levels.forEach((lv, i) => {
  const base = 101 + 4 * i;
  check('s8 ' + lv.label + ' labels', [cell(2, base + 2)], [lv.label]);
  check('s8 ' + lv.label + ' counts',
    lv.years.map(y => y.count),
    [cell(5, base + 1), cell(7, base + 2), cell(9, base + 3)]);
  check('s8 ' + lv.label + ' bar text',
    lv.years.map(y => y.label),
    [cell(6, base + 1), cell(8, base + 2), cell(10, base + 3)]);
});

// Slide 14 | R238:239 C5:(4+DataYears-1)
check('s14 fy labels', ch.slide14.categories, row(238, 5, 4 + DY - 1));
check('s14 rates', ch.slide14.values, row(239, 5, 4 + DY - 1));

// Slide 15 | R252:258 C5:7
// The reference run's year row is reversed against the current macro's, so its
// numbers are a different (and wrong) pairing of years. Compared for the record.
check('s15 fy labels [known]', ch.slide15.categories, row(252, 5, 7));
ch.slide15.rows.forEach((r, i) => check('s15 ' + r.label + ' [known]', r.values, row(253 + i, 5, 7)));

// Slide 16 | R317:321 C5:(4+DataYears-1)
check('s16 fy labels', ch.slide16.categories, row(317, 5, 4 + DY - 1));
check('s16 new', ch.slide16.newDonors, row(318, 5, 4 + DY - 1));
check('s16 retained', ch.slide16.retained, row(319, 5, 4 + DY - 1));
check('s16 recovered', ch.slide16.recovered, row(320, 5, 4 + DY - 1));
check('s16 total', ch.slide16.total, row(321, 5, 4 + DY - 1));

// Slide 17 | R339:342 C5:7
check('s17 fy labels', ch.slide17.categories, row(339, 5, 7));
check('s17 share', ch.slide17.share, row(340, 5, 7));
check('s17 participation', ch.slide17.participation, row(341, 5, 7));
check('s17 total', ch.slide17.total, row(342, 5, 7));

// Slides 18-20 | R348/356/364 C7:16
[[18, 349], [19, 357], [20, 365]].forEach(([n, r]) =>
  check('s' + n + ' ' + (ch['slide' + n].name || '(no event)'), ch['slide' + n].values, row(r, 7, 16)));

// Slide 21 | R375 and R382, C7:16
ch.slide21.series.forEach((s, i) =>
  check('s21 spotlight ' + (i + 1), s.values, row(i === 0 ? 375 : 382, 7, 16)));

const expected = fails.filter(f => /\[known\]/.test(f[0]));
const real = fails.filter(f => !/\[known\]/.test(f[0]));
console.log('chart blocks matching the reference : ' + pass);
console.log('differing, expected (slide 15)      : ' + expected.length);
console.log('differing, NOT expected             : ' + real.length);
const show = f => {
  for (const [n, g, e] of f) {
    console.log('   ' + n);
    console.log('      got ' + JSON.stringify(g).slice(0, 150));
    console.log('      exp ' + JSON.stringify(e).slice(0, 150));
  }
};
if (real.length) { console.log('\nmismatches:'); show(real); }
if (expected.length) {
  console.log('\nslide 15: the workbook cells disagree with the deck that run produced.');
  console.log('decktest.js confirms our chart matches the delivered one.');
  show(expected);
}
