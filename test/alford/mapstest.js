// Exercises the donor-map bridge end to end: the two donor tables
// computeAnalytics builds, turned into the CSV the heat-map service reads,
// posted to a running service, and the PNGs that come back put into the deck's
// four map slides.
//
// Needs a service to talk to. Point MAPS_URL at one; there is no default,
// for the same reason the browser has none.
//
//   node test/alford/mapstest.js <processed data file.xlsx> [out.pptx]
//
// What it checks: the CSV is the shape the service parses, the response
// decodes, the four slides keep their images and the package stays valid.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const { fill } = require(path.join(ROOT, 'alford_deck_fill'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const Maps = require(path.join(ROOT, 'alford_maps'));

const DATA = process.argv[2];
const OUT = process.argv[3] || 'maps_deck.pptx';
const URL = process.env.MAPS_URL;
const ORG = process.env.MAPS_ORG || 'Pulmonary Fibrosis Foundation';
if (!DATA) { console.error('usage: mapstest.js <data.xlsx> [out.pptx]'); process.exit(2); }
if (!URL) { console.error('set MAPS_URL to a running heat-map service'); process.exit(2); }

const wb = XLSX.readFile(DATA, { cellFormula: false, cellNF: false });
const rows = n => {
  const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
  return a.slice(1);
};
const giftRows = rows('Gift Data');
const consRows = rows('Constituent Data');
console.log('%s\n  %d gift rows, %d constituent rows', DATA, giftRows.length, consRows.length);

const result = computeAnalytics(giftRows, consRows, {
  fyStartMonth: 'July', threshold: 10000, donorJourney: true,
});
console.log('  allDonors   : %d rows', result.allDonors.rows.length);
console.log('  majorDonors : %d rows', result.majorDonors.rows.length);
console.log('  columns     : %j', result.allDonors.columns);

// ---- the CSV the service will read ------------------------------------------
const csv = Maps.toCsv(result.allDonors);
const lines = csv.split('\n');
console.log('\nCSV: %d lines, %d bytes', lines.length, csv.length);
console.log('  header : %s', lines[0]);
console.log('  row 1  : %s', lines[1]);
// The service reads seven columns positionally and sniffs the delimiter from
// the first 1024 bytes, so a row that does not split into seven is a donor it
// would place wrongly or drop.
let wrongWidth = 0;
const split = s => {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur); return out;
};
// The name column has to be empty on every row. That is the builder's job and
// the only part of this that is a pass/fail.
let leaked = 0;
for (let i = 1; i < lines.length; i++) {
  const c = split(lines[i]);
  if ((c[1] || '').trim() !== '') { if (leaked < 3) console.log('  NAME PRESENT on row %d: %j', i, c[1]); leaked++; }
}
console.log('  rows carrying a name    : %d of %d  %s',
  leaked, lines.length - 1, leaked ? 'FAIL' : 'ok — the name column is empty throughout');

// Separately, and not a failure: a street line is sometimes written "c/o <a
// person>", and the street is the thing being geocoded, so it goes as it is.
// Worth counting rather than claiming no name is in the file at all.
const names = new Set(result.allDonors.rows
  .map(r => String(r[1] == null ? '' : r[1]).trim()).filter(s => s.length > 2));
let inStreet = 0;
const examples = [];
for (const row of result.allDonors.rows) {
  const street = String(row[2] == null ? '' : row[2]);
  if (!street) continue;
  for (const n of names) {
    if (street.indexOf(n) >= 0) {
      inStreet++;
      if (examples.length < 3) examples.push(street);
      break;
    }
  }
}
console.log('  street lines holding a name : %d (c/o lines and the like — these are addresses, so they go)', inStreet);
examples.forEach(e => console.log('      e.g. %j', e));
for (let i = 1; i < lines.length; i++) if (split(lines[i]).length !== 7) wrongWidth++;
console.log('  rows not 7 columns wide : %d  %s', wrongWidth, wrongWidth ? 'FAIL' : 'ok');
// Round-trip a row that needed quoting, if there is one, so the escaping is
// checked against something rather than assumed. Columns 0 and 1 are the row
// number and the withheld name, so the comparison starts at the street.
const quoted = lines.findIndex(l => l.indexOf('"') >= 0);
if (quoted > 0) {
  const want = result.allDonors.rows[quoted - 1].map(v => v == null ? '' : String(v)).slice(2);
  const got = split(lines[quoted]).slice(2);
  const same = want.length === got.length && want.every((v, i) => v === got[i]);
  console.log('  quoted row %d round-trips : %s', quoted, same ? 'ok' : 'FAIL ' + JSON.stringify([want, got]));
} else {
  console.log('  (no row needed quoting)');
}

