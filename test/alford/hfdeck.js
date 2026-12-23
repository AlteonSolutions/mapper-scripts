/*
 * hfdeck.js — build the Hey Fundraiser! deck and check what landed where.
 *
 *   node test/alford/hfdeck.js                       a seeded synthetic client
 *   node test/alford/hfdeck.js <upload.xlsx> [opts]  a real upload, as a client sends it
 *
 *   --fy <Month>            fiscal year start month (default July)
 *   --threshold <n>         major gift threshold (default 10000)
 *   --board <n>             board size (default 18; 0 for none given)
 *   --expenses <n>          fundraising expenses (default none for a real file)
 *   --event "<appeal>=<event>:<Gift|Sponsorship>"   map an appeal to an event,
 *                           as the mapper's event step does; repeatable
 *   --spotlight "<appeal>=<name>"                   likewise for spotlights
 *   --out <dir>             where to write the decks (default a temp folder)
 *   --deck <file.pptx>      check this deck instead of building one - the deck
 *                           a pilot run handed over for the same upload, say.
 *                           Give the same --board/--expenses/--event options
 *                           the run had, and --no-logo / --no-maps if it had
 *                           none. The second, sparse build is skipped.
 *   --write-upload <file>   write the synthetic client out as an upload - the
 *                           workbook a client sends - and stop. It can then be
 *                           checked through the file path, or run through the
 *                           mapper by hand. Its appeals map as:
 *                             Gala Tickets=Annual Gala:Gift
 *                             Gala Sponsorship=Annual Gala:Sponsorship
 *                             Golf Registration=Golf Tournament:Gift
 *                             Golf Sponsorship=Golf Tournament:Sponsorship
 *                             Season Tickets=Season Ticket Holders
 *                             Single Tickets=Tickets
 *
 * The HF deck is new, so there is nothing to diff it against - and making a
 * known-good copy by hand would only encode somebody's arithmetic as truth.
 * This checks it the other way, the way SWITCHING_A_BRAND.md's step 1 asks
 * for a new deck: the figures are derived a second time, from the raw rows,
 * by code that shares nothing with alford_ppt_compute, and compared with what
 * is actually in the finished deck - read back out of the slide and chart XML,
 * not out of the values handed to the fill. A figure written to the wrong
 * shape fails here even when the figure itself is right.
 *
 * It builds the same client twice. Once with everything a pilot run can
 * supply, and once without the optional inputs - no logo, no board size, no
 * fundraising expenses - so the arms that take things OFF the deck are
 * checked as well as the ones that fill it.
 *
 * The path is the one a pilot run takes in the browser: the mapper's own row
 * shapes into computeAnalytics, then alford_ppt_compute, then the fill map the
 * pipeline's brand profile names, on the template that profile names.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));
const { computeAnalytics } = require(path.join(ROOT, 'analytics_compute'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));
const PROFILE = pipeline.profileFor('hf');
const Fill = require(path.join(ROOT, PROFILE.fillModule));

// ---- arguments ------------------------------------------------------------
const args = process.argv.slice(2);
const opt = (name, dflt) => {
    const i = args.indexOf('--' + name);
    return i >= 0 ? args[i + 1] : dflt;
};
const many = name => args.reduce((a, x, i) => (x === '--' + name ? a.concat(args[i + 1]) : a), []);
const UPLOAD = args[0] && !args[0].startsWith('--') ? args[0] : null;
const FY_MONTH = opt('fy', 'July');
const THRESHOLD = Number(opt('threshold', 10000));
const BOARD = Number(opt('board', 18));
const EXPENSES = opt('expenses', UPLOAD ? null : '250000');
const DECK = opt('deck', null);
const HAS_LOGO = args.indexOf('--no-logo') < 0, HAS_MAPS = args.indexOf('--no-maps') < 0;
const OUT = opt('out', fs.mkdtempSync(path.join(os.tmpdir(), 'hfdeck-')));
fs.mkdirSync(OUT, { recursive: true });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

// ---- the client -------------------------------------------------------------
// A synthetic organisation shaped like the clients the deck is for: mostly
// individuals with a long tail of institutions, nine fiscal years, donors who
// come, lapse and come back, a gala and a golf day with sponsorship, two
// ticketing spotlights, a board of eighteen. Seeded, so every run is the same
// client and a failure can be reproduced.
function synthetic() {
    let seed = 20261219;
    const rnd = () => {               // mulberry32
        seed |= 0; seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    const pick = w => { let r = rnd() * w.reduce((a, x) => a + x[1], 0); for (const [k, p] of w) { if ((r -= p) < 0) return k; } return w[0][0]; };
    const TYPES = [['Individual', 80], ['Family Foundation', 4], ['Foundation', 5], ['Corporation', 5],
                   ['Organization', 3], ['Government', 1], ['Estate', 2]];
    const SCALE = { 'Individual': 180, 'Family Foundation': 6000, 'Foundation': 9000, 'Corporation': 4000,
                    'Organization': 2500, 'Government': 1500, 'Estate': 25000 };
    const gift = [['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type']];
    const cons = [['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
                   'Lifetime Giving', 'Relationship Manager', 'Board Member?',
                   'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']];
    const day = (fy, m, d) => {          // fiscal year fy starting in July
        const month = (6 + m) % 12, year = fy - 1 + (6 + m >= 12 ? 1 : 0);
        return new Date(Date.UTC(year, month, d));
    };
    let boardLeft = 18;
    for (let i = 1; i <= 1700; i++) {
        const id = 'H' + String(i).padStart(5, '0');
        const type = pick(TYPES);
        const first = 2017 + Math.floor(rnd() * 9);           // FY17..FY25
        const stay = type === 'Individual' ? 0.42 + rnd() * 0.35 : 0.55 + rnd() * 0.3;
        const scale = SCALE[type] * Math.exp((rnd() - 0.5) * 2.2);
        const board = type === 'Individual' && boardLeft > 0 && rnd() < 0.02 ? (boardLeft--, 'Yes') : '';
        let active = true, given = 0;
        for (let fy = first; fy <= 2025; fy++) {
            if (fy > first) {
                if (active) active = rnd() < (board ? 0.92 : stay);
                else active = rnd() < 0.12;                    // lapsed donors come back
            }
            if (!active) continue;
            const monthly = type === 'Individual' && rnd() < 0.06;
            const gifts = monthly ? 12 : 1 + (rnd() < 0.25 ? 1 : 0);
            for (let g = 0; g < gifts; g++) {
                const m = monthly ? g : Math.floor(rnd() * 12);
                const growth = 1 + (fy - first) * 0.04;
                let amt = Math.max(5, Math.round(scale * growth * (monthly ? 0.15 : 1) * (0.6 + rnd() * 0.8)));
                if (board) amt = Math.max(amt, 1000 + Math.round(rnd() * 6000));
                let appeal = pick([['Annual Fund', 60], ['Year End', 25], ['Spring Appeal', 15]]);
                if (fy >= 2021 && m === 10 && rnd() < 0.5) appeal = rnd() < 0.7 ? 'Gala Tickets' : 'Gala Sponsorship';
                if (fy >= 2022 && m === 3 && rnd() < 0.5) appeal = rnd() < 0.75 ? 'Golf Registration' : 'Golf Sponsorship';
                if (type === 'Individual' && rnd() < 0.05) appeal = rnd() < 0.5 ? 'Season Tickets' : 'Single Tickets';
                gift.push([id, day(fy, m, 1 + Math.floor(rnd() * 27)), amt, appeal, 'Cash']);
                given += amt;
            }
        }
        cons.push([id, 'Donor ' + i, type, '', rnd() < 0.7 ? Math.round(given * (1 + rnd())) : '',
                   rnd() < 0.08 ? 'Manager ' + (1 + Math.floor(rnd() * 3)) : '', board,
                   '', '', '', '', '']);
    }
    return {
        gift: gift.slice(1), cons: cons.slice(1), name: 'Synthetic Arts Center',
        events: { 'Gala Tickets': 'Annual Gala:Gift', 'Gala Sponsorship': 'Annual Gala:Sponsorship',
                  'Golf Registration': 'Golf Tournament:Gift', 'Golf Sponsorship': 'Golf Tournament:Sponsorship' },
        spotlights: { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' }
    };
}

function fromFile(file) {
    const wb = XLSX.readFile(file, { cellDates: true });
    const rows = n => {
        const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
        const h = a[0].map(x => String(x).trim());
        return { h, rows: a.slice(1).filter(r => r.some(c => c !== '')) };
    };
    const g = rows('Gift Data'), c = rows('Constituent Data');
    const col = (t, name) => t.h.indexOf(name);
    const G = ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Appeal', 'Gift Type'].map(n => col(g, n));
    const Cn = ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Lifetime Giving',
                'Relationship Manager', 'Board Member?', 'Street Address', 'City', 'State', 'Zip Code',
                'Deceased?'].map(n => col(c, n));
    const parse = list => Object.fromEntries(list.map(s => s.split('=')).map(([k, v]) => [k.trim(), v.trim()]));
    return {
        gift: g.rows.map(r => G.map(i => (i < 0 ? '' : r[i]))),
        cons: c.rows.map(r => Cn.map(i => (i < 0 ? '' : r[i]))),
        // "<Client> - Development Data File.xlsx" is how uploads are named
        name: path.basename(file).replace(/\.[^.]+$/, '').replace(/\s+-\s+.*Data File$/i, ''),
        events: parse(many('event')), spotlights: parse(many('spotlight'))
    };
}

if (opt('write-upload')) {
    const c = synthetic(), file = opt('write-upload');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Constituent ID', 'Gift Date', 'Gift Amount',
        'Gift Appeal', 'Gift Type']].concat(c.gift)), 'Gift Data');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Constituent ID', 'Constituent Name',
        'Constituent Type', 'First Gift Date', 'Lifetime Giving', 'Relationship Manager', 'Board Member?',
        'Street Address', 'City', 'State', 'Zip Code', 'Deceased?']].concat(c.cons)), 'Constituent Data');
    XLSX.writeFile(wb, file, { compression: true });
    console.log('wrote %s: %d gifts, %d constituents', file, c.gift.length, c.cons.length);
    process.exit(0);
}

const client = UPLOAD ? fromFile(UPLOAD) : synthetic();
console.log('%s: %d gifts, %d constituents', client.name, client.gift.length, client.cons.length);

// ---- the mapper's rows, and the run ---------------------------------------
// The shapes mapper.js hands computeAnalytics: seven gift columns with the
// appeal already turned into an event and a kind, twelve constituent ones.
const eventOrder = [], spotOrder = [];
const giftRows = client.gift.map(r => {
    const ev = (client.events[String(r[3]).trim()] || '').split(':');
    const sp = client.spotlights[String(r[3]).trim()] || '';
    if (ev[0] && eventOrder.indexOf(ev[0]) < 0) eventOrder.push(ev[0]);
    if (sp && spotOrder.indexOf(sp) < 0) spotOrder.push(sp);
    return [r[0], r[1], r[2], r[4], ev[0] || '', sp, ev[0] ? (ev[1] || 'Gift') : ''];
});
const ids = new Set(giftRows.map(r => String(r[0]).trim()));
const consRows = client.cons.filter(r => ids.has(String(r[0]).trim()))
    .map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);

const result = computeAnalytics(giftRows, consRows, {
    fyStartMonth: FY_MONTH, threshold: THRESHOLD, today: new Date(Date.UTC(2026, 11, 19)),
    // as mapper.js asks for on a pilot run; without it Lifetime Giving and
    // Relationship Manager never reach the deck's compute
    includeLifetimeAndManager: true,
    // and, as on a pilot run, nothing after the last full fiscal year
    lastFullYearOnly: true
});

function build(full) {
    const values = compute(result.gift, result.constituent, {
        fyStartMonth: FY_MONTH, threshold: THRESHOLD, clientName: client.name,
        returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
        boardMemberNumber: full ? BOARD : 0,
        fundraisingExpenses: full ? EXPENSES : null,
        eventNames: eventOrder.slice(0, 3), spotlightNames: spotOrder.slice(0, 2)
    });
    const template = path.join(ROOT, PROFILE.deck);
    const deck = new Deck(new Uint8Array(fs.readFileSync(template)));
    // The template's own pictures stand in for a logo and four maps: what is
    // being tested is that each is swapped, not what the picture shows.
    const tpl = new Deck(new Uint8Array(fs.readFileSync(template)));
    const media = Object.keys(tpl.files).filter(p => /^ppt\/media\/.*\.png$/.test(p))
        .sort((a, b) => tpl.files[b].length - tpl.files[a].length);
    const png = media.length ? tpl.files[media[0]] : null;
    const log = Fill.fill(deck, values, {
        XLSX, now: new Date(2026, 11, 19),
        logo: full && png ? { bytes: png, ext: 'png' } : null,
        maps: full && png ? { all: png, major: png, regional: png, local: png } : false
    });
    const file = path.join(OUT, 'HF ' + (full ? 'full' : 'sparse') + '.pptx');
    fs.writeFileSync(file, Buffer.from(deck.save()));
    if (full && opt('dump-values', null)) fs.writeFileSync(opt('dump-values'), JSON.stringify(values, null, 1));
    return { values, log, file, deck: new Deck(new Uint8Array(fs.readFileSync(file))) };
}

// ---- reading the finished deck back ----------------------------------------
// Slides are found by a name only they carry, because deletions shift every
// number after them.
function partWith(d, name) {
    return d.slideParts().find(p => d.findShapes(p, name).length) || null;
}
function text(d, name, within) {
    const p = within ? partWith(d, within) : partWith(d, name);
    return p ? d.shapeText(p, name) : null;
}
function paragraphs(d, name) {
    const p = partWith(d, name);
    if (!p) return null;
    const sh = d.findShapes(p, name)[0];
    return (sh.xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || []).map(para =>
        (para.match(/<a:t>[^<]*<\/a:t>/g) || []).map(t => t.slice(5, -6)).join(''))
        .map(s => s.replace(/&amp;/g, '&'))
        // a blank last line the designer left in the box is theirs, not ours
        .filter((s, i, a) => s !== '' || a.slice(i).some(x => x !== ''));
}
function chartSeries(d, name, within) {
    const p = partWith(d, within || name);
    const cp = p && d.chartPartFor(p, name);
    if (!cp) return null;
    const out = {};
    (d.xml(cp).match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).forEach((s, i) => {
        const nm = (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1] || String(i);
        const val = (/<c:val>[\s\S]*?<\/c:val>/.exec(s) || [''])[0];
        const pts = {};
        (val.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || []).forEach(pt => {
            const m = /idx="(\d+)">\s*<c:v>([^<]*)</.exec(pt);
            pts[m[1]] = Number(m[2]);
        });
        const cat = (/<c:cat>[\s\S]*?<\/c:cat>/.exec(s) || [''])[0];
        const cats = {};
        (cat.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || []).forEach(pt => {
            const m = /idx="(\d+)">\s*<c:v>([^<]*)</.exec(pt);
            cats[m[1]] = m[2];
        });
        out[nm] = { pts, cats };
    });
    return out;
}
function chartCategories(xml) {
    const cat = (/<c:cat>[\s\S]*?<\/c:cat>/.exec(xml) || [''])[0];
    return (cat.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || [])
        .map(pt => /<c:v>([^<]*)</.exec(pt)[1]);
}
function tableCells(d, name) {
    const p = partWith(d, name);
    if (!p) return null;
    const sh = d.findShapes(p, name)[0];
    return (sh.xml.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || []).map(tr =>
        (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || []).map(tc =>
            (tc.match(/<a:t>[^<]*<\/a:t>/g) || []).map(t => t.slice(5, -6)).join('').trim()));
}

// ---- the second derivation, from the raw rows -------------------------------
// Nothing here calls alford_ppt_compute or analytics_compute. Fiscal years,
// sums and counts are worked out again from the gift rows the client sent.
const fyStart = MONTHS.indexOf(FY_MONTH);
const asDate = v => (v instanceof Date ? v : typeof v === 'number'
    ? new Date(Math.round((v - 25569) * 86400000)) : new Date(v));
const fyOf = d => d.getUTCFullYear() + (fyStart > 0 && d.getUTCMonth() >= fyStart ? 1 : 0);
const typeOf = new Map(client.cons.map(r => [String(r[0]).trim(), String(r[2]).trim()]));
const boardOf = new Map(client.cons.map(r => [String(r[0]).trim(), /^y/i.test(String(r[6]))]));
const byDonorYear = new Map();          // fy -> Map(id -> total)
const gifts = [];
client.gift.forEach(r => {
    const d = asDate(r[1]), amt = Number(r[2]) || 0, id = String(r[0]).trim();
    if (!d || isNaN(d)) return;
    const fy = fyOf(d);
    gifts.push({ id, fy, month: d.getUTCMonth(), amt, appeal: String(r[3]).trim() });
    if (!byDonorYear.has(fy)) byDonorYear.set(fy, new Map());
    const m = byDonorYear.get(fy);
    m.set(id, (m.get(id) || 0) + amt);
});
const round2 = x => Math.round(x * 100) / 100;
const donorsIn = fy => [...(byDonorYear.get(fy) || new Map())].filter(([, v]) => round2(v) > 0);
const END = Math.max(...gifts.map(g => g.fy).filter(y => y <= 2025 + 1)); // the run's last full year
const LY = Math.min(END, (new Date(Date.UTC(2026, 11, 19)).getUTCMonth() >= fyStart && fyStart > 0 ? 2027 : 2026) - 1);
const money = x => '$' + Math.round(x).toLocaleString('en-US');
const pct0 = x => Math.round(x * 100) + '%';
const pct1 = x => { const s = (Math.round(x * 1000) / 10).toFixed(1); return (x >= 0 ? '+' : '') + s + '%'; };
// a calendar-year client (fiscal year from January) reads 2025, any other FY25
const fy2 = y => fyStart === 0 ? String(y) : 'FY' + String(y).slice(-2);
const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what + '  ' + g); }
    else { fail++; console.log('  FAIL ' + what + '\n         deck    ' + g + '\n         derived ' + w); }
}

// ---- full build ----------------------------------------------------------
let D;
if (DECK) {
    console.log('\nchecking %s', DECK);
    D = new Deck(new Uint8Array(fs.readFileSync(DECK)));
} else {
    console.log('\nbuilding with every pilot input');
    const F = build(true);
    D = F.deck;
    check('nothing the fill wrote went nowhere', F.log.missing, []);
    console.log('  (written to %s)', F.file);
}

console.log('\nslide 4 - takeaways, %s', fy2(LY));
const ly = donorsIn(LY), prev = donorsIn(LY - 1);
const lyTotal = ly.reduce((a, [, v]) => a + v, 0);
const lySet = new Set(ly.map(([id]) => id));
check('Unique Donors', text(D, 'Unique Donors'), ly.length.toLocaleString('en-US'));
check('Total Raised', text(D, 'Total Raised'), money(lyTotal));
check('Retention Rate', text(D, 'Retention Rate', 'Takeaways Title'),
    pct0(prev.filter(([id]) => lySet.has(id)).length / prev.length));
(function () {
    // The donors of the analysis - a gift in the window, which ends at the
    // last full fiscal year - each at the client's own lifetime figure where
    // they gave one, else every gift of theirs up to the end of that year,
    // however far back. Gifts in the unfinished year count toward nothing
    // (Duke, December 2026). The median of everyone's above zero.
    const first = Math.max(Math.min(...gifts.map(g => g.fy)), LY - 9);
    const inWindow = new Set(gifts.filter(g => g.fy >= first && g.fy <= LY).map(g => g.id));
    const inFile = {};
    gifts.forEach(g => { if (g.fy <= LY) inFile[g.id] = (inFile[g.id] || 0) + g.amt; });
    const v = client.cons.filter(r => inWindow.has(String(r[0]).trim())).map(r => {
        const own = r[4] === '' || r[4] === null || r[4] === undefined ? null : Number(r[4]);
        return own === null || isNaN(own) ? inFile[String(r[0]).trim()] : own;
    }).filter(x => x > 0);
    check('Median Donor Lifetime Value', text(D, 'BTT_MedianLifetimeValue'), money(median(v)));
})();
(function () {
    // Five years running takes five years of data: a client with fewer has
    // the row taken off, and one with the years and no such donors reads 0.
    const five5 = [0, 1, 2, 3, 4].map(k => new Set(donorsIn(LY - k).map(([id]) => id)));
    const every = [...five5[0]].filter(id => five5.every(s => s.has(id))).length;
    const has = LY - Math.min(...byDonorYear.keys()) >= 4;
    const p = partWith(D, 'Takeaways Title');
    check('donors of 5+ consecutive years', D.shapeText(p, '5 Year Donors'),
        has ? every.toLocaleString('en-US') + ' Donors' : null);
    check('the row\'s label goes with it', /5\+ consecutive yrs/.test(D.xml(p)), has);
})();
check('Gave $249 or less', text(D, 'Small Gift Percentage'),
    pct0(ly.filter(([, v]) => v < 250).length / ly.length));
if (EXPENSES) {
    check('Cost to raise a dollar', text(D, 'BTT_CostToRaiseDollar'),
        '$' + (Number(EXPENSES) / lyTotal).toFixed(2));
}
check('headings move with the year', [text(D, 'Takeaways Title'), text(D, 'Retained Donors Title')],
    ['Takeaways from ' + fy2(LY), 'Comparison of Retained Donors ' + fy2(LY - 1) + ' to ' + fy2(LY)]);

console.log('\nslide 3 - about');
const years = [...byDonorYear.keys()].filter(y => y <= LY).sort();
const firstYear = Math.max(years[0], LY - 9);
check('years analysed', text(D, 'Fiscal Years Title'), (LY - firstYear + 1) + ' Years');

// A client with less than five years starts at its own first year: no blank
// years at the front of a chart or the table (Mary, December 2026).
// So do the charts that set the last three years side by side: a year before
// the client's first is not drawn, and not named in the legend either.
const three = [LY - 2, LY - 1, LY].filter(y => y >= years[0]);
const five = [0, 1, 2, 3, 4].map(i => LY - 4 + i).filter(y => y >= years[0]);
console.log('\nslides 7-9 - revenue by constituency, %s-%s', fy2(five[0]), fy2(LY));
const ORDER = Fill.constituencyOrder;
const rev = (types, fy) => gifts.filter(g => g.fy === fy && types.indexOf(typeOf.get(g.id)) >= 0)
    .reduce((a, g) => a + g.amt, 0);
const table = tableCells(D, 'ConstituencyTable');
check('table header', table[0].slice(1), five.map(fy2));
ORDER.forEach((t, i) => {
    check('table row ' + table[i + 1][0], table[i + 1].slice(1),
        five.map(y => { const v = rev([t], y); return v ? money(v) : ''; }));
});
check('table totals', table[ORDER.length + 1].slice(1), five.map(y => money(rev(ORDER, y))));
check('the table lists HF\'s order', table.slice(1, 1 + ORDER.length).map(r => r[0]), ORDER);
[['individuals & family foundations', ORDER.slice(0, 3), 'TPRYear1Total'],
 ['institutions', ORDER.slice(3), null]].forEach(([label, types], k) => {
    const p = D.slideParts().filter(sp => D.findShapes(sp, 'RevenuebyConstituency').length)[k];
    const totals = five.map(y => rev(types, y));
    // one box per year charted; a box with no year is taken off (null)
    check(label + ': totals over the bars', [1, 2, 3, 4, 5].map(i => D.shapeText(p, 'TPRYear' + i + 'Total')),
        [0, 1, 2, 3, 4].map(i => i < totals.length ? money(totals[i]) : null));
    check(label + ': changes', [2, 3, 4, 5].map(i => D.shapeText(p, 'TPRYear' + i + 'Change')),
        [1, 2, 3, 4].map(i => i >= totals.length ? null
            : totals[i - 1] ? pct1((totals[i] - totals[i - 1]) / totals[i - 1]) : ''));
    const cats = chartCategories(D.xml(D.chartPartFor(p, 'RevenuebyConstituency')));
    check(label + ': the chart starts at the client\'s first year', cats, five.map(fy2));
    // each box sits under its bar (the designed boxes are up to 0.05" off
    // even): the plot's five slots in the
    // template, spread over the years charted
    const mids = [1, 2, 3, 4, 5].map(i => D.shapeBox(p, 'TPRYear' + i + 'Total')).filter(Boolean)
        .map(b => b.x + b.cx / 2);
    const gaps = mids.slice(1).map((m, i) => m - mids[i]);
    check(label + ': boxes evenly spaced', gaps.every(g => Math.abs(g - gaps[0]) < 50000 && g > 0), true);
    const cp = D.chartPartFor(p, 'RevenuebyConstituency');
    const names = (D.xml(cp).match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [])
        .map(s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1]);
    check(label + ': the stack holds exactly its types',
        names.slice().sort(), types.filter(t => five.some(y => rev([t], y))).sort());
});

console.log('\nthe colour tabs - each fold darker than its tab');
(function () {
    // A tab folds over its card's edge; the fold is drawn behind it, in the
    // same group, as a trapezoid or two small triangles. Duke's rule (21 Dec):
    // the fold is a darker shade of its tab, never the same colour or lighter.
    const theme = {};
    (D.xml('ppt/theme/theme1.xml') || '').replace(/<a:(accent\d)><a:srgbClr val="([0-9A-F]{6})"/g, (m, k, v) => { theme[k] = v; return m; });
    const hex = sp => {
        const f = /<p:spPr>[\s\S]*?<a:solidFill><a:(srgbClr|schemeClr) val="(\w+)"\/>/.exec(sp);
        return f ? (f[1] === 'srgbClr' ? f[2] : theme[f[2]]) : null;
    };
    const light = h => { const v = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); return (Math.max(...v) + Math.min(...v)) / 510; };
    const bad = [];
    let tabs = 0;
    D.slideParts().forEach((p, n) => {
        // innermost groups: a group's own shapes, without any group nested in it
        const xml = D.xml(p);
        const groups = xml.match(/<p:grpSp>(?:(?!<p:grpSp>)[\s\S])*?<\/p:grpSp>/g) || [];
        groups.forEach(g => {
            const sps = g.match(/<p:sp>[\s\S]*?<\/p:sp>/g) || [];
            const tab = sps.filter(sp => /prst="round2SameRect"/.test(sp));
            const folds = sps.filter(sp => /prst="(trapezoid|rtTriangle)"/.test(sp));
            if (tab.length !== 1 || !folds.length) return;
            tabs++;
            const t = hex(tab[0]);
            folds.forEach(f => {
                const c = hex(f);
                if (!t || !c || !(light(c) < light(t))) bad.push('slide ' + (n + 1) + ': ' + c + ' on ' + t);
            });
        });
    });
    check('tabs with a fold', tabs >= 13, true);
    check('every fold darker than its tab', bad, []);
})();

console.log('\nslide 10 - revenue and donors by fiscal year');
(function () {
    const p = partWith(D, 'TotalRevenueandDonorChart');
    const cp = p && D.chartPartFor(p, 'TotalRevenueandDonorChart');
    if (!cp) return check('the revenue and donor chart is there', false, true);
    const xml = D.xml(cp);
    const sers = (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []);
    const vals = s => {
        const v = (/<c:val>[\s\S]*?<\/c:val>/.exec(s) || [''])[0], out = [];
        (v.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || []).forEach(pt => {
            const m = /idx="(\d+)">\s*<c:v>([^<]*)</.exec(pt); out[Number(m[1])] = Number(m[2]);
        });
        return out;
    };
    const [rest, large, donors] = sers.map(vals);
    const span = donors.map((_, i) => LY - donors.length + 1 + i);
    check('years, oldest to last full', chartCategories(xml), span.map(fy2));
    check('columns: each year\'s revenue, outliers included', span.map((_, i) => round2((rest[i] || 0) + (large[i] || 0))),
        span.map(y => round2(donorsIn(y).reduce((a, [, v]) => a + v, 0))));
    check('line: each year\'s donors', donors, span.map(y => donorsIn(y).length));

    // Where the donor line runs into a column, its label must be readable
    // there. Judged with margins of its own rather than the fill's figures: a
    // point whose label is plainly inside the navy column needs a white
    // label, and a point above its column keeps the design's dark grey. The
    // band in between - a label near the column's top - is not judged here.
    const maxOf = axId => {
        const ax = (xml.match(/<c:valAx>[\s\S]*?<\/c:valAx>/g) || []).find(a => a.indexOf('<c:axId val="' + axId + '"/>') >= 0);
        const m = ax && /<c:max val="([^"]+)"\/>/.exec(ax);
        return m ? Number(m[1]) : null;
    };
    const ids = block => ((/<c:(barChart|lineChart)>[\s\S]*?<\/c:\1>/.exec(block) || [''])[0].match(/<c:axId val="(\d+)"\/>/g) || [])
        .map(a => /\d+/.exec(a)[0]);
    const colMax = maxOf(ids((/<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml) || [''])[0])[1]);
    const lineMax = maxOf(ids((/<c:lineChart>[\s\S]*?<\/c:lineChart>/.exec(xml) || [''])[0])[1]);
    const totals = span.map((_, i) => (rest[i] || 0) + (large[i] || 0));
    check('both axes fixed, and above the data', [colMax >= Math.max(...totals), lineMax >= Math.max(...donors)], [true, true]);
    const h = Number((/<c:plotArea><c:layout>[\s\S]*?<c:h val="([^"]+)"/.exec(xml) || [])[1]);
    const plotH = D.shapeBox(p, 'TotalRevenueandDonorChart').cy / 12700 * h;
    const lineSer = sers[2];
    const own = {};
    (lineSer.match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g) || []).forEach(l => {
        own[Number(/<c:idx val="(\d+)"/.exec(l)[1])] = {
            white: /<a:srgbClr val="FFFFFF"\/>/.test(l), pos: (/<c:dLblPos val="(\w+)"/.exec(l) || [])[1] };
    });
    const inside = [], clear = [];
    donors.forEach((v, i) => {
        const y = v / lineMax * plotH, top = totals[i] / colMax * plotH;
        if (y + 22 < top) inside.push(i);            // a 9pt label and its gap, and room to spare
        else if (y > top + 2) clear.push(i);
    });
    check('labels plainly on a column are white', inside.map(i => !!(own[i] && own[i].white)), inside.map(() => true));
    check('labels above their column keep the design\'s colour and place', clear.map(i => own[i] || null), clear.map(() => null));
})();

console.log('\nslide 11 - transactions per month');
const tx = chartSeries(D, 'TransactionsPerMonth');
check('the years charted', Object.keys(tx), three.map(fy2));
three.forEach(y => {
    const s = tx[fy2(y)];
    const want = [];
    for (let m = 0; m < 12; m++) {
        const cal = (fyStart + m) % 12;
        want.push(gifts.filter(g => g.fy === y && g.month === cal).length);
    }
    check(fy2(y) + ' by month from the fiscal year start', s ? Object.values(s.pts) : null, want);
});

console.log('\nslides 12-14 - gift level legends');
D.slideParts().filter(p => D.findShapes(p, 'Distribution by Gift Level').length).forEach((p, i) => {
    check('legend ' + (i + 1), [3, 2, 1].map(k => D.shapeText(p, 'Year' + k)),
        [LY, LY - 1, LY - 2].map(y => three.includes(y) ? fy2(y) : null));
    // A swatch per year, evenly spaced from the top. In the chart each year is
    // a pair of series, and what is left keeps its own colour: swatch and
    // bars are read separately and have to agree.
    const legend = D.findShapes(p, 'Legend')[0].xml;
    check('legend ' + (i + 1) + ': a swatch for each year', (legend.match(/<p:sp>/g) || []).length, 2 * three.length);
    // Every bar has its label: each year's bars sit on rows that its label
    // series has a label field for. The design wires the fields to fixed rows.
    const sers = D.xml(D.chartPartFor(p, 'Distribution by Gift Level')).match(/<c:ser>[\s\S]*?<\/c:ser>/g);
    const unlabelled = [];
    for (let k = 0; k + 1 < sers.length; k += 2) {
        const val = (/<c:val>[\s\S]*?<\/c:val>/.exec(sers[k]) || [''])[0];
        const bars = (val.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || [])
            .map(pt => /idx="(\d+)">\s*<c:v>([^<]*)</.exec(pt)).filter(m => Number(m[2]) > 0).map(m => m[1]);
        const fields = (sers[k + 1].match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g) || [])
            .filter(l => /CELLRANGE/.test(l)).map(l => /<c:idx val="(\d+)"/.exec(l)[1]);
        bars.filter(r => fields.indexOf(r) < 0).forEach(r => unlabelled.push(k / 2 + ':' + r));
    }
    check('legend ' + (i + 1) + ': every bar carries its label', unlabelled, []);
    const nameOf = s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1];
    check('legend ' + (i + 1) + ': the chart holds those years', sers.map(nameOf),
        [].concat(...three.map(y => [String(y), y + ' Label'])));
    const fill = x => {                      // a theme colour read as the colour it stands for
        const c = (/<a:solidFill><a:\w+ val="(\w+)"/.exec(x) || [])[1];
        const t = new RegExp('<a:' + c + '><a:srgbClr val="([0-9A-F]{6})"').exec(D.xml('ppt/theme/theme1.xml') || '');
        return t ? t[1] : c;
    };
    check('legend ' + (i + 1) + ': each swatch in its bars\' colour',
        (legend.match(/<p:grpSp>(?:(?!<p:grpSp>)[\s\S])*?<\/p:grpSp>/g) || []).reverse().map(g => fill((/<p:spPr>[\s\S]*?<\/p:spPr>/.exec(g) || [''])[0])),
        sers.filter((_, k) => k % 2 === 0).map(s => fill((/<c:spPr>[\s\S]*?<\/c:spPr>/.exec(s) || [''])[0])));
});

// the journey runs over up to six years, fewer for a client with less
const JOURNEY_BASE = LY - Math.min(LY - years[0], 5);
console.log('\nslide 15 - the journey\'s base year, %s', fy2(JOURNEY_BASE));
const base = donorsIn(JOURNEY_BASE);
check('cohort', text(D, '!!BigNum', '!!StatVal1'), base.length.toLocaleString('en-US'));
check('cohort giving', text(D, '!!StatVal1'), money(base.reduce((a, [, v]) => a + v, 0)));
check('median gift', text(D, '!!StatVal2'), money(median(base.map(([, v]) => v))));
check('the years ahead, in words', (/Over the next [^,]*,/.exec(text(D, '!!Commentary', '!!StatVal1')) || [])[0],
    'Over the next ' + { 1: 'year', 2: 'two years', 3: 'three years', 4: 'four years', 5: 'five years' }[LY - JOURNEY_BASE] + ',');

console.log('\nslide 21 - change in retention by type');
[['Individual', 'Individuals'], ['Family Foundation', 'FamilyFoundation'], ['Foundation', 'Foundations'],
 ['Corporation', 'Corporations'], ['Organization', 'Organizations']].forEach(([type, name]) => {
    const rate = y => {
        const was = donorsIn(y - 1).filter(([id]) => typeOf.get(id) === type), now = new Set(donorsIn(y).map(([id]) => id));
        return was.length ? was.filter(([id]) => now.has(id)).length / was.length : null;
    };
    const a = rate(LY - 1), b = rate(LY);
    if (b === null) return;                     // no dial for a type with nobody to retain
    const s = a === null ? null : Math.round((b - a) * 100);
    // blank where there was no rate the year before, never a sign on its own
    check(type, text(D, name + 'Change'), s === null ? '' : (s < 0 ? '' : '+') + s + '%');
});

console.log('\nslide 22 - retention by gift level, newest year first');
// a rate needs the year before too, so the client's first year has none
const rated = [LY, LY - 1, LY - 2].filter(y => y > years[0]);
const rbl = chartSeries(D, 'RetentionByAmount');
// read in document order: an object's keys put "2023"-style names in
// numeric order whatever order the chart holds them in
check('series order', (D.xml(D.chartPartFor(partWith(D, 'RetentionByAmount'), 'RetentionByAmount'))
    .match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1]),
    rated.map(fy2));
(function () {
    const band = (v, lo, hi) => v >= lo && (hi === null || v <= hi);
    const B = [[500, 999.99], [1000, 4999.99], [5000, 9999.99], [10000, 24999.99], [25000, 99999.99], [100000, null]];
    rated.forEach(y => {
        const p = new Map(donorsIn(y - 1)), c = new Map(donorsIn(y));
        const want = B.map(([lo, hi]) => {
            const inBand = [...p].filter(([, v]) => band(v, lo, hi));
            if (!inBand.length) return null;
            const kept = inBand.filter(([id]) => c.has(id) && band(c.get(id), lo, hi)).length;
            return kept ? Math.round(kept / inBand.length * 10000) / 10000 : null;
        });
        const got = B.map((_, i) => {
            const v = rbl[fy2(y)].pts[i];
            return v === undefined ? null : Math.round(v * 10000) / 10000;
        });
        check(fy2(y) + ' kept their band', got, want);
    });
})();

console.log('\nslide 23 - new, retained and recovered');
(function () {
    const p = partWith(D, 'AnalysisofDonors');
    const got = Object.fromEntries((D.xml(D.chartPartFor(p, 'AnalysisofDonors')).match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(s => {
        const val = (/<c:val>[\s\S]*?<\/c:val>/.exec(s) || [''])[0];
        const last = (val.match(/<c:v>[^<]*<\/c:v>/g) || []).map(t => Number(t.slice(5, -6))).pop();
        return [(/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1], last];
    }));
    const now = ly.map(([id]) => id), was = new Set(prev.map(([id]) => id));
    const before = new Set();
    for (let y = firstYear; y < LY - 1; y++) donorsIn(y).forEach(([id]) => before.add(id));
    const want = {
        New: now.filter(id => !was.has(id) && !before.has(id)).length,
        Retained: now.filter(id => was.has(id)).length,
        Recovered: now.filter(id => !was.has(id) && before.has(id)).length,
        'Total Donors': now.length };
    // give, lapse, come back: three years at the least
    if (years[0] > LY - 2) delete want.Recovered;
    check(fy2(LY) + ' by kind', got, want);
    // The panel beside it: what a donor in each group gave that year, per donor
    // and not per gift, from the same groups counted out of the raw rows above.
    const gave = new Map(ly);
    const avg = ids => ids.length ? money(ids.reduce((a, id) => a + gave.get(id), 0) / ids.length) : '\u2013';
    const groups = {
        New: now.filter(id => !was.has(id) && !before.has(id)),
        Retained: now.filter(id => was.has(id)),
        Recovered: now.filter(id => !was.has(id) && before.has(id)) };
    const kinds = Object.keys(groups);
    check('average gift panel heading', text(D, 'SWS13_AverageGiftsHeader'), fy2(LY) + ' Average Gift');
    check('average gift per donor, a dash for nobody',
        Object.fromEntries(kinds.map(k => [k, text(D, 'SWS13_' + k + 'DonorsAverageGift')])),
        Object.fromEntries(kinds.map(k => [k, avg(groups[k])])));
    if (years[0] > LY - 2) check('nobody recovered yet at two years', groups.Recovered.length, 0);
    const T = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, PROFILE.deck))));
    check('the chart keeps its template width', D.shapeBox(p, 'AnalysisofDonors').cx,
        T.shapeBox(partWith(T, 'AnalysisofDonors'), 'AnalysisofDonors').cx);
    // Recovered is a year away or more, in the footnote as in the figures.
    const x = D.xml(p);
    check('the footnote says what Recovered means',
        [/2\+ years/.test(x), x.includes('Recovered donors lapsed for a year or more and came back to give.')], [false, true]);
})();

console.log('\nslide 24 - board giving');
(function () {
    const lyBoard = ly.filter(([id]) => boardOf.get(id));
    const total = lyBoard.reduce((a, [, v]) => a + v, 0);
    check('fiscal year', text(D, 'BoardFY'), fy2(LY));
    check('findings', paragraphs(D, 'BoardFindings'), [
        (Math.round(total / lyTotal * 1000) / 10).toFixed(1) + '% of Total Giving',
        pct0(Math.min(lyBoard.length, BOARD) / BOARD) + ' Board Participation',
        money(total) + ' Total Board Giving',
        money(median(lyBoard.map(([, v]) => v))) + ' Median Board Gift']);
    const ch = chartSeries(D, 'chtBoardTotal');
    const s = ch && Object.values(ch)[0];
    check('up to three years of board giving', s ? Object.values(s.pts) : null,
        three.map(y => round2(donorsIn(y).filter(([id]) => boardOf.get(id))
            .reduce((a, [, v]) => a + v, 0))));
    check('the years under them', s ? Object.values(s.cats) : null, three.map(fy2));
})();

console.log('\nslides 25-27 - event spotlights');
const evNames = eventOrder.slice(0, 3);
evNames.forEach((name, i) => {
    const P = 'S' + (18 + i) + '_';
    check(P + 'EventName', text(D, P + 'EventName'), 'Event Spotlight | ' + name);
    const ch = chartSeries(D, P + 'Chart');
    const kindOf = a => (client.events[a] || '').split(':');
    ['Gift', 'Sponsorship'].forEach(kind => {
        const label = kind === 'Gift' ? 'Gift Revenue' : 'Sponsorships';
        const want = five.map(y => round2(gifts.filter(g => g.fy === y && kindOf(g.appeal)[0] === name
            && (kindOf(g.appeal)[1] || 'Gift') === kind).reduce((a, g) => a + g.amt, 0)));
        const got = ch && ch[label] ? five.map((_, k) => {
            const v = ch[label].pts[k];
            return v === undefined ? 0 : round2(v);
        }) : null;
        check(name + ' ' + label.toLowerCase() + ' by year', got, want);
    });
    const ep = partWith(D, P + 'Chart');
    check(name + ': years from the client\'s first', ep ? chartCategories(D.xml(D.chartPartFor(ep, P + 'Chart'))) : null,
        five.map(fy2));
});
check('an event slide for each event and no more',
    D.slideParts().filter(p => /S\d\d_EventName/.test(D.shapeNames(p).join('|'))).length, evNames.length);

console.log('\nyear labels, %s', fyStart === 0 ? 'calendar years' : 'fiscal years');
(function () {
    const parts = Object.keys(D.files).filter(p => /^ppt\/(slides\/slide|charts\/chart)\d+\.xml$/.test(p));
    const found = [];
    parts.forEach(p => {
        const x = D.xml(p) || '';
        const texts = (x.match(/<(a:t|c:v)>[^<]*<\/\1>/g) || []).map(t => t.replace(/<[^>]+>/g, ''));
        texts.forEach(t => {
            if (fyStart === 0 ? /\bFY ?\d{2}\b/.test(t) : false) found.push(p.split('/').pop() + ': ' + t);
        });
    });
    if (fyStart === 0) check('no FY label anywhere in the deck', found.slice(0, 8), []);
    // the spotlight chart's years read like every other chart's
    const sp = chartSeries(D, 'S21_Chart');
    const cats = sp ? Object.values(Object.values(sp)[0].cats) : null;
    if (sp) check('spotlight years labelled like the rest', cats && cats.every(c => (fyStart === 0 ? /^\d{4}$/ : /^FY\d{2}$/).test(c)), true);
})();

console.log('\npictures');
check(HAS_LOGO ? 'the logo is swapped in, label kept' : 'no logo, and no label over a blank',
    [!!partWith(D, 'ClientLogo'), !!partWith(D, 'ClientLogoLabel')], [HAS_LOGO, HAS_LOGO]);
check(HAS_MAPS ? 'all four map slides kept' : 'no maps: the four map slides come out',
    ['AllDonors', 'MajorDonors', 'RegionalDonors', 'LocalDonors'].map(n => !!partWith(D, n)),
    [HAS_MAPS, HAS_MAPS, HAS_MAPS, HAS_MAPS]);

if (DECK) {
    console.log('\n%d checked, %d failing', pass + fail, fail);
    process.exit(fail ? 1 : 0);
}

// ---- sparse build --------------------------------------------------------
console.log('\nbuilding without the optional inputs - no logo, no board size, no expenses, no maps');
const Sp = build(false);
const E = Sp.deck;
check('nothing the fill wrote went nowhere', Sp.log.missing, []);
check('no cost to raise a dollar, and its group and glyph are gone', [!!partWith(E, 'BTT_CostToRaiseDollar'),
    !!partWith(E, 'BTT_CostToRaiseDollar_Metric'), !!partWith(E, 'BTT_CostToRaiseDollar_Icon')], [false, false, false]);
check('median lifetime value still shown', !!partWith(E, 'BTT_MedianLifetimeValue'), true);
(function () {
    // Where cost to raise a dollar sits, and where median lifetime value and
    // its glyph sit, as the template draws them. Median lifetime value steps
    // up into that slot whenever cost to raise a dollar is off. Read from the
    // template rather than the full deck, because the full deck of a real
    // upload given no --expenses has no cost-to-raise group to measure.
    const T = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, PROFILE.deck))));
    const tp = partWith(T, 'BTT_CostToRaiseDollar_Metric');
    // One place higher again for a client without five years, whose row of
    // five-year donors has gone from above it.
    const above = partWith(D, 'Takeaways Title');
    const slot = D.shapeText(above, '5 Year Donors') !== null
        ? T.shapeBox(tp, 'BTT_CostToRaiseDollar_Metric').y : T.shapeBox(tp, 'Google Shape;174;p4').y;
    const glyphOffset = T.shapeBox(tp, 'BTT_MedianLifetimeValue_Icon').y - T.shapeBox(tp, 'BTT_MedianLifetimeValue_Metric').y;
    function stepsUp(d, which) {
        const p = partWith(d, 'BTT_MedianLifetimeValue_Metric');
        check(which + ': steps up into the slot cost to raise a dollar left',
            p && d.shapeBox(p, 'BTT_MedianLifetimeValue_Metric').y, slot);
        check(which + ': its glyph comes with it',
            p && d.shapeBox(p, 'BTT_MedianLifetimeValue_Icon').y, slot + glyphOffset);
    }
    stepsUp(E, 'sparse');
    const full = partWith(D, 'BTT_CostToRaiseDollar_Metric');
    if (full) {
        // The full build had expenses: cost to raise a dollar holds the slot,
        // and the sparse deck must match the full deck as well as the template.
        check('full: cost to raise a dollar holds its slot', D.shapeBox(full, 'BTT_CostToRaiseDollar_Metric').y, slot);
        const sparse = partWith(E, 'BTT_MedianLifetimeValue_Metric');
        check('and steps up to where the full deck has cost to raise a dollar',
            E.shapeBox(sparse, 'BTT_MedianLifetimeValue_Metric').y, D.shapeBox(full, 'BTT_CostToRaiseDollar_Metric').y);
        check('its glyph comes with it', E.shapeBox(sparse, 'BTT_MedianLifetimeValue_Icon').y,
            D.shapeBox(full, 'BTT_MedianLifetimeValue_Icon').y
            - D.shapeBox(full, 'BTT_MedianLifetimeValue_Metric').y + D.shapeBox(full, 'BTT_CostToRaiseDollar_Metric').y);
    } else {
        // A real upload given no --expenses: the full deck has no cost to raise
        // a dollar either, so it too must have stepped up - checked against the
        // template, as the sparse deck is.
        console.log('  (the full build had no fundraising expenses, so there is no cost-to-raise group to compare' +
                    ' against; both decks are checked against the template\'s slot instead)');
        stepsUp(D, 'full, no expenses');
    }
})();
check('no logo, and no "Confidentially Provided For:" over a blank',
    [!!partWith(E, 'ClientLogo'), !!partWith(E, 'ClientLogoLabel')], [false, false]);
check('no board size: participation comes off, the rest stays',
    (paragraphs(E, 'BoardFindings') || []).map(s => s.replace(/^[\d.$,%]+ /, '')),
    ['of Total Giving', 'Total Board Giving', 'Median Board Gift']);
check('no maps: the four map slides come out', ['AllDonors', 'MajorDonors', 'RegionalDonors', 'LocalDonors']
    .map(n => !!partWith(E, n)), [false, false, false, false]);
check('slides', [D.slideParts().length, E.slideParts().length],
    [D.slideParts().length, D.slideParts().length - 4]);

console.log('\ndecks in %s', OUT);
console.log('%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
