// Feeds the reference client's own Gift Data and Constituent Data into the port
// and diffs every named value against what Excel produced for the same client.
// The boundary is deliberate: the browser's computeAnalytics already made those
// two sheets, so this tests only what used to be the macro's job.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));
const spec = require('./spec.json');
const live = new Set(require('./used_live.json'));

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate Analytics.xlsm';
const wb = XLSX.readFile(REF, { cellFormula: false, cellNF: false });
const sheet = n => {
  const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
  return { columns: a[0], rows: a.slice(1) };
};

const got = compute(sheet('Gift Data'), sheet('Constituent Data'), {
  fyStartMonth: 'July', threshold: 10000,
  eventNames: ['Webinars','All Other Events',''], spotlightNames: ['',''],
  clientName: 'Pulmonary Fibrosis Foundation - Corporate',
  returnContact: 'Mary Petersen', boardMemberNumber: 18,
});

const blank = v => v === null || v === undefined || String(v).trim() === '';
const near = (a, b) => {
  if (blank(a) && blank(b)) return true;
  const x = typeof a === 'number' ? a : parseFloat(String(a).replace(/[$,%]/g, ''));
  const y = typeof b === 'number' ? b : parseFloat(String(b).replace(/[$,%]/g, ''));
  if (isFinite(x) && isFinite(y)) return Math.abs(x - y) <= Math.max(1e-6, Math.abs(y) * 1e-9);
  return String(a).trim() === String(b).trim();
};

let pass = 0, fail = 0, todo = 0, refBroken = 0;
const fails = [], broken = [];
for (const s of spec) {
  if (!s.sheet) continue;
  if (!live.has(s.name)) continue;   // referenced only inside commented-out VBA                       // broken/÷unresolvable names
  if (!(s.name in got)) { todo++; continue; }   // not ported yet
  if (/^#(REF|VALUE|DIV\/0|N\/A|NUM|NAME)/.test(String(s.value))) {
    refBroken++; broken.push([s.name, String(s.value), String(got[s.name])]); continue;
  }
  if (near(got[s.name], s.value)) pass++;
  else { fail++; fails.push([s.name, got[s.name], s.value]); }
}
console.log('ported and MATCHING the reference : ' + pass);
console.log('ported and WRONG                  : ' + fail);
console.log('not ported yet                    : ' + todo);
console.log('reference itself is an Excel error: ' + refBroken);
if (broken.length) {
  console.log('\nthe reference workbook has an error in these cells:');
  for (const [n, e, g] of broken) console.log('   %s  Excel=%s   ours=%s', n.padEnd(24), e.padEnd(8), g.slice(0,22));
}
if (fails.length) {
  console.log('\nmismatches:');
  for (const [n, g, e] of fails) console.log('   %s\n      got %s\n      exp %s', n.padEnd(26), String(g).slice(0,40), String(e).slice(0,40));
}
