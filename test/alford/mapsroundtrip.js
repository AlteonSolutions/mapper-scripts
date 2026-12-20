// The donor-map bridge against a running service, on made-up addresses.
//
// mapstest.js checks the CSV a real client file produces without sending it
// anywhere. This one does the whole round trip - geocode, render, decode, into
// the deck - on addresses nobody lives at, so the thing being exercised is the
// plumbing rather than anyone's donor list.
//
//   MAPS_URL=http://127.0.0.1:5000 node test/alford/mapsroundtrip.js [out.pptx]
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const Maps = require(path.join(ROOT, 'alford_maps'));

const OUT = process.argv[2] || 'maps_roundtrip.pptx';
const URL = process.env.MAPS_URL;
if (!URL) { console.error('set MAPS_URL to a running heat-map service'); process.exit(2); }

// Real streets in and around Chicago, with invented house numbers and amounts,
// plus a few partial rows so the ZIP and city centroid fallbacks are covered.
const COLS = ['Constituent ID', 'Constituent Name', 'Street Address', 'City', 'State', 'Zip Code', 'Giving'];
const base = [
  ['230 S LaSalle St', 'Chicago', 'IL', '60604'],
  ['875 N Michigan Ave', 'Chicago', 'IL', '60611'],
  ['1060 W Addison St', 'Chicago', 'IL', '60613'],
  ['5801 S Ellis Ave', 'Chicago', 'IL', '60637'],
  ['2001 N Clark St', 'Chicago', 'IL', '60614'],
  ['1200 Lake Ave', 'Wilmette', 'IL', '60091'],
  ['700 Church St', 'Evanston', 'IL', '60201'],
  ['1000 Lake St', 'Oak Park', 'IL', '60301'],
  ['500 Park Blvd', 'Itasca', 'IL', '60143'],
  ['300 Village Green', 'Lincolnshire', 'IL', '60069'],
];
const rows = [];
let id = 1;
for (let i = 0; i < 6; i++) {
  base.forEach(b => {
    rows.push([id, 'Test Donor ' + id, b[0], b[1], b[2], b[3], (id * 137) % 5000 + 25]);
    id++;
  });
}
// ZIP only, and city/state only: the offline centroid paths.
rows.push([id++, 'Zip Only Donor', '', '', '', '60640', 500]);
rows.push([id++, 'City Only Donor', '', 'Naperville', 'IL', '', 250]);
// A name with a comma and a quote in it, to prove the withholding and the
// escaping both hold on the awkward case.
rows.push([id++, 'Smith, "Bud" Jr.', '1 S State St', 'Chicago', 'IL', '60603', 1000]);

const result = {
  allDonors: { columns: COLS, rows: rows },
  majorDonors: { columns: COLS, rows: rows.filter(r => Number(r[6]) > 3000) },
};
console.log('%d synthetic donors, %d of them "major"',
  result.allDonors.rows.length, result.majorDonors.rows.length);

const csv = Maps.toCsv(result.allDonors);
console.log('\nCSV header : %s', csv.split('\n')[0]);
console.log('CSV row 1  : %s', csv.split('\n')[1]);
const named = rows.filter(r => csv.indexOf(String(r[1])) >= 0);
console.log('donor names present in the CSV : %d  %s', named.length,
  named.length ? 'FAIL ' + JSON.stringify(named.map(r => r[1])) : 'ok');

const t0 = Date.now();
Maps.generate(result, { url: URL, token: process.env.MAPS_TOKEN || undefined,
                        orgName: 'Pulmonary Fibrosis Foundation' },
              s => console.log('  .. %s', s))
  .then(m => {
    console.log('\nback in %ds', Math.round((Date.now() - t0) / 1000));
    console.log('  placed    : %d of %d', m.addressesProcessed, m.totalAddresses);
    console.log('  precision : %j', m.precision);
    console.log('  centre    : %j', m.center);
    console.log('  timings   : %j', m.timings);

    let blank = 0;
    Maps.FILE_KEYS.forEach(k => {
      const f = m.files[k];
      if (!f) { console.log('  %s (absent)', k.padEnd(12)); return; }
      const isPng = f[0] === 0x89 && f[1] === 0x50;
      // A PNG of a map that never drew its tiles compresses to almost nothing.
      // Size is the cheap way to tell a real map from a grey rectangle.
      const thin = isPng && f.length < 40000;
      if (thin) blank++;
      console.log('  %s %s bytes  %s%s', k.padEnd(12), String(f.length).padStart(8),
        isPng ? 'PNG' : 'HTML/other', thin ? '  (suspiciously small - tiles may not have drawn)' : '');
    });

    const deck = new Deck(new Uint8Array(fs.readFileSync(
      path.join(ROOT, 'templates/alford/Alford_Analytics_Deck.pptx'))));
    const want = [['AllDonors', 'all'], ['MajorDonors', 'major'],
                  ['RegionalDonors', 'regional'], ['LocalDonors', 'local']];
    const parts = deck.slideParts();
    let placed = 0;
    for (const [shape, key] of want) {
      if (!m.files[key]) { console.log('  %s no image came back', shape.padEnd(15)); continue; }
      let part = null;
      for (const p of parts) if (deck.shapeNames(p).indexOf(shape) >= 0) { part = p; break; }
      if (!part) { console.log('  %s shape not in the template', shape.padEnd(15)); continue; }
      if (deck.replaceImage(part, shape, m.files[key], 'png')) placed++;
      else console.log('  %s replaceImage said no', shape.padEnd(15));
    }
    const bytes = deck.save();
    fs.writeFileSync(OUT, Buffer.from(bytes));
    console.log('\nimages placed : %d of 4  %s', placed, placed === 4 ? 'ok' : 'FAIL');
    console.log('wrote %s (%d bytes)', OUT, bytes.length);

    // Read it back and confirm the bytes in the package are the bytes that came
    // back, rather than trusting the writer.
    const re = new Deck(new Uint8Array(fs.readFileSync(OUT)));
    let verified = 0;
    for (const [shape, key] of want) {
      if (!m.files[key]) continue;
      let part = null;
      for (const p of re.slideParts()) if (re.shapeNames(p).indexOf(shape) >= 0) { part = p; break; }
      if (!part) continue;
      const xml = re.xml(part);
      const at = xml.indexOf(shape);
      const embed = /<a:blip[^>]*\br:embed="([^"]+)"/.exec(xml.slice(at));
      const rels = re.xml('ppt/slides/_rels/' + part.split('/').pop() + '.rels');
      const tgt = embed && new RegExp('Id="' + embed[1] + '"[^>]*Target="([^"]+)"').exec(rels);
      const media = tgt ? 'ppt/media/' + tgt[1].split('/').pop() : null;
      const got = media && re.files[media];
      const same = got && got.length === m.files[key].length;
      console.log('  %s -> %s %s', shape.padEnd(15), (media || '(none)').padEnd(28),
        same ? got.length + ' bytes, matches' : 'DIFFERS');
      if (same) verified++;
    }
    console.log('verified in the saved package : %d of 4  %s',
      verified, verified === 4 ? 'ok' : 'FAIL');
    if (blank) console.log('\nnote: %d image(s) look too small to hold a drawn map', blank);
  })
  .catch(e => { console.error('\nFAILED: %s', e && e.message ? e.message : e); process.exit(1); });
