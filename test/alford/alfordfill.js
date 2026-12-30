/*
 * alfordfill.js — Alford's deck built from the synthetic client, read back.
 *
 *   node test/alford/alfordfill.js [--out <dir>]
 *
 * Needs no client files: it runs the synthetic upload in fixtures/ through
 * the same compute and fill a pilot run uses, on Alford's own template, and
 * reads the finished slides. Four times - the full nine years; cut to the
 * last four, a client whose first constituency year raised nothing; to the
 * last two, the least a retention rate needs; and
 * ending in FY24, so the template's own FY23-FY25 legends cannot pass for
 * written ones. Checks what was found wrong in Alford's fill while porting it to
 * Hey Fundraiser! (20 Dec 2026):
 *
 *   - every gift-level slide's legend names its three years as fiscal years
 *     ("FY23"), not "2023" on the first and the template's fixed FY23-FY25
 *     on the other two
 *   - a constituency change box with no year before it to compare against
 *     is blank, not the template's sample figure
 *   - a client with less than five years starts the constituency charts,
 *     the boxes under them and the table at its own first year (Duke,
 *     December 2026), with each box under its bar; firstyear.js scans every
 *     chart and table of every brand for the same rule
 *   - every series on a constituency chart formats its labels as whole
 *     dollars; Estate's came out as bare numbers ("409664") until the
 *     template's format was corrected
 *
 * and three HF found in its own deck that Alford's had too (23 Dec 2026):
 *
 *   - the average gift panel (slide 26, or 25 with no comparison) carries the client's own figures, per
 *     donor (Duke, 23 Dec 2026) - its "$500 / $250 / $88" were the
 *     designer's samples - with a dash for a group nobody is in
 *   - on the revenue chart, a donor label that falls on a dark teal column
 *     is white and wholly on it
 *   - every colour tab's fold is darker than its tab (Duke, 21 Dec 2026)
 *   - the ATTENTION pills on the findings slide can be read, and the
 *     takeaway numbers cannot break over two lines
 *
 * and HF's short-history fixes (23 Dec 2026): no '5 Year Donors' row under
 * five years; no year before the client's first on Transactions per Month,
 * the gift-level charts and legends, or Retention by Gift Level (which drops
 * the first year too, a rate needing the year before); no Recovered line at
 * two years; no bare "+" on a retention tab; never "the next 1 years"; and
 * the journey's years spread along the whole timeline.
 *
 * The journey's "the most of any year" tie is a sentence, checked in
 * journey.js. The decks are left in --out (a temp folder by default) for
 * rendering.
 */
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
const PROFILE = pipeline.profileFor('alford');
const Fill = require(path.join(ROOT, PROFILE.fillModule));

const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? args[oi + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'alfordfill-'));
fs.mkdirSync(OUT, { recursive: true });
const UPLOAD = path.join(__dirname, 'fixtures', 'Synthetic Arts Center - Development Data File.xlsx');

let pass = 0, fail = 0;
function check(name, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + name); }
    else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

// ---- the upload, as the mapper hands it to computeAnalytics -----------------
const wb = XLSX.readFile(UPLOAD, { cellDates: true });
const sheet = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }).slice(1)
    .filter(r => r.some(c => c !== ''));
const gifts = sheet('Gift Data'), cons = sheet('Constituent Data');
const EVENTS = { 'Gala Tickets': ['Annual Gala', 'Gift'], 'Gala Sponsorship': ['Annual Gala', 'Sponsorship'],
                 'Golf Registration': ['Golf Tournament', 'Gift'], 'Golf Sponsorship': ['Golf Tournament', 'Sponsorship'] };
const SPOTS = { 'Season Tickets': 'Season Ticket Holders', 'Single Tickets': 'Tickets' };
// Fiscal years start in July, so a gift dated July 2021 or later is FY22 on.
const fyOf = d => d.getUTCFullYear() + (d.getUTCMonth() >= 6 ? 1 : 0);

