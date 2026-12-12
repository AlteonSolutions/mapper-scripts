/*
 * add_upload_columns.js — the one-off edit that adds Lifetime Giving and
 * Relationship Manager to the Analytics upload template.
 *
 *   node tools/add_upload_columns.js templates/Analytics-Data-Upload-Template.xlsx
 *
 * Why a script rather than opening it in Excel: the template's header row is
 * styled, and SheetJS's free build reads styles but does not write them, so a
 * read-modify-write through it would hand every client a workbook whose header
 * had lost its formatting. This edits the sheet XML in place and leaves
 * everything it does not name alone.
 *
 * Idempotent: run twice and the second run reports there is nothing to do.
 *
 * The two columns go in beside the other facts about a donor, straight after
 * First Gift Date, rather than out past the address:
 *
 *   Lifetime Giving       a donor's giving over the client's whole database,
 *                         which can reach back further than the analysis
 *                         window. Blank falls back to the total of the gifts
 *                         in this file, so a client who cannot export it loses
 *                         nothing they had before.
 *   Relationship Manager  the name of whoever carries the donor, which does
 *                         two jobs at once: a name means the donor is in a
 *                         portfolio, and the distinct names are the count of
 *                         managers. The mapper asks which of those names are
 *                         still current and clears the rest. A column left
 *                         entirely blank is how the deck knows the client does
 *                         not track portfolios at all, which is the designer's
 *                         own rule for dropping the last two Beyond the Totals
 *                         metrics.
 *
 * Inserting rather than appending means every column from Board Member?
 * rightwards moves two to the right, so the instructions are rewritten with
 * the letters they now have - and the Constituent Data list, which has had two
 * steps called "d)" for as long as anyone can remember, is lettered straight
 * through while we are in there.
 *
 * The column-shifting helpers are exported, because the same move has to be
 * made to a client's own file when one is being prepared by hand.
 */
'use strict';

const fs = require('fs');
const fflate = require('fflate');

// ---- column arithmetic --------------------------------------------------
function colToNum(letters) {
    let n = 0;
    for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n;
}
function numToCol(n) {
    let s = '';
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - r - 1) / 26; }
    return s;
}

/*
 * Move every column at or after `from` right by `by`, in one worksheet's XML.
 *
 * Cell references, the <cols> widths, the dimension, an autofilter and any
 * data validation all carry a column in them, and a sheet whose validation
 * still points at the old column puts the Board Member? dropdown on somebody's
 * address. Cells are rewritten right to left, or a cell moving E -> G lands on
 * a G that has not moved yet.
 */
