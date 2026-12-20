// Checks that the prospecting workbook picks the right eight sheets, in the
// right order, out of what computeAnalytics already built - and that those
// eight match the workbook the client was sent, cell for cell.
//
// The sheets come from the workbook the mapper uploaded for the reference run,
// which is computeAnalytics' own output. That is the real boundary: nothing
// here recomputes them, so this checks the selection and the ordering, which
// is all that is left to get wrong.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { prospecting, toWorkbook, SHEETS } = require(path.join(ROOT, 'alford_workbooks'));

const DIR = 'ref/2026.10.21 14.50/';
const upload = XLSX.readFile(DIR + 'Uploaded Data/Pulmonary Fibrosis Foundation - Corporate Data File.xlsx',
                             { cellFormula: false });
const want = XLSX.readFile(DIR + 'Pulmonary Fibrosis Foundation - Corporate Prospecting.xlsx',
                           { cellFormula: false });

// Stand in for the computeAnalytics result, reading back the sheets it wrote.
const table = name => {
  const a = XLSX.utils.sheet_to_json(upload.Sheets[name], { header: 1, defval: '' });
  return { columns: a[0] || [], rows: a.slice(1) };
};
const result = {};
SHEETS.forEach(s => { if (upload.Sheets[s[0]]) result[s[1]] = table(s[0]); });

const got = prospecting(result);
const grid = rows => {
  const clean = rows.map(r => r.map(c => String(c == null ? '' : c).trim()))
                    .filter(r => r.some(c => c !== ''));
  const width = Math.max(0, ...clean.map(r => r.length));
  let hi = width - 1;
  while (hi >= 0 && !clean.some(r => (r[hi] || '') !== '')) hi--;
  return clean.map(r => { const o = []; for (let c = 0; c <= hi; c++) o.push(r[c] || ''); return o; });
};

console.log('tab order ours     : %j', Object.keys(got));
console.log('tab order delivered: %j', want.SheetNames);
let fails = Object.keys(got).join('|') === want.SheetNames.join('|') ? 0 : 1;
if (fails) console.log('   TAB ORDER DIFFERS');

let ok = 0;
for (const name of want.SheetNames) {
  if (!got[name]) { fails++; console.log('   %s : not produced', name); continue; }
  const a = grid(got[name]);
  const b = grid(XLSX.utils.sheet_to_json(want.Sheets[name], { header: 1, defval: '' }));
  if (JSON.stringify(a) === JSON.stringify(b)) { ok++; continue; }
  fails++;
  console.log('   %s : %d rows vs %d', name, a.length, b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) {
      console.log('      row %d  ours %j\n              theirs %j', i,
        a[i].join(','). slice(0, 110), b[i].join(',').slice(0, 110));
      break;
    }
  }
}
console.log('\nsheets matching the delivered workbook : %d', ok);
console.log('problems                               : %d', fails);

// And it has to produce a workbook a reader can open.
const wb = toWorkbook(got, XLSX);
const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
const reread = XLSX.read(bytes, { type: 'buffer' });
console.log('written and re-read                    : %d sheets, %d bytes',
  reread.SheetNames.length, bytes.length);
