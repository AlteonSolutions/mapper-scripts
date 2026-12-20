// Builds the whole deck the way a real run would: values, charts, the client
// logo, the four donor maps and the slide deletions, then writes it out.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const { fill } = require(path.join(ROOT, 'alford_deck_fill'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate Analytics';
const MAPS = 'ref/2026.10.21 14.50/Donor Maps/';
const wb = XLSX.readFile(REF + '.xlsm', { cellFormula: false, cellNF: false });
const sheet = n => {
  const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
  return { columns: a[0], rows: a.slice(1) };
};
const values = compute(sheet('Gift Data'), sheet('Constituent Data'), {
  fyStartMonth: 'July', threshold: 10000,
  eventNames: ['Webinars', 'All Other Events', ''], spotlightNames: ['', ''],
  clientName: 'Pulmonary Fibrosis Foundation - Corporate',
  returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
  boardMemberNumber: 18,
});

// The client logo is lifted out of the delivered deck, since the pilot has no
// copy of the original file.
const delivered = new Deck(new Uint8Array(fs.readFileSync(REF + '.pptx')));
const logoPart = Object.keys(delivered.files).find(p => /^ppt\/media\/.*\.png$/.test(p)
  && delivered.files[p].length > 4000 && delivered.files[p].length < 200000);

const png = f => new Uint8Array(fs.readFileSync(MAPS + f));
const deck = new Deck(new Uint8Array(fs.readFileSync('in/Alford_Template.pptx')));
const log = fill(deck, values, {
  XLSX,
  now: new Date(2026, 9, 1),
  logo: logoPart ? { bytes: delivered.files[logoPart], ext: 'png' } : null,
  maps: {
    all: png('All Donors.png'), major: png('Major Donors.png'),
    regional: png('Regional Donors.png'), local: png('Local Donors.png'),
  },
});
console.log(log);
fs.writeFileSync('built.pptx', Buffer.from(deck.save()));
console.log('wrote built.pptx, %d slides', deck.slideParts().length);
