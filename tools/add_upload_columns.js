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
 * The two columns:
 *
 *   Lifetime Giving       a donor's giving across the client's whole database,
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
 */
'use strict';

const fs = require('fs');
const fflate = require('fflate');

const FILE = process.argv[2];
if (!FILE) {
    console.error('usage: node tools/add_upload_columns.js <Analytics-Data-Upload-Template.xlsx>');
    process.exit(2);
}

const NEW_HEADERS = ['Lifetime Giving', 'Relationship Manager'];
const NEW_NOTES = [
    "g) Optional: Copy and paste each constituent's lifetime giving total into Column K",
    '- Lifetime giving may reach back further than the gifts in this file; if it is left blank the gifts here are used',
    "h) Optional: Enter the Relationship Manager's name in Column L for any constituent in a portfolio",
    '- Leave it blank for constituents who are not in a portfolio. You will be asked which managers are still current',
];

const zip = fflate.unzipSync(new Uint8Array(fs.readFileSync(FILE)));
const dec = new TextDecoder('utf-8');
const enc = new TextEncoder();
const text = p => dec.decode(zip[p]);
const put = (p, s) => { zip[p] = enc.encode(s); };

let ss = text('xl/sharedStrings.xml');
if (NEW_HEADERS.every(h => ss.includes('<t>' + h + '</t>'))) {
    console.log('already done - the template has both columns');
    process.exit(0);
}

// 1. the strings. Their indices are the count before each is appended.
const before = Number(/uniqueCount="(\d+)"/.exec(ss)[1]);
const added = NEW_HEADERS.concat(NEW_NOTES);
const index = {};
added.forEach((t, i) => { index[t] = before + i; });
ss = ss.replace('</sst>', added.map(t => '<si><t>' + esc(t) + '</t></si>').join('') + '</sst>');
ss = ss.replace(/count="(\d+)"/, (m, n) => 'count="' + (Number(n) + added.length) + '"')
       .replace(/uniqueCount="(\d+)"/, () => 'uniqueCount="' + (before + added.length) + '"');
put('xl/sharedStrings.xml', ss);

// 2. the two header cells on Constituent Data. The last column carries a style
//    of its own - the right-hand edge of the banner - so it moves to the new
//    last column rather than being left in the middle of the row.
let sheet = text('xl/worksheets/sheet3.xml');
const last = /<c r="J1" s="(\d+)"/.exec(sheet);
if (!last) { console.error('Constituent Data: no J1 header to work from'); process.exit(1); }
const edge = last[1];
const mid = /<c r="I1" s="(\d+)"/.test(sheet) ? /<c r="H1" s="(\d+)"/.exec(sheet)[1] : edge;
sheet = sheet
    .replace('<c r="J1" s="' + edge + '"', '<c r="J1" s="' + mid + '"')
    .replace('</row>',
        '<c r="K1" s="' + mid + '" t="s"><v>' + index[NEW_HEADERS[0]] + '</v></c>'
      + '<c r="L1" s="' + edge + '" t="s"><v>' + index[NEW_HEADERS[1]] + '</v></c></row>')
    .replace('<dimension ref="A1:J1"/>', '<dimension ref="A1:L1"/>')
    .replace('<row r="1" spans="1:10"', '<row r="1" spans="1:12"');
put('xl/worksheets/sheet3.xml', sheet);

// 3. the instructions, continuing the Constituent Data list. A heading row and
//    a note row have different styles; the new lines reuse whichever fits.
let notes = text('xl/worksheets/sheet1.xml');
const head = /<row r="23"[^>]*><c r="B23" s="(\d+)"/.exec(notes);
const note = /<row r="22"[^>]*><c r="B22" s="(\d+)"/.exec(notes);
if (!head || !note) { console.error('Instructions: rows 22 and 23 are not where they were'); process.exit(1); }
const style = [head[1], note[1], head[1], note[1]];
let rows = '';
NEW_NOTES.forEach((t, i) => {
    const r = 24 + i;
    rows += '<row r="' + r + '" spans="2:2" ht="18.75" x14ac:dyDescent="0.3">'
          + '<c r="B' + r + '" s="' + style[i] + '" t="s"><v>' + index[t] + '</v></c></row>';
});
notes = notes.replace('</sheetData>', rows + '</sheetData>')
             .replace('<dimension ref="B2:B23"/>', '<dimension ref="B2:B' + (23 + NEW_NOTES.length) + '"/>');
put('xl/worksheets/sheet1.xml', notes);

fs.writeFileSync(FILE, Buffer.from(fflate.zipSync(zip, { level: 6 })));
console.log('added ' + NEW_HEADERS.join(' and ') + ', and ' + NEW_NOTES.length + ' instruction lines');

function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
