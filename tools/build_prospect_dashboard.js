/*
 * build_prospect_dashboard.js – the Prospect Dashboard every cloud deck brand's
 * prospecting workbook opens on, as one design that each brand colours in.
 *
 *   node tools/build_prospect_dashboard.js
 *
 * The design is the designer's, as tools/build_hf_money_map.js took it out of
 * their workbook into hf_money_map.js: a logo and eight circles, each a list's
 * count that opens the list. That file is Hey Fundraiser!'s colours and logo
 * baked in. This takes them out again, so every brand gets the same layout,
 * circles, order and links (Duke, 29 Dec 2026):
 *
 *   - each of the design's five colours becomes a slot – {{page}}, {{ink}},
 *     {{ring}}, {{fill}}, {{dash}} – and its typeface {{font}};
 *   - the logo becomes the brand's, a PNG in the brand's own module, with the
 *     crop that fits it to the design's logo box ({{logoCrop}}).
 *
 * It writes prospect_dashboard.js (the design, served) and hf_dashboard_logo.js
 * (HF's logo, as it was). It asserts each colour is where the design has it and
 * nowhere else, and that HF's values put back give hf_money_map.js's drawing
 * byte for byte - HF's Money Map must come out exactly as it did - and writes
 * nothing if either fails.
 *
 * A brand's values are its PROFILES entry's `dashboard`, in alford_pipeline.js;
 * its logo module is written by tools/build_dashboard_logo.js. Do not edit the
 * files this writes; change the design and run it again.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SRC = require(path.join(ROOT, 'hf_money_map.js'));

// What HF's design has in each slot, and how many times. The counts are the
// design's: a colour turning up somewhere new means the design changed.
const HF = {
    page: ['F8F1EA', 8],   // the page, and the empty line under each circle's label
    ink: ['56153C', 33],   // every word and number
    ring: ['BA2785', 8],   // the inner circle's line
    fill: ['EAC6C0', 8],   // the inner circle
    dash: ['E5B8D4', 8]    // the dashed outer ring
};
const FONT = '<a:latin typeface="Montserrat" panose="00000500000000000000" pitchFamily="2" charset="0"/>';
const CROP = '<a:srcRect t="38876" r="6622" b="12958"/>';

const must = (ok, msg) => { if (!ok) { console.error('  FAIL  ' + msg + '\nnothing written'); process.exit(1); } console.log('  ok    ' + msg); };
const count = (s, t) => s.split(t).length - 1;

let d = SRC.drawing;
must(!/\{\{(page|ink|ring|fill|dash|font|logoCrop)\}\}/.test(d), 'the design has no slots yet');
must(count(d, '<a:ln w="28575"><a:solidFill><a:srgbClr val="' + HF.dash[0] + '"/></a:solidFill><a:prstDash val="sysDash"/></a:ln>') === 8,
    'each circle\'s dashed ring is one line a brand can leave out');
Object.keys(HF).forEach(k => {
    const [hex, n] = HF[k];
    must(count(d, '<a:srgbClr val="' + hex + '"/>') === n && count(d, hex) === n, k + ' is ' + hex + ', ' + n + ' times, all of them colours');
    d = d.split('<a:srgbClr val="' + hex + '"/>').join('<a:srgbClr val="{{' + k + '}}"/>');
});
const colours = [...new Set([...d.matchAll(/<a:srgbClr val="([^"]+)"/g)].map(m => m[1]))].sort();
must(JSON.stringify(colours) === JSON.stringify(['FFFFFF', '{{dash}}', '{{fill}}', '{{ink}}', '{{page}}', '{{ring}}']),
    'no colour left but the logo\'s hidden white');
must(count(d, FONT) === count(d, '<a:latin ') && count(d, FONT) > 0, 'one typeface, ' + count(d, FONT) + ' times');
d = d.split(FONT).join('<a:latin typeface="{{font}}"/>');
must(count(d, CROP) === 1 && count(d, '<a:srcRect') === 1, 'the logo\'s one crop');
d = d.replace(CROP, '{{logoCrop}}');
must(count(d, 'r:embed="' + SRC.imageRel + '"') === 1, 'one picture, the logo');

const J = v => JSON.stringify(v);
const design = `/*
 * prospect_dashboard.js – the Prospect Dashboard a cloud deck brand's
 * prospecting workbook opens on: a logo and a circle for each prospect list,
 * showing its count and opening the list. One design for every brand; each
 * brand's colours, typeface and logo are filled in by forBrand.
 *
 * Written by tools/build_prospect_dashboard.js from the designer's sheet (as
 * hf_money_map.js holds it). Do not edit it here. alford_workbooks.js puts it in
 * the file; a brand's PROFILES entry (alford_pipeline.js) supplies its values.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.ProspectDashboard = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    var SLOTS = ['page', 'ink', 'ring', 'fill', 'dash'];
    var design = {
        sheet: ${J(SRC.sheet)},
        // Each count: the name its circle is linked to, the cell it is worked
        // out in, and the list it counts.
        counts: ${J(SRC.counts)},
        // The drawing's relationships: which tab each circle opens, and the logo.
        links: ${J(SRC.links)},
        imageRel: ${J(SRC.imageRel)},
        drawing: ${J(d)}
    };

    // brand: a profile's dashboard - { colours: {page, ink, ring, fill, dash} as
    //        six hex digits, font: {typeface, panose, pitchFamily} }. The dashed
    //        ring round each circle is Hey Fundraiser!'s alone (Duke, 29 Dec
    //        2026): a brand without a dash colour gets none.
    var RING = '<a:ln w="28575"><a:solidFill><a:srgbClr val="{{dash}}"/></a:solidFill><a:prstDash val="sysDash"/></a:ln>';
    // logo:  the brand's logo module - { png: base64, crop: '<a:srcRect .../>' }
    // Returns what alford_workbooks.js puts in the file. Anything missing
    // stops here rather than handing over a dashboard in half a brand.
    function forBrand(brand, logo) {
        var c = (brand && brand.colours) || {}, f = (brand && brand.font) || {};
        SLOTS.forEach(function (k) {
            if (k === 'dash' && c[k] == null) return;
            if (!/^[0-9A-F]{6}$/.test(c[k] || '')) throw new Error('prospect dashboard: no ' + k + ' colour, got "' + c[k] + '"');
        });
        if (!f.typeface || !/^[0-9A-F]{20}$/.test(f.panose || '') || !/^\\d+$/.test(String(f.pitchFamily))) {
            throw new Error('prospect dashboard: the typeface wants a name, a panose and a pitch family');
        }
        if (!logo || !logo.png || !/^<a:srcRect[^>]*\\/>$/.test(logo.crop || '')) throw new Error('prospect dashboard: no logo');
        var x = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); };
        var drawing = design.drawing;
        if (c.dash == null) drawing = drawing.split(RING).join('<a:ln><a:noFill/></a:ln>');
        SLOTS.forEach(function (k) { drawing = drawing.split('{{' + k + '}}').join(c[k]); });
        drawing = drawing.split('<a:latin typeface="{{font}}"/>').join('<a:latin typeface="' + x(f.typeface)
            + '" panose="' + f.panose + '" pitchFamily="' + f.pitchFamily + '" charset="0"/>');
        drawing = drawing.replace('{{logoCrop}}', function () { return logo.crop; });
        return { sheet: design.sheet, page: c.page, counts: design.counts, links: design.links,
                 imageRel: design.imageRel, drawing: drawing, png: logo.png };
    }

    return { design: design, forBrand: forBrand, SLOTS: SLOTS };
}));
`;

const logo = `/*
 * hf_dashboard_logo.js – Hey Fundraiser!'s logo on its Prospect Dashboard, and
 * the crop that fits it to the design's logo box.
 *
 * Written by tools/build_prospect_dashboard.js from the designer's sheet. Do not
 * edit it here.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.HFDashboardLogo = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    return {
        crop: ${J(CROP)},
        png: ${J(SRC.png)}
    };
}));
`;

// HF's values put back must give the design as it was, byte for byte.
const tmp = path.join(require('os').tmpdir(), 'prospect_dashboard_check_' + process.pid);
fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'd.js'), design);
fs.writeFileSync(path.join(tmp, 'l.js'), logo);
global.document = { currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=build' }, getElementsByTagName: () => [] };
const hf = require(path.join(ROOT, 'alford_pipeline.js')).profileFor('hf').dashboard;
must(hf && Object.keys(HF).every(k => hf.colours[k] === HF[k][0]), 'the hf profile has the design\'s own colours');
const back = require(path.join(tmp, 'd.js')).forBrand(hf, require(path.join(tmp, 'l.js')));
fs.rmSync(tmp, { recursive: true, force: true });
must(back.drawing === SRC.drawing, 'Hey Fundraiser!\'s values give back its drawing, byte for byte');
must(back.png === SRC.png && back.page === SRC.page && J(back.counts) === J(SRC.counts) && J(back.links) === J(SRC.links)
    && back.imageRel === SRC.imageRel && back.sheet === SRC.sheet, 'and its logo, page, counts and links');

fs.writeFileSync(path.join(ROOT, 'prospect_dashboard.js'), design);
fs.writeFileSync(path.join(ROOT, 'hf_dashboard_logo.js'), logo);
console.log('wrote prospect_dashboard.js (' + design.length + ' bytes) and hf_dashboard_logo.js (' + logo.length + ' bytes)');
