/*
 * build_hf_money_map.js — the Prospect Dashboard that opens Hey Fundraiser!'s
 * Money Map, taken out of the designer's workbook.
 *
 *   node tools/build_hf_money_map.js <Money_Map_Template.xlsm> hf_money_map.js
 *
 * The designer's file is the old macro workbook. Its lists are formulas from
 * before the cloud deck, so nothing of theirs is used (Duke, 28 Dec 2026): the
 * lists stay the ones computeAnalytics works out. What is taken is one sheet's
 * looks - the logo and six circles, each a count that links to its list - as
 * the drawing Excel saved, byte for byte but for:
 *
 *   - each circle's cached number becomes a {{Name}} token, filled per client;
 *   - the logo, which is an uncompressed 1.2MB EMF bitmap that Excel for Mac
 *     and Google Sheets do not draw, becomes a PNG of the same pixels with the
 *     white knocked out (the sheet did that with a recolour, dropped here);
 *   - two circles are added, for the two lists the design has none for. They
 *     are copies of one of its own, and the eight stand in two rows of four,
 *     in tab order and centred where the six were (Duke, 28 Dec 2026).
 *
 * It asserts the sheet is the one described and writes nothing if it is not.
 * Do not edit hf_money_map.js by hand; change the design and run this again.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const fflate = require(path.join(__dirname, '..', 'node_modules/fflate'));

const [SRC, OUT] = process.argv.slice(2);
if (!SRC || !OUT) { console.error('usage: node tools/build_hf_money_map.js <Money_Map_Template.xlsm> hf_money_map.js'); process.exit(2); }

const SHEET = 'Prospect Dashboard';
// [the name the circle's number is linked to, its cell, the tab the designer
//  linked it to, the tab it is in the cloud workbook]
// The designer's Total Prospects opens All Donors, which the Money Map does not
// carry; the list that count is of is All Prospects.
const CIRCLES = [
    ['TotalProspects', 'AA', 'All Donors', 'All Prospects'],
    ['Renewals', 'AB', 'Renewals', 'Renewals'],
    ['MajorGifts', 'AC', 'Major Gift Prospects', 'Major Gift Prospects'],
    ['LapsedMajor', 'AD', 'Lapsed Major Donors', 'Lapsed Major Donors'],
    ['MidLevel', 'AE', 'Mid-Level Giving Prospects', 'Mid-Level Giving Prospects'],
    ['PlannedGiving', 'AF', 'Planned Giving Prospects', 'Planned Giving Prospects']
];

// The two the design lacks: [name, cell, tab, what the circle says, by line].
const ADDED = [
    ['DecreasedGiving', 'AG', 'Decreased Giving Donors', ['Decreased', 'Giving Donors']],
    ['ConsecutiveGiving', 'AH', 'Consecutive Giving Donors', ['Consecutive', 'Giving Donors']]
];

const must = (ok, msg) => { if (!ok) { console.error('  FAIL  ' + msg + '\nnothing written'); process.exit(1); } console.log('  ok    ' + msg); };
const files = fflate.unzipSync(new Uint8Array(fs.readFileSync(SRC)));
const text = p => { must(files[p], p + ' is there'); return new TextDecoder().decode(files[p]); };
const rels = p => Object.fromEntries([...text(p).matchAll(/<Relationship [^>]*>/g)].map(m =>
    [/ Id="([^"]+)"/.exec(m[0])[1], / Target="([^"]+)"/.exec(m[0])[1].replace(/&apos;/g, "'")]));

const wb = text('xl/workbook.xml');
const sheetRid = new RegExp('<sheet name="' + SHEET + '"[^>]* r:id="([^"]+)"').exec(wb);
must(sheetRid, 'the workbook has a ' + SHEET);
const sheetPart = 'xl/' + rels('xl/_rels/workbook.xml.rels')[sheetRid[1]];
const sheet = text(sheetPart);
must(/showGridLines="0" showRowColHeaders="0"/.test(sheet), 'no gridlines or headings');
must(/<col min="1" max="16384" width="9.140625"/.test(sheet) && /<sheetFormatPr defaultRowHeight="15"/.test(sheet)
    && /<row r="7"[^>]* ht="18.75"/.test(sheet), 'the column widths and row heights the drawing is anchored to');
const styles = text('xl/styles.xml');
const sName = +/<c r="AA6" s="(\d+)"/.exec(sheet)[1], sPage = +/<col min="1" max="16384"[^>]* style="(\d+)"/.exec(sheet)[1];
const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)[1].match(/<xf [\s\S]*?(?:\/>|<\/xf>)/g).filter(x => x);
const fills = /<fills[^>]*>([\s\S]*?)<\/fills>/.exec(styles)[1].match(/<fill>[\s\S]*?<\/fill>/g);
const page = i => /<fgColor rgb="FF([0-9A-F]{6})"/.exec(fills[+/fillId="(\d+)"/.exec(xfs[i])[1]]);
must(page(sPage) && page(sName) && page(sPage)[1] === page(sName)[1], 'the page is one colour, ' + (page(sPage) || [])[1]);

const drawPart = 'xl/drawings/' + path.basename(Object.values(rels(sheetPart.replace('worksheets/', 'worksheets/_rels/') + '.rels')).filter(t => /drawing/.test(t))[0]);
let drawing = text(drawPart);
const dr = rels(drawPart.replace('drawings/', 'drawings/_rels/') + '.rels');
const anchors = drawing.match(/<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/g);
must(anchors.length === CIRCLES.length + 1, 'seven things drawn: a logo and six circles');

const links = {};
CIRCLES.forEach(([name, col, was, tab]) => {
    must(new RegExp('<definedName name="' + name + '">\'' + SHEET + '\'!\\$' + col + '\\$7<').test(wb), name + ' is the count in ' + col + '7');
    const mine = anchors.filter(a => a.includes('textlink="' + name + '"'));
    must(mine.length === 1, 'one circle shows ' + name);
    const rid = /<a:hlinkClick [^>]*r:id="([^"]+)"/.exec(mine[0])[1];
    must(dr[rid].replace(/'/g, '') === '#' + was + '!A1', 'and opens ' + was);
    const next = mine[0].replace(/(type="TxLink">[\s\S]*?<a:t>)[^<]*(<\/a:t><\/a:fld>)/, (m, a, b) => a + '{{' + name + '}}' + b);
    must(next !== mine[0], 'its cached number found');
    drawing = drawing.replace(mine[0], () => next);
    links[rid] = tab;
});

// ---- the two added circles, and the eight in two rows of four ----
{
    const all = () => drawing.match(/<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/g).filter(a => /hlinkClick/.test(a));
    const model = all().filter(a => a.includes('textlink="PlannedGiving"'))[0];
    const label = /<a:p>(?:(?!<\/a:p>)[\s\S])*<a:t>Planned Giving Prospects<\/a:t>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/;
    must(label.test(model), 'the circle to copy says Planned Giving Prospects');
    let nextId = Math.max(...[...drawing.matchAll(/<xdr:cNvPr id="(\d+)"/g)].map(m => +m[1]));
    ADDED.forEach(([name, , tab, lines], k) => {
        const rid = 'rId' + (8 + k), para = label.exec(model)[0];
        must(!dr[rid], rid + ' is free');
        const copy = model.split('PlannedGiving').join(name)
            .replace(label, () => lines.map(l => para.replace('Planned Giving Prospects', l)).join(''))
            .replace(/(<a:hlinkClick [^>]*r:id=")[^"]+/, '$1' + rid)
            // Excel wants an id of its own on every shape, and on every one of
            // these markers; the markers are only tidied by a last digit.
            .replace(/<xdr:cNvPr id="\d+" name="([A-Za-z ]+?) \d+"/g, (m, kind) => '<xdr:cNvPr id="' + (++nextId) + '" name="' + kind + ' ' + (nextId - 1) + '"')
            .replace(/(id="\{[0-9A-F-]{35})([0-9A-F])\}/g, (m, a, d) => a + ((parseInt(d, 16) + k + 1) % 16).toString(16).toUpperCase() + '}');
        drawing = drawing.replace('</xdr:wsDr>', () => copy + '</xdr:wsDr>');
        links[rid] = tab;
    });
    // Where a circle stands is its anchor and, inside it, the group's offset.
    const COL = 609600, SIZE = 2468880;
    const at = (a, tag) => new RegExp('<xdr:' + tag + '><xdr:col>(\\d+)</xdr:col><xdr:colOff>(\\d+)</xdr:colOff>(<xdr:row>\\d+</xdr:row><xdr:rowOff>\\d+</xdr:rowOff>)').exec(a);
    const left = a => at(a, 'from')[1] * COL + +at(a, 'from')[2];
    const was = all(), by = n => was.filter(a => a.includes('textlink="' + n + '"'))[0];
    const step = left(by('Renewals')) - left(by('TotalProspects')), mid = left(by('Renewals')) + SIZE / 2;
    must(Math.abs(left(by('MajorGifts')) - left(by('Renewals')) - step) < 9525, 'the circles are evenly spaced');
    const rowOf = [by('TotalProspects'), by('LapsedMajor')], offY = a => /<xdr:grpSpPr><a:xfrm><a:off x="\d+" y="(\d+)"/.exec(a)[1];
    const order = CIRCLES.concat(ADDED).map(c => c[0]);
    order.forEach((n, i) => {
        const x = Math.round(mid - SIZE / 2 + (i % 4 - 1.5) * step), row = rowOf[i < 4 ? 0 : 1];
        let a = by(n);
        [['from', x], ['to', x + SIZE]].forEach(([tag, e]) => {
            a = a.replace(at(a, tag)[0], '<xdr:' + tag + '><xdr:col>' + Math.floor(e / COL) + '</xdr:col><xdr:colOff>' + (e % COL) + '</xdr:colOff>' + at(row, tag)[3]);
        });
        a = a.replace(/(<xdr:grpSpPr><a:xfrm>)<a:off x="\d+" y="\d+"/, '$1<a:off x="' + x + '" y="' + offY(row) + '"');
        drawing = drawing.replace(by(n), () => a);
    });
    must(all().length === 8 && new Set([...drawing.matchAll(/<xdr:cNvPr id="(\d+)"/g)].map(m => m[1])).size === drawing.match(/<xdr:cNvPr /g).length, 'eight circles, every shape with its own id');
}

// ---- the logo ----
const pic = anchors.filter(a => a.includes('<xdr:pic>'))[0];
const picRid = /r:embed="([^"]+)"/.exec(pic)[1];
const knock = /<a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"\/><\/a:clrFrom>[\s\S]*?<\/a:clrChange>/;
must(knock.test(pic), 'the logo has its white knocked out');
drawing = drawing.replace(knock, '');
const emf = Buffer.from(files['xl/media/' + path.basename(dr[picRid])]);
let o = 0, dib = null;
while (o < emf.length) { const t = emf.readUInt32LE(o), n = emf.readUInt32LE(o + 4); if (t === 81) { must(!dib, 'one bitmap in the logo'); dib = o; } o += n; }
const hdr = dib + emf.readUInt32LE(dib + 48), bits = dib + emf.readUInt32LE(dib + 56);
const W = emf.readInt32LE(hdr + 4), H = emf.readInt32LE(hdr + 8);
must(emf.readUInt16LE(hdr + 14) === 32 && emf.readUInt32LE(hdr + 16) === 0 && H > 0, 'an uncompressed 32-bit bitmap, ' + W + ' x ' + H);
// Two inks on white, black and the dollar sign's gold. Each pixel is that much
// of its ink over white, so the ink keeps its colour and the edge its softness.
const GOLD = (() => {
    const n = {};
    for (let i = bits; i < bits + W * H * 4; i += 4) {
        const [b, g, r] = [emf[i], emf[i + 1], emf[i + 2]];
        if (r - b > 40) { const k = [r, g, b].join(); n[k] = (n[k] || 0) + 1; }
    }
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0].split(',').map(Number);
})();
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = bits + ((H - 1 - y) * W + x) * 4, p = [emf[i + 2], emf[i + 1], emf[i]];
    const gold = p[0] - p[2] > 12, ink = gold ? GOLD : [0, 0, 0];
    const a = Math.max(0, Math.min(1, (255 - p[2]) / (255 - ink[2])));
    raw.set(a === 0 ? [255, 255, 255, 0] : ink.concat(Math.round(a * 255)), y * (W * 4 + 1) + 1 + x * 4);
}
const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr.set([8, 6, 0, 0, 0], 8);
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
console.log('  ok    logo: ' + emf.length + ' bytes as EMF, ' + png.length + ' as PNG, gold ' + GOLD);

const J = v => JSON.stringify(v);
fs.writeFileSync(OUT, `/*
 * hf_money_map.js — the Prospect Dashboard that opens Hey Fundraiser!'s Money
 * Map: a count for each prospect list, linked to the list.
 *
 * Written by tools/build_hf_money_map.js from the designer's workbook. Do not
 * edit it here. It is not served: tools/build_prospect_dashboard.js makes the
 * design every brand's dashboard shares from it (prospect_dashboard.js).
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.HFMoneyMap = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    return {
        sheet: ${J(SHEET)},
        page: ${J(page(sPage)[1])},
        // Each count: the name its circle is linked to, the cell it is worked
        // out in, and the list it counts.
        counts: [
${CIRCLES.map(c => [c[0], c[1], c[3]]).concat(ADDED).map(c => '            ' + J({ name: c[0], cell: c[1] + '7', tab: c[2] })).join(',\n')}
        ],
        // The drawing's relationships: which tab each circle opens, and the logo.
        links: ${J(links)},
        imageRel: ${J(picRid)},
        drawing: ${J(drawing)},
        png: ${J(png.toString('base64'))}
    };
}));
`);
console.log('wrote ' + OUT + ', ' + fs.statSync(OUT).size + ' bytes');
