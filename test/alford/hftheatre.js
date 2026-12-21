/*
 * hftheatre.js - a second Hey Fundraiser! client, run through hfdeck.js.
 *
 *   node test/alford/hftheatre.js                    check the deck built from the fixture
 *   node test/alford/hftheatre.js --write-fixture    write the fixture again from its seed
 *
 * The Synthetic Arts Center that hfdeck.js builds on its own is one client
 * whose figures happen to keep some things from ever happening. Its donor
 * line never runs into a revenue column on slide 10, so the label colouring
 * there was never exercised; it has no city, state or zip; every gift is
 * Cash. This client is shaped differently on all three counts, from a
 * different seed, and it is checked by the same independent derivation
 * hfdeck.js applies to any upload. Its last fiscal year, FY26, is complete:
 * a part-finished year is a separate question for the shared layer.
 *
 * The fixture is test/alford/fixtures/Synthetic Theatre Co - Development
 * Data File.xlsx, filled into HF's own upload template the way a client
 * would send it. Its appeals map as:
 *   Spring Gala Tickets=Spring Gala:Gift      Spring Gala Sponsor=Spring Gala:Sponsorship
 *   Golf Classic Foursome=Golf Classic:Gift   Golf Classic Sponsor=Golf Classic:Sponsorship
 *   Subscription Series=Season Ticket Holders Box Office=Tickets
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const FIXTURE = path.join(__dirname, 'fixtures', 'Synthetic Theatre Co - Development Data File.xlsx');

function writeFixture(out) {
    let seed = 20261221;
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const pick = w => { let r = rnd() * w.reduce((a, x) => a + x[1], 0); for (const [k, p] of w) { if ((r -= p) < 0) return k; } return w[0][0]; };
    const TYPES = [['Individual', 82], ['Family Foundation', 3], ['Foundation', 5], ['Corporation', 5],
                   ['Organization', 3], ['Government', 1], ['Estate', 1]];
    const SCALE = { Individual: 220, 'Family Foundation': 7000, Foundation: 10000, Corporation: 5000,
                    Organization: 2000, Government: 3000, Estate: 30000 };
    const PLACES = [['Denver','CO','80202'],['Denver','CO','80206'],['Denver','CO','80210'],['Denver','CO','80218'],
      ['Aurora','CO','80012'],['Lakewood','CO','80226'],['Boulder','CO','80302'],['Littleton','CO','80120'],
      ['Englewood','CO','80113'],['Golden','CO','80401'],['Arvada','CO','80002'],['Centennial','CO','80112'],
      ['Colorado Springs','CO','80903'],['Fort Collins','CO','80521'],['Santa Fe','NM','87501'],['Cheyenne','WY','82001']];
    const END = Date.UTC(2026, 11, 15);
    const day = (fy, m, d) => { const month = (6 + m) % 12, year = fy - 1 + (6 + m >= 12 ? 1 : 0); return new Date(Date.UTC(year, month, d)); };
    const gift = [], cons = [];
    let boardLeft = 15;
    for (let i = 1; i <= 1400; i++) {
      const id = String(70000 + i);
      const type = pick(TYPES);
      const first = 2018 + Math.floor(rnd() * 10);           // FY18..FY27
      const stay = type === 'Individual' ? 0.4 + rnd() * 0.35 : 0.5 + rnd() * 0.3;
      const scale = SCALE[type] * Math.exp((rnd() - 0.5) * 2.4);
      const board = type === 'Individual' && boardLeft > 0 && rnd() < 0.025 ? (boardLeft--, 'Yes') : 'No';
      let active = true, given = 0, firstDate = null;
      for (let fy = first; fy <= 2027; fy++) {
        if (fy > first) { if (active) active = rnd() < (board === 'Yes' ? 0.93 : stay); else active = rnd() < 0.1; }
        if (!active) continue;
        const monthly = type === 'Individual' && rnd() < 0.05;
        const n = monthly ? 12 : 1 + (rnd() < 0.22 ? 1 : 0);
        for (let g = 0; g < n; g++) {
          const m = monthly ? g : Math.floor(rnd() * 12);
          const dt = day(fy, m, 1 + Math.floor(rnd() * 27));
          if (dt.getTime() > END) continue;
          let amt = Math.max(10, Math.round(scale * (1 + (fy - first) * 0.05) * (monthly ? 0.12 : 1) * (0.6 + rnd() * 0.8)));
          if (board === 'Yes') amt = Math.max(amt, 1500 + Math.round(rnd() * 8000));
          if (rnd() < 0.003) amt = 25000 + Math.round(rnd() * 75000);      // the odd major gift
          let appeal = pick([['General Operating', 55], ['Year-End Appeal', 30], ['Spring Mailing', 15]]);
          if (fy >= 2020 && m === 8 && rnd() < 0.5) appeal = rnd() < 0.7 ? 'Spring Gala Tickets' : 'Spring Gala Sponsor';
          if (fy >= 2023 && m === 2 && rnd() < 0.5) appeal = rnd() < 0.75 ? 'Golf Classic Foursome' : 'Golf Classic Sponsor';
          if (type === 'Individual' && rnd() < 0.06) appeal = rnd() < 0.5 ? 'Subscription Series' : 'Box Office';
          const gt = pick([['Check', 40], ['Credit Card', 45], ['Cash', 5], ['Stock', 3], ['ACH', 7]]);
          gift.push([id, dt, amt, appeal, gt]);
          given += amt; if (!firstDate || dt < firstDate) firstDate = dt;
        }
      }
      const pl = PLACES[Math.floor(rnd() * PLACES.length)];
      const name = type === 'Individual' ? 'Donor ' + i : type + ' ' + i;
      cons.push([id, name, type, firstDate || '', rnd() < 0.75 && given ? Math.round(given * (1 + rnd() * 0.6)) : '',
                 board, '', pl[0], pl[1], pl[2], rnd() < 0.015 ? 'Yes' : '']);
    }
    gift.sort((a, b) => a[1] - b[1]);
    // The client as generated runs to mid-December 2026, as the one first
    // uploaded by hand did. Cut at the close of FY26, after generating, so
    // FY18-FY26 are that same client's: a constituent whose first gift was
    // later keeps no first gift date, as a database would show them.
    const CUT = Date.UTC(2026, 5, 30, 23, 59, 59);
    for (let i = gift.length - 1; i >= 0; i--) if (gift[i][1].getTime() > CUT) gift.splice(i, 1);
    cons.forEach(c => { if (c[3] && c[3].getTime() > CUT) c[3] = ''; });
    const wb = XLSX.readFile(path.join(ROOT, 'templates/HF-Cloud-Data-Upload-Template.xlsx'), { cellStyles: true });
    XLSX.utils.sheet_add_aoa(wb.Sheets['Gift Data'], gift, { origin: 'A2', cellDates: true });
    XLSX.utils.sheet_add_aoa(wb.Sheets['Constituent Data'], cons, { origin: 'A2', cellDates: true });
    XLSX.writeFile(wb, out, { compression: true, cellDates: true });
    console.log('wrote %s: %d gifts, %d constituents', out, gift.length, cons.length);
}

if (process.argv.indexOf('--write-fixture') >= 0) { writeFixture(FIXTURE); process.exit(0); }

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hftheatre-'));
const run = spawnSync(process.execPath, [path.join(__dirname, 'hfdeck.js'), FIXTURE, '--out', out,
    '--board', '15', '--expenses', '300000',
    '--event', 'Spring Gala Tickets=Spring Gala:Gift', '--event', 'Spring Gala Sponsor=Spring Gala:Sponsorship',
    '--event', 'Golf Classic Foursome=Golf Classic:Gift', '--event', 'Golf Classic Sponsor=Golf Classic:Sponsorship',
    '--spotlight', 'Subscription Series=Season Ticket Holders', '--spotlight', 'Box Office=Tickets'],
    { encoding: 'utf8', maxBuffer: 64 << 20 });
const text = (run.stdout || '') + (run.stderr || '');
process.stdout.write(text);

let pass = 0, fail = 0;
function check(what, ok) {
    if (ok) { pass++; console.log('  ok   ' + what); } else { fail++; console.log('  FAIL ' + what); }
}
console.log('\nthis client');
check('hfdeck.js finds nothing wrong with its deck', run.status === 0 && / 0 failing\s*$/.test(text));
// what makes it worth a second client: had this stopped being true, the run
// above would pass without testing the thing it is here for
const white = /labels plainly on a column are white  \[(true,?)+\]/.test(text);
check('the donor line puts at least one label plainly on a column', white);
console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