function build(label, fromFY, toFY) {
    const g = gifts.filter(r => fyOf(r[1]) >= fromFY && fyOf(r[1]) <= (toFY || 9999));
    const giftRows = g.map(r => {
        const ev = EVENTS[String(r[3]).trim()] || ['', ''];
        return [r[0], r[1], r[2], r[4], ev[0], SPOTS[String(r[3]).trim()] || '', ev[0] ? ev[1] : ''];
    });
    const ids = new Set(giftRows.map(r => String(r[0]).trim()));
    const consRows = cons.filter(r => ids.has(String(r[0]).trim()))
        .map(r => [r[0], r[1], r[2], r[3], r[6], r[7], r[8], r[9], r[10], r[11], r[4], r[5]]);
    const result = computeAnalytics(giftRows, consRows, {
        fyStartMonth: 'July', threshold: 10000, today: new Date(Date.UTC(2026, 11, 19)),
        includeLifetimeAndManager: true, lastFullYearOnly: true
    });
    const values = compute(result.gift, result.constituent, {
        fyStartMonth: 'July', threshold: 10000, clientName: 'Synthetic Arts Center',
        returnContact: 'Test Contact', returnEmail: 'test@example.invalid',
        boardMemberNumber: 18, eventNames: ['Annual Gala', 'Golf Tournament'],
        spotlightNames: ['Season Ticket Holders', 'Tickets']
    });
    const deck = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, PROFILE.deck))));
    const log = Fill.fill(deck, values, { XLSX, now: new Date(2026, 11, 19), maps: false });
    const file = path.join(OUT, 'Alford ' + label + '.pptx');
    fs.writeFileSync(file, Buffer.from(deck.save()));
    return { values, log, file, deck: new Deck(new Uint8Array(fs.readFileSync(file))) };
}

// Slides are found by a shape only they carry; deletions shift the numbers.
const partsWith = (d, name) => d.slideParts().filter(p => d.findShapes(p, name).length);
const T = (d, p, name) => d.shapeText(p, name);

