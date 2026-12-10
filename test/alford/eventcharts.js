// Slides 18 to 21, the event and donor spotlight charts, against the gift rows
// they are summed from.
//
// This one checks against the source rather than against a delivered deck,
// because on the client it was written for the delivered deck is wrong: the
// macro writes five values into an axis eight years long and drops whatever
// falls off the end. On that client it dropped 2024 and 2025 from every one of
// these charts - the two years an Event Spotlight slide is mostly about.
//
//   node test/alford/eventcharts.js <processed data file.xlsx>
const fs = require('fs');
const XLSX = require('/home/user/mapper-scripts/node_modules/xlsx');
const C = require('/home/user/mapper-scripts/alford_ppt_compute');
const { Deck } = require('/home/user/mapper-scripts/alford_deck');
const { fill } = require('/home/user/mapper-scripts/alford_deck_fill');

const DATA = process.argv[2];
if (!DATA) { console.error('usage: eventcharts.js <processed data file.xlsx>'); process.exit(2); }

const wb = XLSX.readFile(DATA, { cellFormula: false, cellNF: false });
const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
const gd = sheet('Gift Data'), cd = sheet('Constituent Data');
console.log('%d gift rows, %d constituents', gd.length - 1, cd.length - 1);

// The truth: every gift summed by its own event or spotlight and fiscal year.
const h = gd[0];
const iAmt = h.indexOf('Gift Amount'), iEv = h.indexOf('Event'),
      iSp = h.indexOf('Spotlights'), iFy = h.indexOf('Gift FY');
const truth = {};
for (const r of gd.slice(1)) {
  const y = Number(r[iFy]), v = Number(r[iAmt]) || 0;
  for (const tag of [String(r[iEv] || '').trim(), String(r[iSp] || '').trim()]) {
    if (!tag) continue;
    truth[tag] = truth[tag] || {};
    truth[tag][y] = (truth[tag][y] || 0) + v;
  }
}

// The tables come out of the file as they are, not from re-running the
// analytics over them. This file is already computeAnalytics' own output - it
// carries a Gift FY column - and recomputing it here means guessing the fiscal
// year start the real run was given. Guess July against a client on a calendar
// year and every gift lands a year late, which reads as a broken chart rather
// than as a bad assumption in the test.
const values = C.compute(
  { columns: gd[0], rows: gd.slice(1) },
  { columns: cd[0], rows: cd.slice(1) },
  { threshold: 10000, clientName: 'x', returnContact: 'x',
    returnEmail: 'x', boardMemberNumber: 0 });

const deck = new Deck(new Uint8Array(fs.readFileSync(
  '/home/user/mapper-scripts/templates/alford/Alford_Analytics_Deck.pptx')));
fill(deck, values, { XLSX: XLSX, now: new Date(2026, 9, 1), logo: null, maps: false });

function series(shape) {
  const p = deck.slideParts().find(p => deck.shapeNames(p).indexOf(shape) >= 0);
  if (!p) return null;
  const cp = deck.chartPartFor(p, shape);
  if (!cp) return null;
  const xml = deck.xml(cp) || '';
  const cats = ((xml.match(/<c:cat>[\s\S]*?<\/c:cat>/) || [''])[0]
    .match(/<c:v>([^<]*)<\/c:v>/g) || []).map(v => v.slice(5, -6));
  return (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(s => {
    const v = (s.match(/<c:val>[\s\S]*?<\/c:val>/) || [''])[0];
    const out = {};
    (v.match(/<c:pt idx="(\d+)"><c:v>([^<]*)<\/c:v>/g) || []).forEach(x => {
      const m = /idx="(\d+)"><c:v>([^<]*)/.exec(x);
      out[cats[Number(m[1])]] = Number(m[2]);
    });
    return out;
  });
}

const targets = [
  ['S18_Chart', 0, values.Event1Name],
  ['S19_Chart', 0, values.Event2Name],
  ['S20_Chart', 0, values.Event3Name],
  ['S21_Chart', 0, values.Spotlight1Name],
  ['S21_Chart', 1, values.Spotlight2Name]
];

let cells = 0, bad = 0, missed = 0;
for (const [shape, idx, name] of targets) {
  if (!name) { console.log('  --   %s series %d has no name configured', shape, idx); continue; }
  const got = (series(shape) || [])[idx];
  if (!got) { console.log('  FAIL %s series %d absent', shape, idx); bad++; continue; }
  const want = truth[name] || {};
  const years = Object.keys(got).map(Number).sort();
  let wrong = 0;
  for (const y of years) {
    cells++;
    const expect = want[y] || 0;
    if (Math.abs(got[y] - expect) > 0.005) {
      wrong++; bad++;
      console.log('       %s %d: chart %s, gift rows %s', shape, y, got[y], expect.toFixed(2));
    }
  }
  // Anything the gift rows hold that never made it onto the axis at all. This
  // is the failure the macro has and the one worth naming loudly.
  const dropped = Object.keys(want).map(Number)
    .filter(y => want[y] && got[y] === undefined && y >= Math.min.apply(null, years));
  if (dropped.length) {
    missed += dropped.length;
    console.log('       %s drops %s from the axis: %s', shape, name,
      dropped.map(y => y + ' = ' + want[y].toFixed(2)).join(', '));
  }
  if (!wrong && !dropped.length) console.log('  ok   %s %s %d years', shape, String(name).padEnd(24), years.length);
}

console.log('\n%d cells checked, %d wrong, %d years dropped', cells, bad, missed);
process.exit(bad || missed ? 1 : 0);
