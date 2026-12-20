// Builds the Interactive Modeling workbook and checks it against the one the
// client was sent: the same sheets in the same state, the same Setup values,
// the same table, and the two model sheets carried through unchanged.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { build, Book } = require(path.join(ROOT, 'alford_modeling'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate';
const src = XLSX.readFile(REF + ' Analytics.xlsm', { cellFormula: false, cellNF: false });
const sheet = n => {
  const a = XLSX.utils.sheet_to_json(src.Sheets[n], { header: 1, defval: '' });
  return { columns: a[0], rows: a.slice(1) };
};
const cons = sheet('Constituent Data');
const values = compute(sheet('Gift Data'), cons, {
  fyStartMonth: 'July', threshold: 10000,
  eventNames: ['Webinars', 'All Other Events', ''], spotlightNames: ['', ''],
  clientName: 'Pulmonary Fibrosis Foundation - Corporate',
  returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
  boardMemberNumber: 18,
  now: new Date(2026, 9, 21),       // the reference run's date
});

const out = build(new Uint8Array(fs.readFileSync('in/Alford_Macro.xlsm')), values, cons);
fs.writeFileSync('modeling.xlsx', Buffer.from(out.bytes));
console.log('sheets kept  : %j', out.sheets);
console.log('parts dropped: %d', out.droppedParts);
console.log('size         : %d bytes (delivered %d)', out.bytes.length,
  fs.statSync(REF + ' Interactive Modeling.xlsx').size);

const mine = new Book(out.bytes);
const theirs = new Book(new Uint8Array(fs.readFileSync(REF + ' Interactive Modeling.xlsx')));

let fails = 0;
const check = (label, a, b) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) { fails++; console.log('   %s\n      ours      %j\n      delivered %j', label, a, b); }
  return ok;
};
const state = b => b.sheets().map(s => s.name + (/state="veryHidden"/.test(s.xml) ? ' [hidden]' : ''));
console.log('\nsheets and visibility');
check('sheet list', state(mine), state(theirs));

// Setup, cell by cell
// Both files put the same grid in different places on the sheet, so leading
// and trailing empty columns are trimmed before comparing what is in it.
const grid = (bytes, name) => {
  const wb = XLSX.read(bytes, { type: 'array', cellFormula: false, cellNF: false, WTF: false });
  let rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' })
    .map(r => r.map(c => (c === '' || c == null) ? '' : c))
    .filter(r => r.some(c => String(c).trim() !== ''));
  const used = c => rows.some(r => String(r[c] ?? '').trim() !== '');
  let lo = 0, hi = Math.max(...rows.map(r => r.length)) - 1;
  while (lo <= hi && !used(lo)) lo++;
  while (hi >= lo && !used(hi)) hi--;
  return rows.map(r => { const o = []; for (let c = lo; c <= hi; c++) o.push(String(r[c] ?? '')); return o; });
};
const theirBytes = new Uint8Array(fs.readFileSync(REF + ' Interactive Modeling.xlsx'));
console.log('\nSetup sheet');
check('Setup values', grid(out.bytes, 'Setup'), grid(theirBytes, 'Setup'));

console.log('\nConstituent Data');
const a = grid(out.bytes, 'Constituent Data'), b = grid(theirBytes, 'Constituent Data');
check('row count', a.length, b.length);
check('header row', a[0], b[0]);
let rowsBad = 0, first = null;
for (let i = 1; i < Math.min(a.length, b.length); i++) {
  const n = Math.min(a[i].length, b[i].length);
  for (let c = 0; c < n; c++) {
    const x = a[i][c], y = b[i][c];
    const nx = parseFloat(x), ny = parseFloat(y);
    const same = (isFinite(nx) && isFinite(ny)) ? Math.abs(nx - ny) < 1e-9
                                                : String(x).trim() === String(y).trim();
    if (!same) { rowsBad++; if (!first) first = [i, c, x, y]; break; }
  }
}
if (rowsBad) { fails++; console.log('   %d rows differ, first at row %d col %d: %j vs %j',
  rowsBad, first[0], first[1], first[2], first[3]); }

// The two model sheets must come through from the template untouched.
console.log('\nmodel sheets carried through from the template');
const tmpl = new Book(new Uint8Array(fs.readFileSync('in/Alford_Macro.xlsm')));
const partOf = (b, n) => b.sheets().filter(s => s.name === n)[0].part;
// Cached results are stripped so everything recomputes, so compare the
// formulas rather than the bytes: those must come through untouched.
const formulas = x => (x.match(/<f\b[^>]*\/>|<f\b[^>]*>[\s\S]*?<\/f>/g) || []);
['Projections by Year', 'Giving Targets'].forEach(n => {
  const t = formulas(tmpl.xml(partOf(tmpl, n))), m = formulas(mine.xml(partOf(mine, n)));
  if (JSON.stringify(t) === JSON.stringify(m)) {
    console.log('   %s : all %d formulas identical to the template', n, t.length);
  } else { fails++; console.log('   %s : CHANGED (%d vs %d formulas)', n, m.length, t.length); }
});

// Defined names: the ones the model sheets read must still resolve.
console.log('\ndefined names the model sheets need');
const named = x => {
  const o = {};
  (x.xml('xl/workbook.xml').match(/<definedName\b[^>]*>[\s\S]*?<\/definedName>/g) || []).forEach(d => {
    const n = /name="([^"]+)"/.exec(d), v = />([\s\S]*?)<\/definedName>/.exec(d);
    if (n) o[n[1]] = v ? v[1] : '';
  });
  return o;
};
const nm = named(mine), nt = named(theirs);
['ClientName', 'CurrentFY', 'DataYears', 'EndYear', 'FYStartMonth', 'FYStartMonthNumber',
 'OldestYear', 'ReturnEmail', 'StartYear'].forEach(k => {
  const ours = nm[k], want = nt[k];
  const ok = ours === want || (k === 'ReturnEmail' && (ours || '').replace(/:\$C\$\d+$/, '') === (want || '').replace(/:\$C\$\d+$/, ''));
  if (!ok) { fails++; console.log('   %-20s ours %-18s delivered %s', k, ours, want); }
  else console.log('   %-20s %s', k, ours);
});
const stillRef = Object.keys(nm).filter(k => nm[k] !== '#REF!' && !/#REF!/.test(nm[k])).length;
console.log('\nnames still resolving: %d of %d (delivered %d of %d)',
  stillRef, Object.keys(nm).length,
  Object.keys(nt).filter(k => !/#REF!/.test(nt[k])).length, Object.keys(nt).length);

console.log('\n%s', fails ? fails + ' CHECKS FAILED' : 'all checks passed');
