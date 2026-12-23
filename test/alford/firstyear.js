/*
 * firstyear.js — every cloud deck starts at the client's first year.
 *
 *   node test/alford/firstyear.js
 *
 * The rule (Duke, December 2026, for every brand on cloud runs now and
 * later; HF already followed it at Mary's request): a client with less
 * history than a chart's window gets fewer bars or columns, never blank
 * years in front with a "$0" under them. A year inside the client's history
 * that happens to be empty - an event that did not run - is kept.
 *
 * For every brand with a deck profile in alford_pipeline.js, this builds a
 * deck for each of its short clients - data starting in FY22 for every brand,
 * and in FY24, two years of history, for a brand whose deck is clean there
 * (all of them, once Alford's is: see OPEN_ITEMS.md) - and scans every
 * chart's categories and series names, and every table's header row, for a
 * year before the first. It knows nothing about any brand's slides, so it holds a
 * brand whose deck nobody has written a check for yet.
 *
 * A brand with a profile and no build below fails here: the next brand
 * moved to cloud runs adds a short-history build before it ships, the way
 * deckchecks.js and chartworkbook.js want its decks too.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

const FIXTURE = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'firstyear-'));

// The synthetic upload cut to `first` onwards (fiscal years start in July), for
// a builder that takes an upload rather than cutting the client itself.
function shortUpload(first) {
    const wb = XLSX.readFile(FIXTURE, { cellDates: true });
    const gifts = XLSX.utils.sheet_to_json(wb.Sheets['Gift Data'], { header: 1, defval: '' });
    const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);
    const kept = [gifts[0]].concat(gifts.slice(1).filter(r => r[1] instanceof Date && fyOf(r[1]) >= first));
    wb.Sheets['Gift Data'] = XLSX.utils.aoa_to_sheet(kept);
    const dir = path.join(OUT, 'FY' + first);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'Synthetic Arts Center - Development Data File.xlsx');
    XLSX.writeFile(wb, file);
    return file;
}

// How each brand builds a deck for a client starting in a given year, and the
// first years it is built at.
const FIRSTS = { alford: [2022, 2024], hf: [2022, 2024] };
const BUILDS = {
    // alfordfill.js cuts the client itself, to these first years
    alford: (dir, first) => ({ args: [path.join(__dirname, 'alfordfill.js'), '--out', dir],
                               deck: { 2022: 'Alford four years.pptx', 2024: 'Alford two years.pptx' }[first] }),
    hf: (dir, first) => ({
        // No --expenses, as a real HF upload is run by hand: hfdeck.js then
        // builds its full deck without expenses too. It used to crash there
        // with no summary, comparing against a cost-to-raise group the full
        // deck did not have; this run, and "the deck builds" below, keep that
        // path in CI.
        args: [path.join(__dirname, 'hfdeck.js'), shortUpload(first), '--out', dir,
               '--event', 'Gala Tickets=Annual Gala:Gift', '--event', 'Gala Sponsorship=Annual Gala:Sponsorship',
               '--event', 'Golf Registration=Golf Tournament:Gift', '--event', 'Golf Sponsorship=Golf Tournament:Sponsorship',
               '--spotlight', 'Season Tickets=Season Ticket Holders', '--spotlight', 'Single Tickets=Tickets'],
        deck: 'HF full.pptx'
    }),
};

let pass = 0, fail = 0;
function check(what, ok, detail) {
    if (ok) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + (detail ? '\n' + detail.replace(/^/gm, '         ') : '')); }
}

// "FY21", "2021" or "FY2021" -> 2021; anything else is not a year label.
function yearOf(s) {
    s = String(s).trim();
    let m = /^FY(\d\d)$/.exec(s);
    if (m) return 2000 + Number(m[1]);
    m = /^(?:FY)?(20\d\d)$/.exec(s);
    return m ? Number(m[1]) : null;
}
const unXml = v => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Every year label in a deck before `first`, as "slide n: where: labels".
function earlyYears(deck, first) {
    const found = [];
    deck.slideParts().forEach((sp, i) => {
        const rels = deck.xml('ppt/slides/_rels/' + sp.split('/').pop() + '.rels') || '';
        for (const m of rels.matchAll(/Target="\.\.\/charts\/([^"]+\.xml)"/g)) {
            const x = deck.xml('ppt/charts/' + m[1]);
            const labels = new Set();
            for (const ser of x.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []) {
                const cat = /<c:cat>[\s\S]*?<\/c:cat>/.exec(ser);
                if (cat) for (const v of cat[0].matchAll(/<c:v>([^<]*)<\/c:v>/g)) labels.add(unXml(v[1]));
                const tx = /<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(ser);
                if (tx) labels.add(unXml(tx[1]));
            }
            const early = [...labels].filter(l => { const y = yearOf(l); return y !== null && y < first; });
            if (early.length) found.push(`slide ${i + 1}: chart ${m[1]}: ${early.join(', ')}`);
        }
        for (const tbl of deck.xml(sp).match(/<a:tbl>[\s\S]*?<\/a:tbl>/g) || []) {
            const head = (/<a:tr\b[\s\S]*?<\/a:tr>/.exec(tbl) || [''])[0];
            const cells = (head.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || [])
                .map(tc => (tc.match(/<a:t>[^<]*<\/a:t>/g) || []).map(t => unXml(t.slice(5, -6))).join('').trim());
            const early = cells.filter(c => { const y = yearOf(c); return y !== null && y < first; });
            if (early.length) found.push(`slide ${i + 1}: table header: ${early.join(', ')}`);
        }
    });
    return found;
}

for (const brand of pipeline.brands) {
    const label = pipeline.profileFor(brand).label;
    console.log('\n' + label);
    if (!BUILDS[brand]) {
        check(label + ' has a short-history build here', false,
            'add one to BUILDS in test/alford/firstyear.js: a deck for a client whose data starts in FY22');
        continue;
    }
    // Cloud runs take a client with two full fiscal years (CLOUD_MIN_FULL_FY
    // in mapper.js), so every brand is built at two as well as at four. A
    // brand that only has the four-year build fails here, not on a client.
    if ((FIRSTS[brand] || []).indexOf(2024) < 0)
        check(label + ' is built at two years too', false,
            'add 2024 to its FIRSTS in test/alford/firstyear.js: a client from FY24, the fewest years a cloud run takes');
    for (const first of FIRSTS[brand] || [2022]) shortHistory(brand, first);
}

function shortHistory(brand, first) {
    const short = 'FY' + String(first).slice(-2);
    console.log('  from ' + short);
    const dir = path.join(OUT, brand + first);
    fs.mkdirSync(dir);
    const b = BUILDS[brand](dir, first);
    const r = spawnSync('node', b.args, { encoding: 'utf8' });
    check('the deck builds', r.status === 0, (r.stdout + r.stderr).split('\n').slice(-15).join('\n'));
    const file = path.join(dir, b.deck);
    if (!fs.existsSync(file)) { check(b.deck + ' was written', false, fs.readdirSync(dir).join(', ')); return; }
    const deck = new Deck(new Uint8Array(fs.readFileSync(file)));
    // The scan has to have something to see: a short client still has
    // multi-year charts, and they must name the first year itself.
    let sawFirst = false;
    deck.slideParts().forEach(sp => {
        const rels = deck.xml('ppt/slides/_rels/' + sp.split('/').pop() + '.rels') || '';
        for (const m of rels.matchAll(/Target="\.\.\/charts\/([^"]+\.xml)"/g)) {
            for (const v of deck.xml('ppt/charts/' + m[1]).matchAll(/<c:v>([^<]*)<\/c:v>/g)) if (yearOf(v[1]) === first) sawFirst = true;
        }
    });
    check('its charts show ' + short, sawFirst);
    const early = earlyYears(deck, first);
    check('no chart or table shows a year before ' + short, !early.length, early.join('\n'));
}

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
