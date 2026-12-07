// Diffs the prospecting workbook this builds against the one the client was
// sent, sheet by sheet and cell by cell.
const XLSX = require('/home/user/mapper-scripts/node_modules/xlsx');
const { prospecting } = require('/home/user/mapper-scripts/alford_workbooks');

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate';
const src = XLSX.readFile(REF + ' Analytics.xlsm', { cellFormula: false, cellNF: false });
const a = XLSX.utils.sheet_to_json(src.Sheets['Constituent Data'], { header: 1, defval: '' });
const got = prospecting({ columns: a[0], rows: a.slice(1) });

const want = XLSX.readFile(REF + ' Prospecting.xlsx', { cellFormula: false, cellNF: false });
const same = (x, y) => {
  const nx = typeof x === 'number' ? x : parseFloat(String(x).replace(/[$,]/g, ''));
  const ny = typeof y === 'number' ? y : parseFloat(String(y).replace(/[$,]/g, ''));
  if (isFinite(nx) && isFinite(ny)) return Math.abs(nx - ny) <= Math.max(1e-6, Math.abs(ny) * 1e-9);
  return String(x == null ? '' : x).trim() === String(y == null ? '' : y).trim();
};

let ok = 0, bad = 0;
const notes = [];
for (const name of want.SheetNames) {
  const theirs = XLSX.utils.sheet_to_json(want.Sheets[name], { header: 1, defval: '' })
    .filter(r => r.some(c => String(c).trim() !== ''));
  const mine = (got[name] || []).filter(r => r.some(c => String(c).trim() !== ''));
  if (!got[name]) { bad++; notes.push([name, 'sheet not produced', '']); continue; }
  if (mine.length !== theirs.length) {
    bad++; notes.push([name, mine.length + ' rows', theirs.length + ' rows']);
    continue;
  }
  let rowBad = 0, firstBad = null;
  for (let r = 0; r < theirs.length; r++) {
    const w = theirs[r], m = mine[r];
    const n = Math.max(w.length, m.length);
    for (let c = 0; c < n; c++) {
      if (!same(m[c], w[c])) {
        rowBad++;
        if (!firstBad) firstBad = [r, c, m[c], w[c]];
        break;
      }
    }
  }
  if (rowBad) {
    bad++;
    notes.push([name, rowBad + ' of ' + theirs.length + ' rows differ, first at row '
      + firstBad[0] + ' col ' + firstBad[1] + ': ' + JSON.stringify(firstBad[2]),
      JSON.stringify(firstBad[3])]);
  } else { ok++; }
}
const extra = Object.keys(got).filter(n => !want.SheetNames.includes(n));
console.log('sheets matching the delivered workbook : %d', ok);
console.log('sheets differing                       : %d', bad);
if (extra.length) console.log('sheets we add that it does not        : %j', extra);
for (const [n, m, w] of notes) {
  console.log('   %s', n);
  console.log('      ours      %s', m);
  console.log('      delivered %s', w);
}
