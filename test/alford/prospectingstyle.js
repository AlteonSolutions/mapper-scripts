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
 *   - a run with no brand colour stops rather than handing over a plain file.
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
    .forEach(k => { result[k] = { columns: ['Constituent ID', 'Constituent Name'], rows: ppl.slice(0, 12) }; });
result.decreasedGivingDonors = { columns: ['Constituent ID', 'Constituent Name', '2024 Giving', '2025 Giving', 'Loss'],
                                 rows: ppl.slice(0, 9).map((p, i) => p.concat([125000 + i, 1000, 124000 + i])) };
result.consecutiveGivingDonors = { columns: ['Constituent ID', 'Constituent Name', '2021 Giving', '2022 Giving', '2023 Giving', '2024 Giving', '2025 Giving'],
                                   rows: ppl.slice(0, 15).map(p => p.concat([100, 250.5, 300, 1200, 50])) };
const sheets = W.prospecting(result);
const names = Object.keys(sheets);
const plain = XLSX.read(XLSX.write(W.toWorkbook(sheets, XLSX), { type: 'array', bookType: 'xlsx' }), { type: 'array' });
const grid = (wb, n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null, raw: true });
const dec = new TextDecoder();

console.log('\na small client: ' + names.length + ' sheets');
check('all eight sheets, in tab order', names, W.SHEETS.map(s => s[0]));

pipeline.brands.forEach(b => {
    const p = pipeline.profileFor(b);
    console.log('\n' + p.label + ', in ' + p.colour);
    const bytes = W.toBytes(sheets, XLSX, fflate, { colour: p.colour });
    const file = path.join(OUT, b + '-prospecting.xlsx');
    fs.writeFileSync(file, bytes);

    const back = XLSX.read(bytes, { type: 'array' });
    check('the same sheets, in the same order', back.SheetNames, names);
    check('every cell reads back as it was written', names.every(n => JSON.stringify(grid(back, n)) === JSON.stringify(grid(plain, n))), true);

    const z = fflate.unzipSync(bytes);
    const styles = dec.decode(z['xl/styles.xml']);
    check('the header fill is the brand colour', /<patternFill patternType="solid"><fgColor rgb="FF([0-9A-F]{6})"/.exec(styles)[1], p.colour);
    check('in white bold type', /<font><b\/><sz val="11"\/><color rgb="FFFFFFFF"\/>/.test(styles), true);
    check('wrapped and centred top to bottom', /<xf[^>]*fontId="1" fillId="2"[^>]*><alignment vertical="center" wrapText="1"\/>/.test(styles), true);

    const each = names.map((n, i) => {
        const x = dec.decode(z['xl/worksheets/sheet' + (i + 1) + '.xml']);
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
    check('the first tab is the one that opens', /tabSelected="1"/.test(each[0].x) && !each.slice(1).some(e => /tabSelected/.test(e.x)), true);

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