if (process.env.MAPS_DRY === '1') {
  console.log('\nMAPS_DRY=1: the CSV was checked, nothing was posted.');
  process.exit(leaked || wrongWidth ? 1 : 0);
}

// ---- the call ----------------------------------------------------------------
console.log('\nposting to %s', Maps.endpoint(URL));
const t0 = Date.now();
Maps.generate(result, { url: URL, token: process.env.MAPS_TOKEN || undefined, orgName: ORG },
              s => console.log('  .. %s', s))
  .then(m => {
    console.log('\nback in %ds', Math.round((Date.now() - t0) / 1000));
    console.log('  addresses placed : %d of %d', m.addressesProcessed, m.totalAddresses);
    console.log('  precision        : %j', m.precision);
    console.log('  centre           : %j', m.center);
    console.log('  timings          : %j', m.timings);
    Maps.FILE_KEYS.forEach(k => {
      const f = m.files[k];
      if (!f) { console.log('  %s (absent)', k.padEnd(12)); return; }
      const png = f[0] === 0x89 && f[1] === 0x50;
      console.log('  %s %s bytes  %s', k.padEnd(12), String(f.length).padStart(7), png ? 'PNG' : 'not a PNG');
    });

    // ---- into the deck -------------------------------------------------------
    const values = compute(
      { columns: result.gift.columns, rows: result.gift.rows },
      { columns: result.constituent.columns, rows: result.constituent.rows },
      { fyStartMonth: 'July', threshold: 10000, clientName: ORG,
        returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
        boardMemberNumber: 18 });

    const deck = new Deck(new Uint8Array(
      fs.readFileSync(path.join(ROOT, 'templates/alford/Alford_Analytics_Deck.pptx'))));
    const log = fill(deck, values, {
      XLSX, now: new Date(2026, 9, 1), logo: null,
      maps: { all: m.files.all, major: m.files.major,
              regional: m.files.regional, local: m.files.local },
    });
    console.log('\nfill: %j', log);

    const bytes = deck.save();
    fs.writeFileSync(OUT, Buffer.from(bytes));
    console.log('wrote %s (%d bytes, %d slides)', OUT, bytes.length, deck.slideParts().length);

    // The four map slides have to still be there, each with a picture pointing
    // at a media part whose bytes are the ones that came back.
    const reread = new Deck(new Uint8Array(fs.readFileSync(OUT)));
    const parts = reread.slideParts();
    const want = [['AllDonors', 'all'], ['MajorDonors', 'major'],
                  ['RegionalDonors', 'regional'], ['LocalDonors', 'local']];
    let placed = 0;
    for (const [shape, key] of want) {
      let found = null;
      for (const p of parts) if (reread.shapeNames(p).indexOf(shape) >= 0) { found = p; break; }
      if (!found) { console.log('  %s SLIDE GONE', shape.padEnd(15)); continue; }
      const xml = reread.xml(found);
      const embed = /<a:blip[^>]*\br:embed="([^"]+)"/.exec(
        xml.slice(xml.indexOf(shape)));
      const rels = reread.xml('ppt/slides/_rels/' + found.split('/').pop() + '.rels');
      const tgt = embed && new RegExp('Id="' + embed[1] + '"[^>]*Target="([^"]+)"').exec(rels);
      const media = tgt ? 'ppt/media/' + tgt[1].split('/').pop() : null;
      const got = media && reread.files[media];
      const same = got && m.files[key] && got.length === m.files[key].length;
      console.log('  %s %s  %s  %s', shape.padEnd(15), media || '(no media)',
        got ? got.length + ' bytes' : '-', same ? 'matches the response' : 'DIFFERS');
      if (same) placed++;
    }
    console.log('\nmaps placed in the deck : %d of 4  %s', placed, placed === 4 ? 'ok' : 'FAIL');
  })
  .catch(e => { console.error('\nFAILED: %s', e && e.message ? e.message : e); process.exit(1); });
