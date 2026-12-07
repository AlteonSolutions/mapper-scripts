/*
 * alford_modeling.js — the Interactive Modeling workbook, without Excel.
 *
 * GenerateGivingCircles made this by saving a copy of the macro workbook,
 * stripping its VBA, deleting the sheets the client has no business seeing and
 * saving the rest as .xlsx. The two sheets that survive - Projections by Year
 * and Giving Targets - are live models the client types into, so they are not
 * rebuilt here: they are carried through from the template byte for byte, with
 * their formulas, formats and validation intact.
 *
 * What is rebuilt is what they read: a Setup sheet of plain values and the
 * Constituent Data table. Both are hidden in the delivered file, so neither
 * needs its formatting carried over - only its values and its column names,
 * which the formulas reach through the table.
 *
 * The macro reached the final Setup layout by deleting rows out of the
 * template's. The same layout is written directly here, and the names that
 * point into it are moved to match.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('fflate'));
    } else {
        root.AlfordModeling = factory(root.fflate);
    }
}(typeof self !== 'undefined' ? self : this, function (fflate) {

    var dec = new TextDecoder('utf-8');
    var enc = new TextEncoder();

    var MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    var RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    var XLSX_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';

    // The sheets the client gets, and the two that stay only to feed them.
    var KEEP = ['Setup', 'Constituent Data', 'Projections by Year', 'Giving Targets'];
    var HIDE = ['Setup', 'Constituent Data'];

    // Where each Setup row ends up once the rows the macro deleted are gone.
    // Template row 5 and rows 8 to 16 go; everything below closes up.
    function setupRowAfter(row) {
        if (row <= 4) return row;
        if (row === 5) return null;                 // Return Contact
        if (row === 6 || row === 7) return row - 1; // Return Email, FY Start Month
        if (row >= 8 && row <= 16) return null;     // threshold, board, spotlights, events
        return row - 10;
    }

    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                        .replace(/"/g, '&quot;');
    }
    function colLetter(n) {
        var s = '';
        while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - r - 1) / 26; }
        return s;
    }
    function isNumber(v) {
        return typeof v === 'number' ? isFinite(v)
             : (typeof v === 'string' && v !== '' && isFinite(Number(v)) && !/^0\d/.test(v));
    }

    function Book(bytes) {
        this.files = fflate.unzipSync(bytes);
        this._text = {};
    }
    Book.prototype.xml = function (part) {
        if (this._text[part] !== undefined) return this._text[part];
        if (!this.files[part]) return null;
        return (this._text[part] = dec.decode(this.files[part]));
    };
    Book.prototype.setXml = function (part, s) { this._text[part] = s; };
    Book.prototype.remove = function (part) { delete this.files[part]; delete this._text[part]; };
    Book.prototype.has = function (part) {
        return this.files[part] !== undefined || this._text[part] !== undefined;
    };

    function relsPartFor(part) {
        var i = part.lastIndexOf('/');
        return part.slice(0, i) + '/_rels' + part.slice(i) + '.rels';
    }
    function resolve(fromPart, target) {
        if (/^[a-z]+:\/\//i.test(target)) return null;
        // A part at the package root has no directory at all. Splitting '' gives
        // [''], which puts a leading slash on everything resolved from there and
        // makes every one of those targets look missing - which is how the tidy
        // pass came to delete the root relationships, the workbook's included.
        var i = fromPart.lastIndexOf('/');
        var base = i < 0 ? [] : fromPart.slice(0, i).split('/');
        target.replace(/^\//, '').split('/').forEach(function (seg) {
            if (seg === '..') base.pop();
            else if (seg !== '.') base.push(seg);
        });
        return base.join('/');
    }

    // Which sheet lives in which part, in workbook order.
    Book.prototype.sheets = function () {
        var wb = this.xml('xl/workbook.xml') || '';
        var rels = this.xml('xl/_rels/workbook.xml.rels') || '';
        var rmap = {}, m, re = /<Relationship\b[^>]*\/>/g;
        while ((m = re.exec(rels))) {
            var id = /Id="([^"]+)"/.exec(m[0]), t = /Target="([^"]+)"/.exec(m[0]);
            if (id && t) rmap[id[1]] = resolve('xl/workbook.xml', t[1]);
        }
        var out = [];
        re = /<sheet\b[^>]*\/>/g;
        while ((m = re.exec(wb))) {
            var name = /name="([^"]*)"/.exec(m[0]), rid = /r:id="([^"]+)"/.exec(m[0]);
            out.push({
                name: name ? name[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : '',
                rid: rid ? rid[1] : null,
                part: rid ? rmap[rid[1]] : null,
                xml: m[0]
            });
        }
        return out;
    };

    // ---- the pieces ---------------------------------------------------------

    // Remove every sheet but the four, and the relationships and declarations
    // that named them. The parts themselves are collected afterwards.
    Book.prototype.keepSheets = function (names) {
        var wb = this.xml('xl/workbook.xml');
        var rels = this.xml('xl/_rels/workbook.xml.rels');
        var dropped = [];
        this.sheets().forEach(function (s) {
            if (names.indexOf(s.name) >= 0) return;
            dropped.push(s);
            wb = wb.replace(s.xml, '');
            rels = rels.replace(new RegExp('<Relationship\\b[^>]*Id="' + s.rid + '"[^>]*/>'), '')
                       .replace(new RegExp('<Relationship\\b[^>]*Id="' + s.rid + '"[^>]*/>'), '');
        });
        this.setXml('xl/workbook.xml', wb);
        this.setXml('xl/_rels/workbook.xml.rels', rels);
        return dropped.map(function (s) { return s.name; });
    };

    Book.prototype.setSheetState = function (name, state) {
        var wb = this.xml('xl/workbook.xml');
        var s = this.sheets().filter(function (x) { return x.name === name; })[0];
        if (!s) return false;
        var replaced = s.xml.replace(/\s+state="[^"]*"/, '');
        replaced = state ? replaced.replace('<sheet ', '<sheet state="' + state + '" ') : replaced;
        this.setXml('xl/workbook.xml', wb.replace(s.xml, replaced));
        return true;
    };

    // Drop the VBA project and tell the package it is an ordinary workbook now.
    // A macro-enabled content type on a .xlsx is what makes Excel refuse to open
    // the file, so this is not cosmetic.
    Book.prototype.stripVba = function () {
        var self = this;
        var rels = this.xml('xl/_rels/workbook.xml.rels');
        rels = rels.replace(/<Relationship\b[^>]*vbaProject[^>]*\/>/g, '');
        this.setXml('xl/_rels/workbook.xml.rels', rels);
        ['xl/vbaProject.bin', 'xl/vbaProjectSignature.bin'].forEach(function (p) { self.remove(p); });

        // Two macro-era leftovers in the workbook itself. Excel drops both when
        // it saves a macro-free copy, and leaving them is what makes it say the
        // file "is a macro-free file, but contains macro-enabled content":
        //
        //   xlm="1" on a defined name declares it an Excel 4.0 macro name. The
        //   template carries three, all hidden and all evaluating to #NAME?,
        //   which is what made them look inert enough to leave alone.
        //
        //   functionGroups declares the macro function groups available to the
        //   workbook, and means nothing without a VBA project to supply them.
        var wbx = this.xml('xl/workbook.xml');
        wbx = wbx.replace(/<definedName\b[^>]*\bxlm="1"[^>]*>[\s\S]*?<\/definedName>/g, '')
                 .replace(/<definedName\b[^>]*\bxlm="1"[^>]*\/>/g, '')
                 .replace(/<functionGroups\b[^>]*\/>/g, '');
        this.setXml('xl/workbook.xml', wbx);

        // Only the VBA project's own Override goes. The Default for .bin is not
        // about macros at all - it is what types every printerSettings part, and
        // taking it out leaves them with no content type, which is enough for
        // Excel to call the whole file damaged.
        var ct = this.xml('[Content_Types].xml');
        ct = ct.replace(/<Override[^>]*vbaProject[^>]*\/>/g, '')
               .replace(/application\/vnd\.ms-excel\.sheet\.macroEnabled\.main\+xml/g, XLSX_CT);
        this.setXml('[Content_Types].xml', ct);

        this.setXml('xl/workbook.xml',
            this.xml('xl/workbook.xml').replace(/\s+codeName="[^"]*"/g, ''));
        return true;
    };

    // Replace a worksheet with a grid of plain values. Everything the sheet had
    // - styles, widths, print settings - goes with it, which is fine for the two
    // sheets this is used on: both are hidden, and only their values are read.
    Book.prototype.writeGrid = function (part, rows, table) {
        var width = 0;
        rows.forEach(function (r) { width = Math.max(width, r.length); });
        var ref = 'A1:' + colLetter(Math.max(width, 1)) + Math.max(rows.length, 1);

        var body = '';
        rows.forEach(function (row, ri) {
            var cells = '';
            row.forEach(function (v, ci) {
                if (v === null || v === undefined || v === '') return;
                var at = colLetter(ci + 1) + (ri + 1);
                // A table's header cell has to read as the text of its column
                // name, and several of these columns are named for a year. Left
                // as numbers, Excel sees a mismatch and offers to repair the file.
                var asText = table && ri === 0;
                if (!asText && isNumber(v)) cells += '<c r="' + at + '"><v>' + Number(v) + '</v></c>';
                else cells += '<c r="' + at + '" t="inlineStr"><is><t xml:space="preserve">'
                            + esc(v) + '</t></is></c>';
            });
            if (cells) body += '<row r="' + (ri + 1) + '">' + cells + '</row>';
        });

        var xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                + '<worksheet xmlns="' + MAIN + '" xmlns:r="' + RNS + '">'
                + '<dimension ref="' + ref + '"/>'
                + '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
                + '<sheetFormatPr defaultRowHeight="15"/>'
                + '<sheetData>' + body + '</sheetData>'
                + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
                + (table ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : '')
                + '</worksheet>';
        this.setXml(part, xml);

        var rp = relsPartFor(part);
        if (table) {
            this.setXml(rp, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + '<Relationship Id="rId1" Type="' + RNS + '/table" Target="' + table.target + '"/>'
                + '</Relationships>');
            this.setXml(table.part, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                + '<table xmlns="' + MAIN + '" id="1" name="' + esc(table.name) + '"'
                + ' displayName="' + esc(table.name) + '" ref="' + ref + '" totalsRowShown="0">'
                + '<autoFilter ref="' + ref + '"/>'
                + '<tableColumns count="' + rows[0].length + '">'
                + rows[0].map(function (c, i) {
                    return '<tableColumn id="' + (i + 1) + '" name="' + esc(c) + '"/>';
                }).join('')
                + '</tableColumns>'
                + '<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0"'
                + ' showRowStripes="1" showColumnStripes="0"/>'
                + '</table>');
        } else {
            this.remove(rp);
        }
        return ref;
    };

    // Drop the results cached beside each formula on a sheet.
    //
    // The template's caches were computed with no client loaded, so they read
    // #VALUE! or, worse, a half-finished string like "Actual FY" where the year
    // should be. Excel recomputes on load once fullCalcOnLoad is set, but a
    // reader that trusts a cached string will show that string, and a plausible
    // wrong label is harder to notice than an error. Removing the cache leaves
    // nothing to trust.
    Book.prototype.clearCachedValues = function (part) {
        var xml = this.xml(part);
        if (xml === null) return 0;
        var cleared = 0;
        // An empty cell writes itself closed, so it has to be matched on its own
        // or it swallows the next real cell and the edit lands on the wrong one.
        xml = xml.replace(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g, function (cell) {
            if (cell.indexOf('<f') < 0) return cell;
            var out = cell.replace(/<v>[\s\S]*?<\/v>/, '');
            if (out === cell) return cell;
            cleared++;
            // the cached type described the cached value, which has gone
            return out.replace(/(<c\b[^>]*?)\st="(?:e|str|s|b)"/, '$1');
        });
        this.setXml(part, xml);
        return cleared;
    };

    // Point each defined name at where its cell now is, or at #REF! when the
    // sheet it lived on is gone - which is what Excel itself left behind.
    Book.prototype.remapNames = function (keptSheets) {
        var wb = this.xml('xl/workbook.xml');
        var changed = 0;
        wb = wb.replace(/<definedName\b[^>]*>([\s\S]*?)<\/definedName>/g, function (whole, body) {
            var sheet = /^'?([^'!]+)'?!/.exec(body);
            var name = sheet ? sheet[1] : null;
            if (name && keptSheets.indexOf(name) < 0) { changed++; return whole.replace(body, '#REF!'); }
            if (name !== 'Setup') return whole;
            var moved = body.replace(/\$([A-Z]+)\$(\d+)/g, function (ref, col, row) {
                var to = setupRowAfter(Number(row));
                return to === null ? '#REF!' : '$' + col + '$' + to;
            });
            if (moved === body) return whole;
            changed++;
            return whole.replace(body, moved.indexOf('#REF!') >= 0 ? 'Setup!#REF!' : moved);
        });
        this.setXml('xl/workbook.xml', wb);
        return changed;
    };

    // The sheet and range names Excel shows under File, Properties. They are
    // listed independently of the workbook itself, so a copy that has had sheets
    // deleted still advertises them - and here that means handing the client a
    // list of the internals they were deleted to hide: Gift Data, For PPT and
    // the rest. Excel rewrites this on save; nothing else does.
    Book.prototype.describeParts = function (sheetNames, rangeNames) {
        var app = this.xml('docProps/app.xml');
        if (app === null) return false;
        var esc = function (s) {
            return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        };
        var all = sheetNames.concat(rangeNames);
        app = app.replace(/<HeadingPairs>[\s\S]*?<\/HeadingPairs>/,
            '<HeadingPairs><vt:vector size="4" baseType="variant">'
            + '<vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant>'
            + '<vt:variant><vt:i4>' + sheetNames.length + '</vt:i4></vt:variant>'
            + '<vt:variant><vt:lpstr>Named Ranges</vt:lpstr></vt:variant>'
            + '<vt:variant><vt:i4>' + rangeNames.length + '</vt:i4></vt:variant>'
            + '</vt:vector></HeadingPairs>');
        app = app.replace(/<TitlesOfParts>[\s\S]*?<\/TitlesOfParts>/,
            '<TitlesOfParts><vt:vector size="' + all.length + '" baseType="lpstr">'
            + all.map(function (n) { return '<vt:lpstr>' + esc(n) + '</vt:lpstr>'; }).join('')
            + '</vt:vector></TitlesOfParts>');
        this.setXml('docProps/app.xml', app);
        return true;
    };

    // Office refuses a package that points at parts which are not there;
    // LibreOffice opens it regardless, which is why a dangling calcChain
    // relationship survived a run of rendered comparisons. Run before every
    // save rather than trusted to each edit cleaning up after itself.
    Book.prototype.tidyPackage = function () {
        var self = this, all = {}, fixed = 0;
        Object.keys(this.files).forEach(function (p) { all[p] = true; });
        Object.keys(this._text).forEach(function (p) { all[p] = true; });

        Object.keys(all).forEach(function (p) {
            if (!/(^|\/)_rels\/[^/]*\.rels$/.test(p)) return;
            var owner = p.replace(/_rels\//, '').replace(/\.rels$/, '');
            var isRoot = p === '_rels/.rels';
            if (!isRoot && !all[owner]) { self.remove(p); fixed++; return; }
            var rels = self.xml(p), before = rels;
            rels = rels.replace(/<Relationship\b[^>]*\/>/g, function (one) {
                if (/TargetMode="External"/.test(one)) return one;
                var t = /Target="([^"]+)"/.exec(one);
                if (!t) return one;
                var abs = isRoot ? t[1].replace(/^\//, '') : resolve(owner, t[1]);
                return (abs && !all[abs]) ? '' : one;
            });
            if (rels !== before) { self.setXml(p, rels); fixed++; }
        });

        var ct = this.xml('[Content_Types].xml');
        if (ct) {
            var tidy = ct.replace(/<Override\b[^>]*\/>/g, function (one) {
                var n = /PartName="([^"]+)"/.exec(one);
                return (n && !all[n[1].replace(/^\//, '')]) ? '' : one;
            });
            if (tidy !== ct) { this.setXml('[Content_Types].xml', tidy); fixed++; }
        }
        return fixed;
    };

    // Everything the package can still reach from its root. Anything else - the
    // comments, drawings and settings that belonged to deleted sheets - is gone.
    Book.prototype.collectGarbage = function () {
        var self = this, live = {};
        function walk(part) {
            if (live[part]) return;
            live[part] = true;
            var rp = relsPartFor(part);
            var rels = self.xml(rp);
            if (rels === null) return;
            live[rp] = true;
            var m, re = /<Relationship\b[^>]*\/>/g;
            while ((m = re.exec(rels))) {
                if (/TargetMode="External"/.test(m[0])) continue;
                var t = /Target="([^"]+)"/.exec(m[0]);
                if (!t) continue;
                var abs = resolve(part, t[1]);
                if (abs && self.has(abs)) walk(abs);
            }
        }
        live['[Content_Types].xml'] = true;
        live['_rels/.rels'] = true;
        // The package's own relationships live at _rels/.rels but describe the
        // root, so their targets resolve from there, not from inside _rels.
        var root = this.xml('_rels/.rels') || '';
        var m, re = /Target="([^"]+)"/g;
        while ((m = re.exec(root))) {
            var abs = m[1].replace(/^\//, '');
            if (abs && this.has(abs)) walk(abs);
        }

        var dropped = [];
        Object.keys(this.files).concat(Object.keys(this._text)).forEach(function (p) {
            if (live[p] || dropped.indexOf(p) >= 0) return;
            dropped.push(p);
            self.remove(p);
        });

        var ct = this.xml('[Content_Types].xml');
        dropped.forEach(function (p) {
            ct = ct.replace(new RegExp('<Override[^>]*PartName="/' + p.replace(/[/.]/g, '\\$&') + '"[^>]*/>'), '');
        });
        this.setXml('[Content_Types].xml', ct);
        return dropped;
    };

    Book.prototype.save = function () {
        this.tidyPackage();
        var files = {};
        for (var k in this.files) files[k] = this.files[k];
        for (var p in this._text) files[p] = enc.encode(this._text[p]);
        return fflate.zipSync(files, { level: 6 });
    };

    // ---- putting it together ------------------------------------------------
    // bytes  the macro workbook every Alford project starts from
    // values alford_ppt_compute output, for the Setup sheet
    // cons   the Constituent Data table, { columns, rows }
    function build(bytes, values, cons) {
        var book = new Book(bytes);

        var kept = KEEP.filter(function (n) {
            return book.sheets().some(function (s) { return s.name === n; });
        });
        book.keepSheets(kept);
        book.stripVba();

        var parts = {};
        book.sheets().forEach(function (s) { parts[s.name] = s.part; });

        // Setup, in the shape the macro's row deletions left behind.
        var setup = [];
        function put(row, label, value) { setup[row - 1] = ['', label, value]; }
        for (var i = 0; i < 13; i++) setup[i] = [''];
        setup[1] = ['', values.ClientName || ''];
        setup[3] = ['', 'Settings'];
        put(5, 'Return Email', values.ReturnEmail || '');
        put(6, 'Fiscal Year Start Month', values.FYMonthRange ? values.FYMonthRange.split(' - ')[0] : '');
        put(8, 'Start Month', values.FYStartMonthNumber || '');
        put(9, 'Current FY', values.CurrentFY || '');
        put(10, 'Analytics Start Year', values.StartYear);
        put(11, 'Analytics End Year', values.EndYear);
        put(12, 'Analytics Data Years', values.DataYears);
        put(13, 'Oldest Year', values.OldestYear === undefined ? values.StartYear : values.OldestYear);
        if (parts['Setup']) book.writeGrid(parts['Setup'], setup, null);

        // Constituent Data, as the table the two models read through.
        if (parts['Constituent Data']) {
            var cols = (cons.columns || []).slice();
            while (cols.length && String(cols[cols.length - 1]).trim() === '') cols.pop();
            var grid = [cols].concat((cons.rows || []).map(function (r) { return r.slice(0, cols.length); }));
            book.writeGrid(parts['Constituent Data'], grid, {
                name: 'ConstituentData',
                part: 'xl/tables/table1.xml',
                target: '../tables/table1.xml'
            });
        }

        book.remapNames(kept);
        HIDE.forEach(function (n) { book.setSheetState(n, 'veryHidden'); });

        var cleared = 0;
        ['Projections by Year', 'Giving Targets'].forEach(function (n) {
            if (parts[n]) cleared += book.clearCachedValues(parts[n]);
        });

        // The cached results belong to a workbook that no longer exists, so the
        // chain that lists them has to go and Excel has to work them out again.
        // Rich values are declared workbook-wide but used by one cell on one
        // sheet - "For PPT", which is deleted. Excel drops the declaration and
        // its three parts when nothing is left referencing them, so this does
        // too rather than leave metadata pointing into nothing.
        (function () {
            var usesRich = false;
            book.sheets().forEach(function (sh) {
                var x = sh.part && book.xml(sh.part);
                if (x && /\bvm="\d+"/.test(x)) usesRich = true;
            });
            if (usesRich) return;
            ['xl/richData/rdrichvalue.xml', 'xl/richData/rdrichvaluestructure.xml',
             'xl/richData/rdRichValueTypes.xml'].forEach(function (p) { book.remove(p); });
            var md = book.xml('xl/metadata.xml');
            if (md === null) return;
            md = md.replace(/<metadataType\b[^>]*name="XLRICHVALUE"[^>]*\/>/g, '')
                   .replace(/<valueMetadata\b[\s\S]*?<\/valueMetadata>/g, '')
                   .replace(/<futureMetadata\b[^>]*name="XLRICHVALUE"[\s\S]*?<\/futureMetadata>/g, '');
            var n = (md.match(/<metadataType\b/g) || []).length;
            md = md.replace(/<metadataTypes count="\d+">/, '<metadataTypes count="' + n + '">');
            book.setXml('xl/metadata.xml', md);
        })();

        // Only what the client can see, and only the names that still resolve.
        (function () {
            var visible = book.sheets()
                .filter(function (s) { return !/state="(veryHidden|hidden)"/.test(s.xml); })
                .map(function (s) { return s.name; });
            var wb = book.xml('xl/workbook.xml'), names = [];
            (wb.match(/<definedName\b[^>]*>[\s\S]*?<\/definedName>/g) || []).forEach(function (d) {
                if (/#REF!/.test(d) || /name="_xl/.test(d)) return;
                var n = /name="([^"]+)"/.exec(d);
                if (n) names.push(n[1]);
            });
            book.describeParts(visible, names);
        })();

        book.remove('xl/calcChain.xml');
        var wb = book.xml('xl/workbook.xml');
        if (/<calcPr\b/.test(wb)) {
            wb = wb.replace(/<calcPr\b([^>]*)\/>/, function (w, attrs) {
                return '<calcPr' + attrs.replace(/\s*fullCalcOnLoad="[^"]*"/, '') + ' fullCalcOnLoad="1"/>';
            });
        } else {
            wb = wb.replace('</workbook>', '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
        }
        book.setXml('xl/workbook.xml', wb);

        var dropped = book.collectGarbage();
        return { bytes: book.save(), sheets: kept, droppedParts: dropped.length, clearedCaches: cleared };
    }

    return { build: build, Book: Book, _setupRowAfter: setupRowAfter };
}));
