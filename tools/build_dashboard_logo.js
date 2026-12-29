/*
 * build_dashboard_logo.js – a brand's logo for its Prospect Dashboard, taken
 * from the brand's own deck.
 *
 *   node tools/build_dashboard_logo.js alford
 *
 * The dashboard (prospect_dashboard.js) has a box for the logo. This finds the
 * logo in the deck design the brand's PROFILES entry names, draws it as a PNG
 * (Excel for Mac and Google Sheets do not draw an EMF), keeps only the ink
 * with the white made see-through, and pads it to the box's shape so it is
 * centred in it uncropped. It writes <brand>_dashboard_logo.js.
 *
 * Needs LibreOffice (soffice) and pdftoppm, which turn the deck's vector logo
 * into pixels. It asserts the logo is the one described and writes nothing if
 * it is not. Hey Fundraiser!'s logo is the designer's, written by
 * tools/build_prospect_dashboard.js, not this.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const fflate = require(path.join(ROOT, 'node_modules/fflate'));

// Where each brand's logo is in its deck: the cover layout's picture.
const BRANDS = {
    alford: { part: 'ppt/media/image1.emf', usedBy: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', global: 'AlfordDashboardLogo', label: 'Alford' }
};

const brand = process.argv[2];
const must = (ok, msg) => { if (!ok) { console.error('  FAIL  ' + msg + '\nnothing written'); process.exit(1); } console.log('  ok    ' + msg); };
if (!BRANDS[brand]) { console.error('usage: node tools/build_dashboard_logo.js <' + Object.keys(BRANDS).join('|') + '>'); process.exit(2); }
const B = BRANDS[brand];

global.document = { currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=build' }, getElementsByTagName: () => [] };
const profile = require(path.join(ROOT, 'alford_pipeline.js')).profileFor(brand);
const design = require(path.join(ROOT, 'prospect_dashboard.js')).design;
const deck = fflate.unzipSync(new Uint8Array(fs.readFileSync(path.join(ROOT, profile.deck))));
must(deck[B.part], profile.deck + ' has ' + B.part);
must(new TextDecoder().decode(deck[B.usedBy]).includes('Target="../media/' + path.basename(B.part) + '"'), 'the cover layout shows it');

// The box: the logo picture's size in the design.
const pic = /<xdr:pic>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(design.drawing);
must(pic, 'the design has a logo box');
const BOX = +pic[1] / +pic[2];

// Vector to pixels: LibreOffice to PDF, pdftoppm to a plain RGB bitmap.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dashlogo-'));
const emf = path.join(tmp, 'logo.emf');
fs.writeFileSync(emf, deck[B.part]);
execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', tmp, emf], { stdio: 'ignore' });
execFileSync('pdftoppm', ['-r', '600', '-singlefile', path.join(tmp, 'logo.pdf'), path.join(tmp, 'logo')]);
const ppm = fs.readFileSync(path.join(tmp, 'logo.ppm'));
fs.rmSync(tmp, { recursive: true, force: true });
const head = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.toString('latin1', 0, 40));
must(head, 'drawn, ' + (head && head[1] + ' x ' + head[2]));
const PW = +head[1], PH = +head[2], px = ppm.subarray(head[0].length);

// What is not white, with a little room round it.
let x0 = PW, y0 = PH, x1 = -1, y1 = -1;
for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const i = (y * PW + x) * 3;
    if (px[i] < 250 || px[i + 1] < 250 || px[i + 2] < 250) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
}
must(x1 > x0 && y1 > y0, 'the ink found, ' + (x1 - x0 + 1) + ' x ' + (y1 - y0 + 1));
const iw = x1 - x0 + 1, ih = y1 - y0 + 1;
// The mark and the name side by side, about five and a third times as wide as tall.
must(Math.abs(iw / ih - 5.3) < 0.2, 'the shape of the logo on the cover, ' + (iw / ih).toFixed(2) + ' to 1');
// Padded to the box's shape, ink centred, a margin of a tenth of its height.
const m = Math.round(ih * 0.1);
let W = iw + 2 * m, H = ih + 2 * m;
if (W / H < BOX) W = Math.round(H * BOX); else H = Math.round(W / BOX);
const ox = Math.floor((W - iw) / 2), oy = Math.floor((H - ih) / 2);

// White to see-through: each pixel taken as some ink over white, the least
// alpha that explains it, and the ink it must have been.
const raw = Buffer.alloc((W * 4 + 1) * H);
let inks = 0;
for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    const i = ((y + y0) * PW + x + x0) * 3, p = [px[i], px[i + 1], px[i + 2]];
    const a = Math.max(...p.map(c => (255 - c) / 255));
    if (a <= 0) continue;
    inks++;
    raw.set(p.map(c => Math.max(0, Math.min(255, Math.round((c - 255 * (1 - a)) / a)))).concat(Math.round(a * 255)), (y + oy) * (W * 4 + 1) + 1 + (x + ox) * 4);
}
must(inks > iw * ih * 0.15, 'ink on ' + Math.round(100 * inks / (iw * ih)) + '% of it');
const chunk = (t, d) => { const l = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr.set([8, 6, 0, 0, 0], 8);
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);

const out = path.join(ROOT, brand + '_dashboard_logo.js');
fs.writeFileSync(out, `/*
 * ${brand}_dashboard_logo.js – ${B.label}'s logo on its Prospect Dashboard: the
 * deck cover's, as a PNG the shape of the design's logo box, so it needs no crop.
 *
 * Written by tools/build_dashboard_logo.js from ${profile.deck}.
 * Do not edit it here.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.${B.global} = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    return {
        crop: '<a:srcRect/>',
        png: ${JSON.stringify(png.toString('base64'))}
    };
}));
`);
console.log('wrote ' + path.basename(out) + ': a ' + W + ' x ' + H + ' PNG, ' + png.length + ' bytes');
