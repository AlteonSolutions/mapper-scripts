/*
 * prospectingstyle.js — the prospecting workbook a cloud run hands over is
 * styled in the brand's colour, and the styling changes nothing else.
 *
 *   node test/alford/prospectingstyle.js [--out <dir>]
 *
 * For every brand with a deck profile, builds the prospecting workbook the
 * way the pipeline does (AlfordWorkbooks.toBytes with the profile's colour)
 * from a small client written here - long names and wide numbers included,
 * so the widths have something to size to - and checks:
 *
 *   - every cell reads back the same as the unstyled workbook: the styling is
 *     laid on after SheetJS writes the file, and must not touch a value;
 *   - the header row is the brand's colour, white and bold, wrapped, frozen;
 *   - columns are sized to what is in them, within bounds, and rows have a
 *     set height;
 *   - the file keeps the rules Office enforces (packagecheck.js);
 *   - a run with no brand colour stops rather than handing over a plain file;
 *   - every brand's opens on the Prospect Dashboard (Duke, 29 Dec 2026): a
 *     circle per list, in the same order, each showing its list's count and
 *     opening that list; in the brand's own colours, typeface and logo, and
 *     nothing of another brand's.
 *
 * --out keeps the files, to render and look at. A brand added to the pilot is
 * picked up from the profile registry; brandprofile.js checks it has a colour.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const fflate = require(path.join(ROOT, 'node_modules/fflate'));
const W = require(path.join(ROOT, 'alford_workbooks'));

global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

const outAt = process.argv.indexOf('--out');
const OUT = outAt > 0 ? process.argv[outAt + 1] : fs.mkdtempSync(path.join(os.tmpdir(), 'prospectingstyle-'));
fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
function check(what, got, want) {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + (g.length > 300 ? g.slice(0, 300) + '...' : g) + '\n         want ' + (w.length > 300 ? w.slice(0, 300) + '...' : w)); }
}

// The eight tables computeAnalytics hands the pipeline, for a small client.
// Real clients go through the same function in pilotgating.js and
// hfbrowser.js, which check every file handed over opens cleanly.
const result = {};
const ppl = Array.from({ length: 40 }, (_, i) => ['C' + (1000 + i), 'Donor Number ' + i + (i % 7 ? '' : ' and Family Foundation')]);
result.allProspects = { columns: ['Constituent ID', 'Constituent Name', 'Renewals', 'Major Gift Prospect', 'Lapsed Major Donors', 'Mid-Level Giving Prospect', 'Planned Giving Prospect'],
                        rows: ppl.map(p => p.concat(['Yes', '', 'Yes', '', ''])) };
['renewals', 'majorGiftProspects', 'lapsedMajorDonors', 'midLevelProspects', 'plannedGivingProspects']
    .forEach((k, i) => { result[k] = { columns: ['Constituent ID', 'Constituent Name'], rows: ppl.slice(0, 12 + i) }; });   // a size each, so a crossed count shows
result.decreasedGivingDonors = { columns: ['Constituent ID', 'Constituent Name', '2024 Giving', '2025 Giving', 'Loss'],
                                 rows: ppl.slice(0, 9).map((p, i) => p.concat([125000 + i, 1000, 124000 + i])) };
result.consecutiveGivingDonors = { columns: ['Constituent ID', 'Constituent Name', '2021 Giving', '2022 Giving', '2023 Giving', '2024 Giving', '2025 Giving'],
                                   rows: ppl.slice(0, 15).map(p => p.concat([100, 250.5, 300, 1200, 50])) };
const sheets = W.prospecting(result);
const names = Object.keys(sheets);
const plain = XLSX.read(XLSX.write(W.toWorkbook(sheets, XLSX), { type: 'array', bookType: 'xlsx' }), { type: 'array' });
const grid = (wb, n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null, raw: true });
const dec = new TextDecoder();

// Each circle, read the way Excel does: the number it shows, the cell that
// number is linked to, and the tab a click opens.
function dashboard(z, dash, back, b, p) {
    const draw = dec.decode(z['xl/drawings/drawing1.xml']), wb = dec.decode(z['xl/workbook.xml']).replace(/&apos;/g, "'");
    const rels = dec.decode(z['xl/drawings/_rels/drawing1.xml.rels']);
    const target = id => (new RegExp('Id="' + id + '"[^>]*Target="([^"]+)"').exec(rels) || [])[1];
    const seen = draw.match(/<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/g).filter(a => /hlinkClick/.test(a)).map(a => {
        const name = /textlink="([^"]+)"/.exec(a)[1];
        const cell = new RegExp('<definedName name="' + name + '">\'Prospect Dashboard\'!\\$(A[A-H])\\$7<').exec(wb);
        const c = cell && back.Sheets['Prospect Dashboard'][cell[1] + '7'];
        return [[...a.matchAll(/<a:t>([^<]*)/g)].map(m => m[1]).join('').replace(/\d+$/, ''),
                +/type="TxLink">[\s\S]*?<a:t>(\d+)</.exec(a)[1], c && c.v, c && c.f, target(/hlinkClick [^>]*r:id="([^"]+)"/.exec(a)[1])];
    });
    const want = (label, tab) => [label, sheets[tab].length - 1, sheets[tab].length - 1, "COUNTA('" + tab + "'!$A$2:$A$1048576)", "#'" + tab + "'!A1"];
    check('a circle for every list: what each says, counts and opens', seen, [
        want('TotalProspects', 'All Prospects'), want('Renewal Prospects', 'Renewals'), want('Major Gift Prospects', 'Major Gift Prospects'),
        want('Lapsed Major Donors', 'Lapsed Major Donors'), want('Mid-Level Prospects', 'Mid-Level Giving Prospects'),
        want('Planned Giving Prospects', 'Planned Giving Prospects'),
        want('DecreasedGiving Donors', 'Decreased Giving Donors'), want('ConsecutiveGiving Donors', 'Consecutive Giving Donors')]
        .sort((a, b) => names.indexOf(a[4].slice(2, -4)) - names.indexOf(b[4].slice(2, -4))));
    check('and no list without one', seen.map(s => s[4].slice(2, -4)).sort(), names.slice().sort());
    check('no count left unfilled', /\{\{/.test(draw), false);
    check('the logo is in it', [target(dash.imageRel), z['xl/media/image1.png'][1]], ['../media/image1.png', 80]);
    const none = Object.assign({}, sheets, { Renewals: sheets.Renewals.slice(0, 1) });
    const z0 = fflate.unzipSync(W.toBytes(none, XLSX, fflate, { colour: p.colour, dashboard: dash }));
    // The brand's own looks, and nobody else's: every colour drawn is one of
    // its own (or the logo's hidden white), its typeface throughout, its logo,
    // its page colour behind the cells, and no colour another brand's
    // dashboard uses, even one copied into its own profile (white aside: every file's headers
    // are white type).
    const own = Object.values(p.dashboard.colours).filter(Boolean);
    const drawn = [...new Set([...draw.matchAll(/<a:srgbClr val="([0-9A-F]{6})"/g)].map(m => m[1]))].sort();
    check('drawn in its own colours', drawn, [...new Set(own.concat('FFFFFF'))].sort());
    check(p.dashboard.colours.dash ? 'a dashed ring round each circle' : 'no dashed ring round the circles', (draw.match(/prstDash val="sysDash"/g) || []).length, p.dashboard.colours.dash ? 8 : 0);
    check('in its own typeface', [...new Set([...draw.matchAll(/<a:latin typeface="([^"]+)"/g)].map(m => m[1]))], [p.dashboard.font.typeface]);
    check('with its own logo', Buffer.from(z['xl/media/image1.png']).toString('base64'), require(path.join(ROOT, p.dashboard.logo)).png);
    check('on its own page colour', /<fill><patternFill patternType="solid"><fgColor rgb="FF([0-9A-F]{6})"\/><bgColor indexed="64"\/><\/patternFill><\/fill><\/fills>/.exec(dec.decode(z['xl/styles.xml']))[1], p.dashboard.colours.page);
    const theirs = pipeline.brands.filter(o => o !== b).map(o => pipeline.profileFor(o));
    const file = Object.keys(z).map(k => /\.(xml|rels)$/.test(k) ? dec.decode(z[k]) : '').join('');
    check('nothing of another brand\'s: colours, typeface or logo',
        theirs.flatMap(o => Object.values(o.dashboard.colours).filter(Boolean).filter(c => c !== 'FFFFFF' && file.indexOf(c) >= 0)
            .concat(file.indexOf('typeface="' + o.dashboard.font.typeface + '"') >= 0 && o.dashboard.font.typeface !== p.dashboard.font.typeface ? [o.dashboard.font.typeface] : [])
            .concat(Buffer.from(z['xl/media/image1.png']).toString('base64') === require(path.join(ROOT, o.dashboard.logo)).png ? [o.dashboard.logo] : [])), []);
    check('a list with nobody on it shows 0', /textlink="Renewals"[\s\S]*?type="TxLink">[\s\S]*?<a:t>(\d+)</.exec(dec.decode(z0['xl/drawings/drawing1.xml']))[1], '0');
}

console.log('\na small client: ' + names.length + ' sheets');
check('all eight sheets, in tab order', names, W.SHEETS.map(s => s[0]));

pipeline.brands.forEach(b => {
    const p = pipeline.profileFor(b);
    console.log('\n' + p.label + ', in ' + p.colour);
    const dash = p.dashboard && require(path.join(ROOT, 'prospect_dashboard')).forBrand(p.dashboard, require(path.join(ROOT, p.dashboard.logo)));
    check('opens on the Prospect Dashboard', !!dash, true);
    const bytes = W.toBytes(sheets, XLSX, fflate, { colour: p.colour, dashboard: dash });
    const first = dash ? 1 : 0;
    const file = path.join(OUT, b + '-prospecting.xlsx');
    fs.writeFileSync(file, bytes);

    const back = XLSX.read(bytes, { type: 'array' });
    check('the same sheets, in the same order', back.SheetNames, (dash ? [dash.sheet] : []).concat(names));
    check('every cell reads back as it was written', names.every(n => JSON.stringify(grid(back, n)) === JSON.stringify(grid(plain, n))), true);

    const z = fflate.unzipSync(bytes);
    const styles = dec.decode(z['xl/styles.xml']);
    check('the header fill is the brand colour', /<patternFill patternType="solid"><fgColor rgb="FF([0-9A-F]{6})"/.exec(styles)[1], p.colour);
    check('in white bold type', /<font><b\/><sz val="11"\/><color rgb="FFFFFFFF"\/>/.test(styles), true);
    check('wrapped and centred top to bottom', /<xf[^>]*fontId="1" fillId="2"[^>]*><alignment vertical="center" wrapText="1"\/>/.test(styles), true);

    const each = names.map((n, i) => {
        const x = dec.decode(z['xl/worksheets/sheet' + (i + 1 + first) + '.xml']);
        const head = x.slice(x.indexOf('<row r="1"'), x.indexOf('</row>'));
        const cols = [...x.matchAll(/<col [^>]*width="([\d.]+)"/g)].map(m => +m[1]);
        return {
            n, x, cols,
            headerStyled: (head.match(/<c /g) || []).length === sheets[n][0].length && (head.match(/ s="1"/g) || []).length === sheets[n][0].length,
            bodyPlain: !/<c r="[A-Z]+([2-9]|\d\d+)" s="1"/.test(x),
            frozen: /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/.test(x),
            heights: /<row r="1" ht="30" customHeight="1">/.test(x) && /<sheetFormatPr defaultRowHeight="20" customHeight="1"\/>/.test(x),
        };
    });
    check('every header cell styled, on every sheet', each.filter(e => !e.headerStyled).map(e => e.n), []);
    check('and no cell below the header', each.filter(e => !e.bodyPlain).map(e => e.n), []);
    check('the header row frozen on every sheet', each.filter(e => !e.frozen).map(e => e.n), []);
    check('a taller header and roomier rows', each.filter(e => !e.heights).map(e => e.n), []);
    check('a width for every column', each.filter(e => e.cols.length !== sheets[e.n][0].length).map(e => e.n), []);
    check('every width between 10 and 50 characters', each.filter(e => e.cols.some(w => w < 10 || w > 52)).map(e => e.n), []);
    const ap = each[0];
    check('names get more room than IDs', ap.cols[1] > ap.cols[0], true);
    check('the first tab is the one that opens', [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(i => /tabSelected="1"/.test(dec.decode(z['xl/worksheets/sheet' + i + '.xml'] || new Uint8Array()))), [1]);
    if (dash) dashboard(z, dash, back, b, p);
    else check('nothing of a dashboard in it', Object.keys(z).filter(n => /drawing|media/.test(n)), []);

    let pc = '';
    try { pc = execFileSync('node', [path.join(__dirname, 'packagecheck.js'), file], { encoding: 'utf8' }); check('packagecheck: Office opens it without a repair', true, true); }
    catch (e) { check('packagecheck: Office opens it without a repair', (e.stdout || '') + (e.stderr || ''), ''); }
});

console.log('\nwithout a colour');
let threw = '';
try { W.toBytes(sheets, XLSX, fflate, {}); } catch (e) { threw = e.message; }
check('it stops and says why', /no brand colour/.test(threw), true);

if (outAt < 0) fs.rmSync(OUT, { recursive: true, force: true });
else console.log('\nkept in ' + OUT);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