function shiftColumns(xml, from, by) {
    // cells: <c r="E2" ...>
    xml = xml.replace(/ r="([A-Z]+)(\d+)"/g, (m, col, row) => {
        const n = colToNum(col);
        return n < from ? m : ' r="' + numToCol(n + by) + row + '"';
    });
    // widths: <col min="5" max="8" .../>
    xml = xml.replace(/<col ([^>]*)\/>/g, (m, attrs) => {
        return '<col ' + attrs.replace(/\b(min|max)="(\d+)"/g, (a, k, v) => {
            const n = Number(v);
            return k + '="' + (n < from ? n : n + by) + '"';
        }) + '/>';
    });
    // ranges: dimension, autoFilter, sqref, and anything else written A1:J7078
    const range = (r) => r.replace(/([A-Z]+)(\d+)/g, (m, col, row) => {
        const n = colToNum(col);
        return (n < from ? col : numToCol(n + by)) + row;
    });
    xml = xml.replace(/(<dimension ref=")([^"]+)(")/, (m, a, r, b) => a + range(r) + b);
    xml = xml.replace(/(<autoFilter[^>]*\bref=")([^"]+)(")/, (m, a, r, b) => a + range(r) + b);
    xml = xml.replace(/(\bsqref=")([^"]+)(")/g, (m, a, r, b) => a + range(r) + b);
    // row spans: spans="1:9"
    xml = xml.replace(/ spans="(\d+):(\d+)"/g, (m, lo, hi) =>
        ' spans="' + lo + ':' + (Number(hi) < from ? hi : Number(hi) + by) + '"');
    return xml;
}

// Widen the dimension, the autofilter and every row's spans to `last`, for
// columns that have just been written into empty space.
function widenTo(xml, last) {
    const grow = (r) => r.replace(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/, (m, c1, r1, c2, r2) =>
        c1 + r1 + ':' + (colToNum(c2) < last ? numToCol(last) : c2) + r2);
    xml = xml.replace(/(<dimension ref=")([^"]+)(")/, (m, a, r, b) => a + grow(r) + b);
    xml = xml.replace(/(<autoFilter[^>]*\bref=")([^"]+)(")/, (m, a, r, b) => a + grow(r) + b);
    return xml.replace(/ spans="(\d+):(\d+)"/g, (m, lo, hi) =>
        ' spans="' + lo + ':' + Math.max(Number(hi), last) + '"');
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inlineCell = (ref, style, text) =>
    '<c r="' + ref + '"' + (style ? ' s="' + style + '"' : '') + ' t="inlineStr"><is><t>' + esc(text) + '</t></is></c>';
const numberCell = (ref, style, value) =>
    '<c r="' + ref + '"' + (style ? ' s="' + style + '"' : '') + '><v>' + value + '</v></c>';

// Put cells into a row in column order, so the file stays readable and Excel
// does not have to sort them.
function insertCells(rowXml, cells) {
    const all = (rowXml.match(/<c r="[A-Z]+\d+"(?:[^>]*\/>|[^>]*>[\s\S]*?<\/c>)/g) || []).concat(cells);
    all.sort((a, b) => {
        const ca = colToNum(/r="([A-Z]+)/.exec(a)[1]), cb = colToNum(/r="([A-Z]+)/.exec(b)[1]);
        return ca - cb;
    });
    const open = /^<row[^>]*>/.exec(rowXml)[0];
    return open + all.join('') + '</row>';
}

module.exports = { colToNum, numToCol, shiftColumns, widenTo, inlineCell, numberCell, insertCells };

// ---- the template -------------------------------------------------------
const NEW_HEADERS = ['Lifetime Giving', 'Relationship Manager'];
const AFTER = 'First Gift Date';

// The Constituent Data half of the Instructions sheet, rewritten whole. The
// column letters move, so patching the two or three lines that name one would
// leave the rest disagreeing with the sheet beside it.
const CONSTITUENT_STEPS = [
    ['head', '3.) Constituent Data Sheet:'],
    ['item', "a) Copy and paste all Constituent/Donor ID's into Column A"],
    ['item', 'b) Copy and paste all Constituent Names into Column B'],
    ['item', 'c) Copy and paste all Constituent Types into Column C'],
    ['item', 'd) Copy and paste all First Gift Dates into Column D'],
    ['note', "- It's OK if a First Gift Date is outside of the data pull range i.e. 20 years ago"],
    ['note', "- It's OK if a First Gift Date is missing"],
    ['item', "e) Optional: Copy and paste each constituent's lifetime giving total into Column E"],
    ['note', '- Lifetime giving may reach back further than the gifts in this file; if it is left blank the gifts here are used'],
    ['item', "f) Optional: Enter the Relationship Manager's name in Column F for any constituent in a portfolio"],
    ['note', '- Leave it blank for constituents who are not in a portfolio. You will be asked which managers are still current'],
    ['item', "g) Enter 'Yes' in Column G for all Board Members"],
    ['item', 'h) Copy and paste all Constituent Addresses into Columns H through K'],
    ['note', "- It's OK if an address is missing"],
    ['item', "i) Optional: Enter 'Yes' in Column L for any deceased constituents"],
];

if (require.main === module) main();

function main() {
    const FILE = process.argv[2];
    if (!FILE) {
        console.error('usage: node tools/add_upload_columns.js <Analytics-Data-Upload-Template.xlsx>');
        process.exit(2);
    }

    const zip = fflate.unzipSync(new Uint8Array(fs.readFileSync(FILE)));
    const dec = new TextDecoder('utf-8'), enc = new TextEncoder();
    const text = p => dec.decode(zip[p]);
    const put = (p, s) => { zip[p] = enc.encode(s); };

    let sheet = text('xl/worksheets/sheet3.xml');          // Constituent Data
    let ss = text('xl/sharedStrings.xml');
    const strings = [...ss.matchAll(/<si>(?:<t[^>]*>([^<]*)<\/t>|[\s\S]*?)<\/si>/g)].map(m => m[1] === undefined ? '' : m[1]);

    // A header is a shared string in the file as it ships and an inline one in
    // a file this script has already touched. Reading only the first kind made
    // a second run look like a first, and shift every column twice.
    const named = [...sheet.matchAll(/<c r="([A-Z]+)1"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)].map(m => {
        const body = m[2] || '';
        const inline = /<t[^>]*>([^<]*)<\/t>/.exec(body);
        const shared = /^<v>(\d+)<\/v>$/.exec(body);
        return {
            col: m[1],
            text: inline ? inline[1] : (shared ? (strings[Number(shared[1])] || '') : ''),
        };
    });
    if (named.some(h => NEW_HEADERS.indexOf(h.text) >= 0)) {
        const where = named.filter(h => NEW_HEADERS.indexOf(h.text) >= 0).map(h => h.text + ' in ' + h.col);
        console.log('already done - ' + where.join(', '));
        process.exit(0);
    }
    const anchor = named.find(h => h.text === AFTER);
    if (!anchor) { console.error('no "' + AFTER + '" header to insert after'); process.exit(1); }
    const at = colToNum(anchor.col) + 1;

    // 1. everything from here rightwards moves two over.
    sheet = shiftColumns(sheet, at, NEW_HEADERS.length);

    // 2. the two new header cells, in the style the cell they displaced had -
    //    a middle-of-the-banner style, not the end-cap on column A.
    const after = numToCol(at + NEW_HEADERS.length);
    const style = (new RegExp('<c r="' + after + '1" s="(\\d+)"').exec(sheet) || [, ''])[1];
    sheet = sheet.replace(/<row r="1"[^>]*>[\s\S]*?<\/row>/, row => insertCells(row,
        NEW_HEADERS.map((h, i) => inlineCell(numToCol(at + i) + '1', style, h))));
    // ...and a width, or they come out at the default while everything around
    //    them is twenty characters wide.
    sheet = sheet.replace('</cols>', '<col min="' + at + '" max="' + (at + NEW_HEADERS.length - 1)
        + '" width="20" style="2" customWidth="1"/></cols>');
    sheet = widenTo(sheet, colToNum(named[named.length - 1].col) + NEW_HEADERS.length);
    put('xl/worksheets/sheet3.xml', sheet);

    // 3. the instructions, rewritten from "3.) Constituent Data Sheet:" down.
    let notes = text('xl/worksheets/sheet1.xml');
    const headRow = /<row r="(\d+)"[^>]*><c r="B\d+" s="(\d+)" t="s"><v>(\d+)<\/v><\/c><\/row>/g;
    let firstRow = null, itemStyle = null, noteStyle = null;
    for (const m of notes.matchAll(headRow)) {
        const t = strings[Number(m[3])] || '';
        if (/^3\.\)/.test(t)) firstRow = Number(m[1]);
        if (firstRow !== null && /^- /.test(t) && noteStyle === null) noteStyle = m[2];
        if (firstRow !== null && !/^- /.test(t) && Number(m[1]) > firstRow && itemStyle === null) itemStyle = m[2];
    }
    if (firstRow === null) { console.error('no "3.) Constituent Data Sheet:" row in the instructions'); process.exit(1); }

    // Append the new strings; their indices are the count before each is added.
    const base = Number(/uniqueCount="(\d+)"/.exec(ss)[1]);
    const added = CONSTITUENT_STEPS.map(s => s[1]);
    ss = ss.replace('</sst>', added.map(t => '<si><t xml:space="preserve">' + esc(t) + '</t></si>').join('') + '</sst>');
    ss = ss.replace(/count="(\d+)"/, (m, n) => 'count="' + (Number(n) + added.length) + '"')
           .replace(/uniqueCount="(\d+)"/, () => 'uniqueCount="' + (base + added.length) + '"');
    put('xl/sharedStrings.xml', ss);

    // Drop every row from the heading down, and lay the new block out in its place.
    notes = notes.replace(/<row r="(\d+)"[\s\S]*?<\/row>/g, (row, n) =>
        Number(n) >= firstRow ? '' : row);
    const rows = CONSTITUENT_STEPS.map((step, i) => {
        const r = firstRow + i;
        const s = step[0] === 'note' ? noteStyle : itemStyle;
        return '<row r="' + r + '" spans="2:2" ht="18.75" x14ac:dyDescent="0.3">'
             + '<c r="B' + r + '" s="' + s + '" t="s"><v>' + (base + i) + '</v></c></row>';
    }).join('');
    notes = notes.replace('</sheetData>', rows + '</sheetData>')
                 .replace(/(<dimension ref="B2:B)(\d+)(")/,
                          (m, a, n, b) => a + (firstRow + CONSTITUENT_STEPS.length - 1) + b);
    put('xl/worksheets/sheet1.xml', notes);

    fs.writeFileSync(FILE, Buffer.from(fflate.zipSync(zip, { level: 6 })));
    console.log(NEW_HEADERS.join(' and ') + ' inserted at ' + numToCol(at) + ' and ' + numToCol(at + 1)
        + ', and the Constituent Data instructions rewritten (' + CONSTITUENT_STEPS.length + ' lines)');
}