function checkDeck(label, b) {
    const d = b.deck, v = b.values;
    console.log('\n' + label + ' (' + v.StartYear + '-' + v.EndYear + ')');
    check('nothing in the fill map went missing', b.log.missing, []);

    // Legends: three gift-level slides, each "FY" + the last three years.
    // A year before the client's first has its row taken off the legend and
    // its bars out of the chart.
    const first = Number(v.StartYear), fyl = y => 'FY' + String(y).slice(-2);
    const lyears = [1, 2, 3].map(k => Number(v['DistributionByLevelYear' + k]));
    const want = lyears.map(y => y < first ? null : fyl(y));
    const gl = partsWith(d, 'Distribution by Gift Level');
    check('three gift-level slides', gl.length, 3);
    // series names, in chart order, of the chart named on a slide
    const serNames = (p, shape) => ((d.xml(d.chartPartFor(p, shape)) || '').match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [])
        .map(s => (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1]);
    gl.forEach((p, i) => {
        check('gift-level slide ' + (i + 1) + ' legend', [1, 2, 3].map(k => T(d, p, 'Year' + k)), want);
        check('gift-level slide ' + (i + 1) + ': a bar and a label series for each year shown',
            serNames(p, 'Distribution by Gift Level'),
            [].concat(...lyears.filter(y => y >= first).map(y => [String(y), y + ' Label'])));
    });

    // Change boxes: each is the change against the year before, or blank.
    const rows = (v.charts && v.charts.slide6 && v.charts.slide6.rows) || [];
    const order = Fill.constituencyOrder;
    const total = (types, k) => rows.filter(r => types.indexOf(r.type) >= 0)
        .reduce((a, r) => a + (Number(r.values[k]) || 0), 0);
    const expect = (types, k) => {
        const prior = total(types, k - 1);
        if (!prior) return '';
        const s = Fill._format.pct((total(types, k) - prior) / prior, 1);
        return s.charAt(0) === '-' ? s : '+' + s;
    };
    const S = Fill.slides;
    const deleted = Fill.slidesToDelete(v, {});
    // Years before the client's first are not drawn.
    const lead = Math.max(0, Math.min(4, Number(v.StartYear) - (Number(v.EndYear) - 4)));
    const years = v.charts.slide6.categories.slice(lead);
    const cur = Fill._format.cur;
    [[S.constituency, order, 'all'], [S.constituencyIndFF, order.slice(0, 3), 'individuals & FF'],
     [S.constituencyInst, order.slice(3), 'institutions']].forEach(([n, types, name]) => {
        if (deleted.indexOf(n) >= 0) return;
        // slide n's position among survivors
        const idx = n - 1 - deleted.filter(x => x < n).length;
        const p = d.slideParts()[idx];
        // Box i is the i-th year charted; a box past the last year is gone.
        const at = i => (i - 1 + lead > 4 ? -1 : i - 1 + lead);
        check('constituency (' + name + ') totals', [1, 2, 3, 4, 5].map(i => T(d, p, 'TPRYear' + i + 'Total')),
            [1, 2, 3, 4, 5].map(i => at(i) < 0 ? null : cur(total(types, at(i)))));
        check('constituency (' + name + ') change boxes', [2, 3, 4, 5].map(i => T(d, p, 'TPRYear' + i + 'Change')),
            [2, 3, 4, 5].map(i => at(i) < 0 ? null : expect(types, at(i))));
        const cats = (/<c:cat>[\s\S]*?<\/c:cat>/.exec(d.xml(d.chartPartFor(p, 'RevenuebyConstituency'))) || [''])[0]
            .match(/<c:v>[^<]*<\/c:v>/g).map(x => x.slice(5, -6));
        check('constituency (' + name + ') chart starts at the client\'s first year', cats, years);
        const mids = [1, 2, 3, 4, 5].map(i => d.shapeBox(p, 'TPRYear' + i + 'Total')).filter(Boolean)
            .map(b => b.x + b.cx / 2);
        const gaps = mids.slice(1).map((m, i) => m - mids[i]);
        check('constituency (' + name + ') boxes evenly spaced under the bars',
            mids.length === years.length && gaps.every(g => g > 0 && Math.abs(g - gaps[0]) < 50000), true);
        // The labels take their format from the value cache, series by series.
        const cp = d.chartPartFor(p, 'RevenuebyConstituency');
        const fmts = {};
        (d.xml(cp).match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).forEach(s => {
            const nm = (/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s) || [])[1];
            const fc = (/<c:val>[\s\S]*?<c:formatCode>([^<]*)<\/c:formatCode>/.exec(s) || [])[1];
            if (fc !== '"$"#,##0') fmts[nm] = fc;
        });
        check('constituency (' + name + ') labels all in whole dollars', fmts, {});
    });
    // Donor Spotlight: its years read FY17-style like the rest of the deck,
    // from the first year either spotlight has anything.
    const sp = partsWith(d, 'S21_Chart')[0];
    if (sp) {
        const b21 = v.charts.slide21;
        const from = b21.series[0].values.findIndex(x => x !== '' && x !== null);
        const got = ((/<c:cat>[\s\S]*?<\/c:cat>/.exec(d.xml(d.chartPartFor(sp, 'S21_Chart'))) || [''])[0]
            .match(/<c:v>[^<]*<\/c:v>/g) || []).map(x => x.slice(5, -6));
        check('donor spotlight years read FY17-style', got, b21.categories.slice(from).map(y => 'FY' + String(y).slice(-2)));
    } else check('donor spotlight slide present', false);

    // The table: one column per year charted, and the totals beneath.
    const tp = partsWith(d, 'Table 17')[0];
    const tsh = tp && d.findShapes(tp, 'Table 17')[0];
    const trs = tsh ? (tsh.xml.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || []).map(tr =>
        (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || []).map(tc =>
            (tc.match(/<a:t>[^<]*<\/a:t>/g) || []).map(x => x.slice(5, -6)).join('').trim())) : [];
    check('table header starts at the client\'s first year', trs.length ? trs[0].slice(1) : null, years);
    check('table totals', trs.length ? trs[trs.length - 1].slice(1) : null, years.map((_, i) => cur(total(order, lead + i))));

    // The short-history text (found in HF, 20 Dec 2026). Five-year donors
    // need five years: under that the row is gone, and at five or more a
    // client with none is told 0, not " Donors".
    const tk = partsWith(d, 'Unique Donors')[0];
    const five = Number(v.EndYear) - first >= 4;
    check('5 Year Donors: ' + (five ? 'a number of donors' : 'the row taken off'),
        five ? /^[\d,]+ Donors$/.test(T(d, tk, '5 Year Donors') || '') : !d.findShapes(tk, '5 Year Donors').length, true);
    // Each retention change tab is a signed figure or blank - never a bare sign.
    const rt = partsWith(d, 'RetentionRateTrend')[0];
    const changeTabs = ['Individuals', 'FamilyFoundation', 'Foundations', 'Corporations', 'Organizations']
        .map(b => (b === 'FamilyFoundation' ? 'FamilyFoundationChange' : b + 'Change'))
        .map(n => T(d, rt, n)).filter(x => x !== null && x !== undefined);
    check('retention change tabs: a signed figure or blank', changeTabs.filter(x => !/^([+-]\d+%)?$/.test(x)), []);
    // Transactions per month, one series a year, none before the first.
    const tp13 = partsWith(d, 'TransactionsPerMonth')[0];
    check('transactions per month: a line for each year from the first, named FY24-style',
        serNames(tp13, 'TransactionsPerMonth'), v.charts.slide5.years.filter(y => y >= first).map(fyl));
    // Retention by gift level: a rate needs the year before, so the first
    // year is not drawn either.
    const rl = partsWith(d, 'RetentionByAmount')[0];
    const rlYears = v.charts.slide15.categories;
    check('retention by gift level: a series for each year with one before it',
        serNames(rl, 'RetentionByAmount'),
        rlYears.filter((_, i) => Number(v.EndYear) - rlYears.length + 1 + i > first));
    // New, Retained and Recovered: recovering takes three years.
    const anp = partsWith(d, 'AnalysisofDonors')[0];
    check('new, retained and recovered: ' + (Number(v.EndYear) - first >= 2 ? 'all four lines' : 'no recovered line'),
        ((d.xml(d.chartPartFor(anp, 'AnalysisofDonors')) || '').match(/<c:ser>/g) || []).length,
        Number(v.EndYear) - first >= 2 ? 4 : 3);
    // The journey: its opening sentence never says "the next 1 years", and its
    // timeline ends where the template's sixth year sat, the years it has
    // spread evenly along the line.
    const jp = d.slideParts().filter(p => d.findShapes(p, '!!YearLine').length);
    const line = jp.length && d.shapeBox(jp[0], '!!YearLine');
    const dots = jp.map(p => [0, 1, 2, 3, 4, 5].map(k => d.shapeBox(p, '!!YearDot' + k)).filter(Boolean)
        .map(b => b.x + b.cx / 2));
    check('journey: the commentary is there', jp.length > 0 && jp.every(p => !!T(d, p, '!!Commentary')), true);
    check('journey: never "the next 1 years"', jp.some(p => /next (one|1) years/.test(T(d, p, '!!Commentary') || '')), false);
    check('journey: every timeline ends at the end of its line, evenly spaced', dots.map(ds => {
        const gaps = ds.slice(1).map((m, i) => m - ds[i]);
        return Math.abs(ds[ds.length - 1] - (line.x + line.cx)) < 60000 && gaps.every(g => Math.abs(g - gaps[0]) < 2);
    }), dots.map(() => true));
    // and the ring round each follow-up slide's year sits on that year's dot
    check('journey: each year\'s ring on its dot', jp.slice(1).map((p, t) => {
        const mk = d.shapeBox(p, '!!YearMarker');
        return !!mk && Math.abs(mk.x + mk.cx / 2 - dots[t + 1][t + 1]) < 2;
    }), jp.slice(1).map(() => true));

    // New, Retained and Recovered: the average gift panel is the client's own,
    // per donor in the last full year; a group nobody is in reads a dash. The
    // chart keeps its width.
    const an = partsWith(d, 'AnalysisofDonors')[0];
    if (an) {
        // averagegifts.js derives these again from the gift rows
        const fig = x => (x === '' || x === null || x === undefined ? null : Number(x));
        const avg = { New: fig(v.LYAverageGiftNew), Retained: fig(v.LYAverageGiftRetained), Recovered: fig(v.LYAverageGiftRecovered) };
        check('average gift panel: its heading names the last full year', T(d, an, 'SWS13_AverageGiftsHeader'),
            'FY' + String(v.LastFY).slice(-2) + ' Average Gift');
        check('average gift panel: the compute\'s figures, per donor',
            ['New', 'Retained', 'Recovered'].map(k => T(d, an, 'SWS13_' + k + 'DonorsAverageGift')),
            ['New', 'Retained', 'Recovered'].map(k => avg[k] === null ? '\u2013' : cur(avg[k])));
        if (label === 'Two years') check('average gift panel: nobody recovered yet at two years', avg.Recovered, null);
        else check('average gift panel: every figure filled', Object.values(avg).every(x => x > 0), true);
        check('average gift panel: none of the designer\'s samples', /\$(500|250|88)</.test(d.xml(an)), false);
        const tplChart = new Deck(new Uint8Array(fs.readFileSync(path.join(ROOT, PROFILE.deck))));
        check('the chart keeps its template width', d.shapeBox(an, 'AnalysisofDonors').cx,
            tplChart.shapeBox(tplChart.slideParts()[Fill.slides.analysisOfDonors - 1], 'AnalysisofDonors').cx);
    } else check('analysis of donors slide present', false, true);

    // Revenue and donors: where the donor line runs into a column, its label
    // must be readable there. Judged with margins of its own rather than the
    // fill's figures: a label plainly inside the dark teal column is white, and
    // one above its column keeps the design's grey. The band in between - a
    // label near the column's top - is not judged here.
    const rp = partsWith(d, 'TotalRevenueandDonorChart')[0];
    const rxml = rp && d.xml(d.chartPartFor(rp, 'TotalRevenueandDonorChart'));
    if (rxml) {
        const sers = rxml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [];
        const vals = ser => {
            const blk = (/<c:val>[\s\S]*?<\/c:val>/.exec(ser) || [''])[0], out = [];
            (blk.match(/<c:pt idx="\d+">\s*<c:v>[^<]*<\/c:v>/g) || []).forEach(pt => {
                const m = /idx="(\d+)">\s*<c:v>([^<]*)</.exec(pt); out[Number(m[1])] = Number(m[2]);
            });
            return out;
        };
        const [rest, large, donors] = sers.map(vals);
        const maxOf = id => {
            const ax = (rxml.match(/<c:valAx>[\s\S]*?<\/c:valAx>/g) || []).find(a => a.indexOf('<c:axId val="' + id + '"/>') >= 0);
            const m = ax && /<c:max val="([^"]+)"\/>/.exec(ax);
            return m ? Number(m[1]) : null;
        };
        const ids = tag => ((new RegExp('<c:' + tag + '>[\\s\\S]*?<\\/c:' + tag + '>').exec(rxml) || [''])[0]
            .match(/<c:axId val="(\d+)"\/>/g) || []).map(a => /\d+/.exec(a)[0]);
        const colMax = maxOf(ids('barChart')[1]), lineMax = maxOf(ids('lineChart')[1]);
        const totals = donors.map((_, i) => (rest[i] || 0) + (large[i] || 0));
        check('revenue chart: both axes fixed, and above the data',
            [colMax >= Math.max(...totals), lineMax >= Math.max(...donors)], [true, true]);
        const h = Number((/<c:plotArea><c:layout>[\s\S]*?<c:h val="([^"]+)"/.exec(rxml) || [])[1]);
        const plotH = d.shapeBox(rp, 'TotalRevenueandDonorChart').cy / 12700 * h;
        const own = {};
        (sers[2].match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g) || []).forEach(l => {
            own[Number(/<c:idx val="(\d+)"/.exec(l)[1])] = {
                white: /<a:srgbClr val="FFFFFF"\/>/.test(l), pos: (/<c:dLblPos val="(\w+)"/.exec(l) || [])[1] };
        });
        // A point inside its column: its label is white, and either sits
        // below the point or fits wholly under the column's top (an 8pt label
        // stands about 11pt tall, 3pt off its point). A point above its column:
        // the design's own label, untouched.
        const inside = [], clear = [];
        donors.forEach((n, i) => {
            const y = n / lineMax * plotH, top = totals[i] / colMax * plotH;
            if (y < top - 2) inside.push({ i, fits: y + 3 + 11 < top });
            else if (y > top + 2) clear.push(i);
        });
        check('revenue chart: donor labels inside a column are white, wholly on it',
            inside.map(({ i, fits }) => !!(own[i] && own[i].white && (own[i].pos === 'b' || fits))), inside.map(() => true));
        check('revenue chart: labels above their column keep the design\'s colour', clear.map(i => i in own), clear.map(() => false));
        if (label === 'Full history') check('revenue chart: some labels do fall on a column', inside.length > 0, true);
    } else check('revenue chart present', false, true);

    // The colour tabs: a fold behind a tab, in the same group, is a darker
    // shade of it (Duke, 21 Dec 2026) - never the same colour or lighter. A
    // fill of grpFill is the group's; tx1 with mods is one of the greys.
    const theme = {};
    (d.xml('ppt/theme/theme1.xml') || '').replace(/<a:(accent\d)><a:srgbClr val="([0-9A-F]{6})"\/>/g, (m, k, h) => { theme[k] = h; return m; });
    const fillHex = (sp, group) => {
        const f = /<\/a:prstGeom>(<a:solidFill>[\s\S]*?<\/a:solidFill>|<a:grpFill\/>)/.exec(sp);
        if (!f) return null;
        if (f[1] === '<a:grpFill/>') {
            const g = /^<p:grpSp>[\s\S]*?<p:grpSpPr>[\s\S]*?<\/a:xfrm>(<a:solidFill>[\s\S]*?<\/a:solidFill>)?/.exec(group);
            return g && g[1] ? fillHex('</a:prstGeom>' + g[1]) : null;
        }
        const s = /<a:srgbClr val="(\w{6})"\/>/.exec(f[1]);
        if (s) return s[1];
        const a = /<a:schemeClr val="(accent\d)"\/>/.exec(f[1]);
        if (a) return theme[a[1]];
        const tx = /<a:schemeClr val="tx1"><a:lumMod val="\d+"\/><a:lumOff val="(\d+)"\/>/.exec(f[1]);
        if (tx) { const c = Math.round(255 * Number(tx[1]) / 100000).toString(16).padStart(2, '0'); return c + c + c; }
        return null;
    };
    const light = h => { const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); return (Math.max(...c) + Math.min(...c)) / 510; };
    const bad = [];
    let tabs = 0;
    d.slideParts().forEach((p, n) => {
        // innermost groups: a group's own shapes, without any group nested in it
        (d.xml(p).match(/<p:grpSp>(?:(?!<p:grpSp>)[\s\S])*?<\/p:grpSp>/g) || []).forEach(g => {
            const sps = g.match(/<p:sp>[\s\S]*?<\/p:sp>/g) || [];
            const tab = sps.filter(sp => /prst="round2SameRect"/.test(sp));
            const folds = sps.filter(sp => /prst="(trapezoid|rtTriangle)"/.test(sp));
            if (tab.length !== 1 || !folds.length) return;
            tabs++;
            const t = fillHex(tab[0], g);
            folds.forEach(f => {
                const c = fillHex(f, g);
                if (!t || !c || !(light(c) < light(t))) bad.push('slide ' + (n + 1) + ': ' + c + ' on ' + t);
            });
        });
    });
    // The closing slides: the ATTENTION pills' text can be read on their
    // yellow - 4.5:1, the usual floor for small text - and the takeaway
    // numbers cannot wrap.
    const kf = partsWith(d, 'S_F1_Pill_BG')[0];
    const ratio = (a, b) => {
        const lum = h => { const c = [0, 2, 4].map(i => { const x = parseInt(h.slice(i, i + 2), 16) / 255;
            return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const x = lum(a), y = lum(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const runHex = sp => {
        const r = /<a:rPr\b[^>]*>([\s\S]*?)<\/a:rPr>/.exec(sp);
        const f = r && /<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(r[1]);
        if (!f) return 'FFFFFF';                     // the shape style's lt1
        const s = /<a:srgbClr val="(\w{6})"/.exec(f[1]);
        if (s) return s[1];
        const tx = /<a:schemeClr val="tx1"><a:lumMod val="\d+"\/><a:lumOff val="(\d+)"\/>/.exec(f[1]);
        if (tx) { const c = Math.round(255 * Number(tx[1]) / 100000).toString(16).padStart(2, '0'); return c + c + c; }
        return theme[(/<a:schemeClr val="(\w+)"/.exec(f[1]) || [])[1]] || null;
    };
    // Held to the ATTENTION pills, findings 1 and 3. BEHIND and ON TRACK are
    // white on coral and green, near 2.5:1: readable as designed, and Duke
    // kept them as they are (23 Dec 2026).
    check('findings: the ATTENTION pills\' text reads on their yellow', [1, 3].map(k => {
        const sp = kf && d.findShapes(kf, 'S_F' + k + '_Pill_BG')[0];
        const bg = sp && fillHex(sp.xml), fg = sp && runHex(sp.xml);
        return sp && bg && fg ? ratio(bg, fg) >= 4.5 || T(d, kf, 'S_F' + k + '_Pill_BG') + ' ' + fg + ' on ' + bg : 'missing';
    }), [true, true]);
    const kt = partsWith(d, 'S_KT1_Bg')[0];
    check('takeaways: the numbers in their circles never wrap', ['S_KT1_Bg', 'S_KT2_Bg', 'S_KT3_Bg']
        .map(n => !!kt && /<a:bodyPr[^>]*\bwrap="none"/.test((d.findShapes(kt, n)[0] || {}).xml || '')), [true, true, true]);

    check('colour tabs with a fold found', tabs, TABS_WITH_FOLDS);
    check('every fold darker than its tab', bad, []);
    return b;
}
// Six icon tabs on slide 3 (one a hidden leftover under "July - June"), and
// on slide 23 the FY tab, the five change tabs and Historical Overall
// Retention: fewer means the check has stopped seeing some of them.
const TABS_WITH_FOLDS = 13;

const full = checkDeck('Full history', build('full', 0));
const short = checkDeck('Four years', build('four years', 2022));
// Two years, the least a retention rate needs and the shortest history a
// cloud run may one day take (CLOUD_MIN_FULL_FY is three for now).
const two = checkDeck('Two years', build('two years', 2024));
// The template's legends read FY23-FY25, so a client ending in FY25 cannot
// tell a written legend from one left alone. This one ends a year earlier.
checkDeck('Ending FY24', build('ending FY24', 0, 2024));
// A year with nothing to compare against - the types on a slide raised
// nothing the year before - writes the box blank, so the template's sample
// figure goes. No synthetic build has such a year, so the op is asked
// directly: institutions gave nothing in the second of five years.
(function () {
    const S = Fill.slides, order = Fill.constituencyOrder;
    const rows = order.map(t => ({ type: t, values: order.slice(3).indexOf(t) >= 0
        ? [500, 0, 700, 800, 900] : [100, 200, 300, 400, 500] }));
    const v = { StartYear: 2017, EndYear: 2025, charts: { slide6: { categories: ['FY21', 'FY22', 'FY23', 'FY24', 'FY25'], rows } } };
    const box = n => Fill.textOps().find(o => o.slide === S.constituencyInst && o.shape === 'TPRYear' + n + 'Change');
    check('nothing the year before: the change box is written blank', box(3).text(v, {}), '');
    check('...and the next box still compares', box(4).text(v, {}), '+14.3%');
})();
void short;

console.log('\ndecks in %s', OUT);
console.log('%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
