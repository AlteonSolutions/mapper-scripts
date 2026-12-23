const X = require('../../node_modules/xlsx');
const SRC = require('path').join(__dirname, '../../test/alford/fixtures/Synthetic Theatre Co - Development Data File.xlsx');
const col = (ws, name) => { const r = X.utils.decode_range(ws['!ref']); for (let c = 0; c <= r.e.c; c++) { const v = ws[X.utils.encode_cell({ r: 0, c })]; if (v && v.v === name) return [c, r.e.r]; } throw name; };
const swap = (ws, name, f) => { const [c, n] = col(ws, name); let k = {}; for (let r = 1; r <= n; r++) { const e = ws[X.utils.encode_cell({ r, c })]; if (!e) continue; k[e.v] = (k[e.v] || 0) + 1; const v = f(e.v, k[e.v]); if (v !== e.v) { e.v = v; delete e.w; delete e.r; delete e.h; } } };
let w = X.readFile(SRC);
swap(w.Sheets['Constituent Data'], 'Constituent Type', (v, n) => v === 'Individual' && n % 4 === 0 ? 'Household' : v === 'Corporation' && n % 2 ? 'Business' : v);
swap(w.Sheets['Gift Data'], 'Gift Type', (v, n) => v === 'ACH' && n % 3 === 0 ? 'Pledge Installment' : v);
X.writeFile(w, 'assets/Synthetic Theatre Co - Development Data File.xlsx');
// the same file with the Gift Date heading gone: the first upload, which the tool turns away
const g = w.Sheets['Gift Data'], [c] = col(g, 'Gift Date'); g[X.utils.encode_cell({ r: 0, c })] = { t: 's', v: 'Date' };
require('fs').mkdirSync('assets/first-try', { recursive: true });
X.writeFile(w, 'assets/first-try/Synthetic Theatre Co - Development Data File.xlsx');
for (const f of ['', 'first-try/']) { const b = X.readFile('assets/' + f + 'Synthetic Theatre Co - Development Data File.xlsx'); const u = (s, k) => [...new Set(X.utils.sheet_to_json(b.Sheets[s]).map(r => r[k]))]; console.log(f, u('Constituent Data', 'Constituent Type'), u('Gift Data', 'Gift Type'), X.utils.sheet_to_json(b.Sheets['Gift Data'], { header: 1 })[0]); }
