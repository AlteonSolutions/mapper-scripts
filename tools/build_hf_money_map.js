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
 *     white knocked out (the sheet did that with a recolour, dropped here).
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
 * edit it here. alford_workbooks.js puts it in the file; the hf profile in
 * alford_pipeline.js is what asks for it.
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
${CIRCLES.map(c => '            ' + J({ name: c[0], cell: c[1] + '7', tab: c[3] })).join(',\n')}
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
