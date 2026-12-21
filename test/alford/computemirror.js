// mapper.js carries an inline copy of computeAnalytics, because the browser
// cannot require the Node module. Its own comment calls it a port that mirrors
// analytics_compute.js. Nothing checked that.
//
// That gap is not theoretical. The Major Donors rule was corrected in the
// module and not in the copy, and because the browser - production and the
// cloud pilot alike - runs the copy, the fix did nothing at all while appearing
// to work in every Node test. The two read differently for a day and no test
// noticed.
//
// So: run both over the same rows and diff every table, cell by cell.
//
// Give it a client workbook to run over a real shape of data. Given none it
// invents one, so the check runs anywhere - on a fresh clone and on CI, where
// it found this file depending on a client's donor export happening to sit on
// one particular machine.
//
//   node test/alford/computemirror.js [data.xlsx]
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const moduleCompute = require(path.join(ROOT, 'analytics_compute')).computeAnalytics;

const DATA = process.argv[2] || null;

// A donor base with the shapes that have caught drift before: gifts either
// side of every threshold tested, donors who gave in some years and not
// others, blank and missing cells, duplicate constituent IDs, a deceased
// flag, a board member, lifetime giving and a relationship manager. Fixed
// seed, so a failure is the same failure tomorrow.
function invent() {
  let seed = 20261220;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const TYPES = ['Individual', 'Foundation', 'Corporation', 'Organization',
                 'Family Foundation', 'Estate', 'Government'];
  const gift = [], cons = [];
  for (let i = 1; i <= 400; i++) {
    const id = 'C' + i;
    cons.push([id, 'Donor ' + i, pick(TYPES),
      rnd() < 0.8 ? new Date(Date.UTC(2015 + Math.floor(rnd() * 8), 5, 12)) : '',
      i % 97 === 0 ? 'Y' : '',                       // board member
      rnd() < 0.7 ? i + ' Market St' : '', rnd() < 0.7 ? 'Philadelphia' : '',
      rnd() < 0.7 ? 'PA' : '', rnd() < 0.7 ? '19107' : '',
      i % 89 === 0 ? 'Yes' : '',                     // deceased
      rnd() < 0.5 ? Math.round(rnd() * 90000) : '',  // lifetime giving
      rnd() < 0.3 ? pick(['Ada Okonkwo', 'Bo Lindqvist', '']) : '']);
    // Amounts land on and either side of 10,000 / 15,000 / 25,000, which is
    // where the two copies last disagreed.
    for (let g = 0, n = Math.floor(rnd() * 6); g <= n; g++) {
      const edge = pick([9999, 10000, 10001, 14999, 15000, 15001, 24999, 25000, 25001]);
      gift.push([id, new Date(Date.UTC(2019 + Math.floor(rnd() * 8),
                 Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28))),
                 rnd() < 0.25 ? edge : Math.round(rnd() * 30000),
                 rnd() < 0.3 ? pick(['Annual Fund', 'Gala', '']) : '',
                 pick(['Cash', 'Pledge', 'Pledge Payment'])]);
    }
  }
  // The same ID twice, which is what dedupe is for.
  cons.push([ 'C1', 'Donor 1 again', 'Individual', '', '', '', '', '', '', '', '', '' ]);
  return { gift, cons };
}

// Lift the inline copy out of mapper.js and evaluate it on its own. It is
// written as `var computeAnalytics = (function () { ... })();` and depends on
// nothing outside itself, so it runs unchanged.
function inlineCompute() {
  const src = fs.readFileSync(path.join(ROOT, 'mapper.js'), 'utf8');
  const at = src.indexOf('var computeAnalytics = (function()');
  if (at < 0) throw new Error('the inline computeAnalytics is not in mapper.js any more');
  let depth = 0, end = -1;
  const from = src.indexOf('{', at);
  for (let i = from; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) throw new Error('could not find the end of the inline copy');
  const tail = src.slice(end, end + 40);
  const close = end + tail.indexOf(')();') + 4;
  const body = src.slice(at, close);
  return new Function(body + '; return computeAnalytics;')();
}

const inline = inlineCompute();
console.log('loaded the inline copy out of mapper.js');

let gift, cons;
if (DATA) {
  const wb = XLSX.readFile(DATA, { cellFormula: false, cellNF: false });
  const rows = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1);
  gift = rows('Gift Data'); cons = rows('Constituent Data');
  console.log('%s', path.basename(DATA));
} else {
  const made = invent();
  gift = made.gift; cons = made.cons;
  console.log('no workbook given - invented one');
}
console.log('%d gift rows, %d constituents\n', gift.length, cons.length);

let fails = 0;
// Thresholds either side of a round boundary, because that is where the two
// last disagreed.
for (const EXTRAS of [false, true])
for (const threshold of [10000, 15000, 25000]) {
  // Both shapes: the sheet every submission gets, and the two extra columns
  // the deck pilot asks for. Gating one of them in only one of the two copies
  // is exactly the drift this check exists to catch.
  // The pilot pass also stops at the last full fiscal year. The invented
  // gifts run to December 2026, so it has unfinished-year gifts to drop.
  const params = { fyStartMonth: 'July', threshold: threshold, donorJourney: true,
                   includeLifetimeAndManager: EXTRAS, lastFullYearOnly: EXTRAS };
  const label = threshold.toLocaleString() + (EXTRAS ? ' with the pilot columns' : '');
  const a = inline(gift.map(r => r.slice()), cons.map(r => r.slice()), params);
  const b = moduleCompute(gift.map(r => r.slice()), cons.map(r => r.slice()), params);

  const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).sort();
  const bad = [];
  for (const k of keys) {
    if (!a[k] || !b[k]) { bad.push(k + ': present in only one'); continue; }
    if (JSON.stringify(a[k].columns) !== JSON.stringify(b[k].columns)) { bad.push(k + ': columns differ'); continue; }
    if (a[k].rows.length !== b[k].rows.length) {
      bad.push(k + ': ' + a[k].rows.length + ' rows inline vs ' + b[k].rows.length + ' in the module');
      continue;
    }
    for (let i = 0; i < a[k].rows.length; i++) {
      if (JSON.stringify(a[k].rows[i]) !== JSON.stringify(b[k].rows[i])) {
        bad.push(k + ': row ' + i + ' differs\n        inline ' + JSON.stringify(a[k].rows[i]).slice(0, 110)
                 + '\n        module ' + JSON.stringify(b[k].rows[i]).slice(0, 110));
        break;
      }
    }
  }
  if (bad.length) {
    fails += bad.length;
    console.log('FAIL threshold $%s - %d table(s) differ', threshold.toLocaleString(), bad.length);
    bad.slice(0, 5).forEach(x => console.log('      ' + x));
  } else {
    console.log(' ok  threshold $%s - all %d tables identical', label, keys.length);
  }
}

console.log('\n%d difference(s)', fails);
process.exit(fails ? 1 : 0);
