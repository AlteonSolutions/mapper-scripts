/*
 * chartworkbook.js — does "Edit Data" find what the slide shows?
 *
 *   node test/alford/chartworkbook.js
 *
 * Every chart in a deck carries an embedded workbook, and the chart names the
 * cells in it that hold each series' name, categories and values. Edit Data
 * in PowerPoint opens that workbook and redraws the chart from those cells,
 * number formats included. The fill used to write the workbook one row per
 * series in its own order while the charts kept the template's references,
 * so Edit Data read Corporation's revenue under Foundation, blanks under
 * Estate, and General under every label - and nothing showed until someone
 * edited a figure in a delivered deck.
 *
 * This builds every deck the suite builds - hfdeck.js for Hey Fundraiser!,
 * alfordfill.js for Alford - and, chart by chart, reads each referenced cell
 * back and compares it with what the chart caches: the value, the text, and
 * the number format. It reads the files itself rather than calling the code
 * that wrote them, so the two can disagree.
 *
 * One allowance, the designer's own pattern: a hidden label series reads its
 * values from the same cells its data labels take their text from. Excel
 * reads text as 0, so a text cell under a cached 0 is right - but only where
 * a data-label range covers that cell.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const { Deck } = require(path.join(ROOT, 'alford_deck'));

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'chartworkbook-'));
const BUILDS = [
    { brand: 'Hey Fundraiser!', script: 'hfdeck.js', decks: 2 },
    { brand: 'Alford', script: 'alfordfill.js', decks: 4 },
];

let pass = 0, fail = 0;
function check(what, ok, detail) {
    if (ok) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + (detail ? '\n' + detail.replace(/^/gm, '         ') : '')); }
}

const unXml = v => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Cells of "Sheet1!$B$2:$F$2", in reading order.
function cellsOf(ref) {
    const m = /^(?:'([^']+)'|([^!]+))!(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?)$/.exec(ref);
    if (!m) return null;
    const r = m[3].replace(/\$/g, '');
    const rg = XLSX.utils.decode_range(r.includes(':') ? r : r + ':' + r);
    const out = [];
    for (let R = rg.s.r; R <= rg.e.r; R++) for (let C = rg.s.c; C <= rg.e.c; C++) {
        out.push(XLSX.utils.encode_cell({ r: R, c: C }));
    }
    return { sheet: m[1] || m[2], cells: out };
}
function points(block) {
    const pts = {};
    for (const m of block.matchAll(/<c:pt idx="(\d+)"[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>/g)) pts[m[1]] = unXml(m[2]);
    return pts;
}

// One chart: a list of problems, each a line.
function chartProblems(deck, chartPart) {
    const rels = deck.xml(chartPart.replace('charts/', 'charts/_rels/') + '.rels') || '';
    const emb = /Target="\.\.\/embeddings\/([^"]+)"/.exec(rels);
    if (!emb) return [];
    const wb = XLSX.read(deck.files['ppt/embeddings/' + emb[1]], { type: 'array', cellNF: true });
    const xml = deck.xml(chartPart);
    const problems = [];

    // The cells a data-label range covers, where text under a 0 is allowed.
    const labelCells = new Set();
    for (const m of xml.matchAll(/<c15:datalabelsRange>[\s\S]*?<c15:f>([^<]*)<\/c15:f>/g)) {
        const at = cellsOf(unXml(m[1]));
        if (at) at.cells.forEach(c => labelCells.add(at.sheet + '!' + c));
    }

    const sers = xml.match(/<(c|c15):ser>[\s\S]*?<\/\1:ser>/g) || [];
    for (const ser of sers) {
        const name = unXml((/<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(ser) || [])[1] || '?');
        const ranges = [];
        for (const tag of ['tx', 'cat', 'val', 'xVal', 'yVal', 'bubbleSize']) {
            const b = new RegExp('<c:' + tag + '>([\\s\\S]*?)</c:' + tag + '>').exec(ser);
            if (!b) continue;
            const ref = (/<c:f>([^<]*)<\/c:f>/.exec(b[1]) || /<c15:sqref>([^<]*)<\/c15:sqref>/.exec(b[1]) || [])[1];
            const num = /<c:numCache>([\s\S]*?)<\/c:numCache>/.exec(b[1]);
            const str = /<c:strCache>([\s\S]*?)<\/c:strCache>/.exec(b[1]);
            if (!ref || !(num || str)) continue;
            ranges.push({ what: tag, ref: unXml(ref), num: !!num, pts: points((num || str)[1]),
                          fmt: num ? unXml((/<c:formatCode>([^<]*)/.exec(num[1]) || [])[1] || 'General') : null });
        }
        const dl = /<c15:datalabelsRange>[\s\S]*?<c15:f>([^<]*)<\/c15:f>[\s\S]*?<c15:dlblRangeCache>([\s\S]*?)<\/c15:dlblRangeCache>/.exec(ser);
        if (dl) ranges.push({ what: 'label text', ref: unXml(dl[1]), num: false, pts: points(dl[2]), fmt: null });

        for (const r of ranges) {
            const at = cellsOf(r.ref);
            if (!at) { problems.push(`"${name}" ${r.what}: cannot read ${r.ref}`); continue; }
            const ws = wb.Sheets[at.sheet];
            if (!ws) { problems.push(`"${name}" ${r.what}: no sheet "${at.sheet}"`); continue; }
            at.cells.forEach((addr, k) => {
                const want = r.pts[k], cell = ws[addr];
                const where = `"${name}" ${r.what} ${at.sheet}!${addr}`;
                if (want === undefined) {
                    // A gap the chart shows as nothing: an empty cell, or label text.
                    if (cell && cell.v !== '' && cell.v !== null && !(cell.t === 's' && labelCells.has(at.sheet + '!' + addr))) {
                        problems.push(`${where}: chart shows nothing, cell holds ${JSON.stringify(cell.v)}`);
                    }
                    return;
                }
                if (!r.num) {
                    if (!cell || String(cell.v) !== want) problems.push(`${where}: chart shows ${JSON.stringify(want)}, cell holds ${JSON.stringify(cell ? cell.v : undefined)}`);
                    return;
                }
                const n = Number(want);
                if (cell && cell.t === 's' && n === 0 && labelCells.has(at.sheet + '!' + addr)) return;
                if (!cell || cell.t !== 'n' || Math.abs(cell.v - n) > 1e-9 * Math.max(1, Math.abs(n))) {
                    problems.push(`${where}: chart shows ${want}, cell holds ${JSON.stringify(cell ? cell.v : undefined)}`);
                    return;
                }
                const z = cell.z || 'General';
                if (z !== r.fmt) problems.push(`${where}: chart formats ${JSON.stringify(r.fmt)}, cell ${JSON.stringify(z)}`);
            });
        }
    }
    return problems;
}

for (const b of BUILDS) {
    console.log('\n' + b.brand);
    const dir = path.join(OUT, path.basename(b.script, '.js'));
    fs.mkdirSync(dir);
    const built = spawnSync('node', [path.join(__dirname, b.script), '--out', dir], { encoding: 'utf8' });
    check('the decks build', built.status === 0, (built.stdout + built.stderr).split('\n').slice(-15).join('\n'));
    const decks = fs.readdirSync(dir).filter(f => f.endsWith('.pptx')).sort();
    check('all ' + b.decks + ' of them', decks.length === b.decks, 'found: ' + decks.join(', '));
    for (const f of decks) {
        const deck = new Deck(new Uint8Array(fs.readFileSync(path.join(dir, f))));
        const seen = new Set();
        let charts = 0;
        deck.slideParts().forEach((sp, i) => {
            const rels = deck.xml('ppt/slides/_rels/' + sp.split('/').pop() + '.rels') || '';
            for (const m of rels.matchAll(/Target="\.\.\/charts\/([^"]+\.xml)"/g)) {
                const cp = 'ppt/charts/' + m[1];
                if (seen.has(cp)) continue;
                seen.add(cp);
                charts++;
                const p = chartProblems(deck, cp);
                check(`${f} slide ${i + 1} ${m[1]}`, !p.length, p.slice(0, 6).join('\n') + (p.length > 6 ? `\n... and ${p.length - 6} more` : ''));
            }
        });
        check(`${f}: has charts to check`, charts > 10, charts + ' charts');
    }
}

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
