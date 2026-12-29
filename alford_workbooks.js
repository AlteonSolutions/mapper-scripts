/*
 * alford_workbooks.js — the prospecting workbook that ships beside the deck.
 *
 * CreateProspectingFile copied eight sheets out of the macro workbook. Those
 * sheets were formulas over Constituent Data, and computeAnalytics already
 * computes the same eight and puts them in the workbook the mapper uploads.
 * So there is nothing to derive here: the sheets exist, and what is left is to
 * put the right eight in the right order in a file of their own.
 *
 * (An earlier version of this file rederived them from Constituent Data. It
 * matched, which is how the duplication went unnoticed for a commit - the
 * upload and the delivered workbook agree sheet for sheet, so the second
 * derivation was only ever confirming the first.)
 *
 * The two donor sheets computeAnalytics also builds, All Donors and Major
 * Donors, are not in this file: they feed the donor maps, not prospecting.
 *
 * Every cloud deck brand's file opens on the Prospect Dashboard, a count of
 * each list that opens the list: one design (prospect_dashboard.js) in the
 * brand's colours and logo, from its profile's `dashboard`. Hey Fundraiser!
 * calls the file its Money Map. Called with no dashboard, this writes the
 * eight lists and nothing else.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AlfordWorkbooks = factory();
}(typeof self !== 'undefined' ? self : this, function () {

    // The order CreateProspectingFile copied them in, which is the order the
    // client sees the tabs.
    var SHEETS = [
        ['All Prospects', 'allProspects'],
        ['Renewals', 'renewals'],
        ['Major Gift Prospects', 'majorGiftProspects'],
        ['Lapsed Major Donors', 'lapsedMajorDonors'],
        ['Mid-Level Giving Prospects', 'midLevelProspects'],
        ['Planned Giving Prospects', 'plannedGivingProspects'],
        ['Decreased Giving Donors', 'decreasedGivingDonors'],
        ['Consecutive Giving Donors', 'consecutiveGivingDonors']
    ];

    // result: what computeAnalytics returns.
    // Returns { "<sheet name>": [[header...], [row...], ...] }, in tab order.
    function prospecting(result) {
        var out = {};
        SHEETS.forEach(function (s) {
            var t = result[s[1]];
            if (!t) return;
            out[s[0]] = [(t.columns || []).slice()].concat((t.rows || []).map(function (r) { return r.slice(); }));
        });
        return out;
    }

    // Writes the sheets to a workbook. Needs a writer: the SheetJS already
    // loaded for the upload in the browser, or the xlsx package in Node.
    function toWorkbook(sheets, XLSX) {
        var wb = XLSX.utils.book_new();
        Object.keys(sheets).forEach(function (name) {
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets[name]), name);
        });
        return wb;
    }

    // The file the client is handed: the same sheets, made readable. A
    // header row in the brand's colour, white and bold, frozen so it stays
    // put while scrolling; columns as wide as what is in them; rows with room
    // to breathe. Every cloud deck brand gets this, in its own colour - the
    // colour comes from its profile.
    //
    // SheetJS's free build writes widths and heights but not fills or fonts,
    // so it writes the workbook and the styling is laid on after: a
    // stylesheet of our own, and three small edits to each sheet. Each edit
    // checks the text it replaces is there, so a SheetJS upgrade that writes
    // something different stops the build instead of shipping a plain file.
    //
    // opts.colour: the header colour, six hex digits.
    var HEADER_H = 30, ROW_H = 20, MIN_W = 10, MAX_W = 50, PAD = 3;

    function widths(rows) {
        var w = [];
        rows.forEach(function (r, i) {
            r.forEach(function (v, c) {
                var t = v == null ? '' : String(v), n;
                if (i === 0) {
                    // The header wraps onto two lines if it must, so it only
                    // needs its longest word to fit - or all of it, if short.
                    n = t.length <= 22 ? t.length
                        : Math.max.apply(null, t.split(/\s+/).map(function (x) { return x.length; }));
                } else {
                    n = typeof v === 'number' ? v.toLocaleString('en-US').length : t.length;
                }
                w[c] = Math.max(w[c] || 0, n);
            });
        });
        return w.map(function (n) { return { wch: Math.max(MIN_W, Math.min(MAX_W, n + PAD)) }; });
    }

    // page: the dashboard's page colour, for the brand that has one. Its three
    // cell styles go after the lists' two, so the lists' are the same either way.
    function styles(colour, page) {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + '<fonts count="' + (page ? 4 : 2) + '">'
            + '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'
            + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'
            + (page ? [11, 14].map(function (sz) {
                return '<font><sz val="' + sz + '"/><color rgb="FF' + page + '"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>';
            }).join('') : '')
            + '</fonts>'
            + '<fills count="' + (page ? 4 : 3) + '"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            + '<fill><patternFill patternType="solid"><fgColor rgb="FF' + colour + '"/><bgColor indexed="64"/></patternFill></fill>'
            + (page ? '<fill><patternFill patternType="solid"><fgColor rgb="FF' + page + '"/><bgColor indexed="64"/></patternFill></fill>' : '')
            + '</fills>'
            + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + '<cellXfs count="' + (page ? 5 : 2) + '">'
            + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>'
            + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">'
            + '<alignment vertical="center" wrapText="1"/></xf>'
            + (page ? [0, 2, 3].map(function (font) {
                return '<xf numFmtId="0" fontId="' + font + '" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">'
                    + '<alignment horizontal="' + (font ? 'center' : 'general') + '"/></xf>';
            }).join('') : '')
            + '</cellXfs>'
            + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            + '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>'
            + '</styleSheet>';
    }

    function swap(xml, from, to, where) {
        if (xml.indexOf(from) < 0) throw new Error('prospecting styling: ' + where + ' has no ' + from);
        return xml.replace(from, function () { return to; });
    }

    // The dashboard sheet: a brand's own drawing, whose circles show the counts
    // in row 7 and open the lists they count. The counts are formulas over the
    // lists' own tabs, so they follow a client who adds or removes a donor; the
    // numbers worked out here are what shows until Excel recalculates. The cells
    // are the page's colour on the page's colour, as in the design.
    function addDashboard(files, dash, sheets, enc, dec) {
        var x = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); };
        var ref = function (tab) { return "'" + tab.replace(/'/g, "''") + "'"; };
        var drawing = dash.drawing, head = '', nums = '';
        dash.counts.forEach(function (c) {
            if (!sheets[c.tab]) throw new Error(dash.sheet + ': no ' + c.tab + ' list to count');
            var n = sheets[c.tab].length - 1, col = c.cell.replace(/\d+$/, '');
            drawing = swap(drawing, '{{' + c.name + '}}', String(n), dash.sheet);
            head += '<c r="' + col + '6" s="3" t="inlineStr"><is><t>' + x(c.tab) + '</t></is></c>';
            nums += '<c r="' + c.cell + '" s="4"><f>COUNTA(' + x(ref(c.tab)) + '!$A$2:$A$1048576)</f><v>' + n + '</v></c>';
        });
        var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
        var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
        var rels = function (list) {
            return enc.encode(XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                + list.map(function (r) { return '<Relationship Id="' + r[0] + '" Type="' + REL + '/' + r[1] + '" Target="' + x(r[2]) + '"/>'; }).join('')
                + '</Relationships>');
        };
        files['xl/worksheets/sheet1.xml'] = enc.encode(XML
            + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '">'
            + '<sheetViews><sheetView showGridLines="0" showRowColHeaders="0" tabSelected="1" workbookViewId="0">'
            + '<selection activeCell="A1" sqref="A1"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'
            + '<cols><col min="1" max="16384" width="9.140625" style="2"/></cols>'
            + '<sheetData><row r="6">' + head + '</row><row r="7" ht="18.75" customHeight="1">' + nums + '</row></sheetData>'
            + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><drawing r:id="rId1"/></worksheet>');
        files['xl/worksheets/_rels/sheet1.xml.rels'] = rels([['rId1', 'drawing', '../drawings/drawing1.xml']]);
        files['xl/drawings/drawing1.xml'] = enc.encode(drawing);
        files['xl/drawings/_rels/drawing1.xml.rels'] = rels(Object.keys(dash.links).map(function (id) {
            if (!sheets[dash.links[id]]) throw new Error(dash.sheet + ': no ' + dash.links[id] + ' list to open');
            return [id, 'hyperlink', '#' + ref(dash.links[id]) + '!A1'];
        }).concat([[dash.imageRel, 'image', '../media/image1.png']]));
        var bin = atob(dash.png), png = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i);
        files['xl/media/image1.png'] = png;
        var ct = dec.decode(files['[Content_Types].xml']);
        if (!/Extension="png"/.test(ct)) ct = ct.replace(/(<Types [^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>');
        files['[Content_Types].xml'] = enc.encode(swap(ct, '</Types>',
            '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>', 'the content types'));
    }

    // opts.dashboard: the brand's dashboard module, for a file that opens on one.
    function toBytes(sheets, XLSX, fflate, opts) {
        var colour = String((opts && opts.colour) || '').replace(/^#/, '').toUpperCase();
        if (!/^[0-9A-F]{6}$/.test(colour)) throw new Error('prospecting styling: no brand colour, got "' + (opts && opts.colour) + '"');
        var wb = toWorkbook(sheets, XLSX), dash = opts.dashboard;
        wb.SheetNames.forEach(function (name) {
            var ws = wb.Sheets[name];
            ws['!cols'] = widths(sheets[name]);
            ws['!rows'] = [{ hpt: HEADER_H }];
        });
        if (dash) {
            // A blank sheet to hold its place; addDashboard writes the real one.
            wb.SheetNames.unshift(dash.sheet);
            wb.Sheets[dash.sheet] = XLSX.utils.aoa_to_sheet([['']]);
            wb.Workbook = { Names: dash.counts.map(function (c) {
                return { Name: c.name, Ref: "'" + dash.sheet + "'!$" + c.cell.replace(/(\d+)$/, '$$$1') };
            }) };
        }
        var files = fflate.unzipSync(new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' })));
        var dec = new TextDecoder('utf-8'), enc = new TextEncoder();
        files['xl/styles.xml'] = enc.encode(styles(colour, dash && dash.page));
        wb.SheetNames.forEach(function (name, i) {
            if (dash && i === 0) return addDashboard(files, dash, sheets, enc, dec);
            var part = 'xl/worksheets/sheet' + (i + 1) + '.xml';
            if (!files[part]) throw new Error('prospecting styling: no ' + part + ' for ' + name);
            var xml = dec.decode(files[part]);
            xml = swap(xml, '<sheetView workbookViewId="0"/></sheetViews>',
                '<sheetView workbookViewId="0"' + (i === 0 ? ' tabSelected="1"' : '') + '>'
                + '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
                + '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
                + '<sheetFormatPr defaultRowHeight="' + ROW_H + '" customHeight="1"/>', part);
            var a = xml.indexOf('<row r="1"'), b = xml.indexOf('</row>', a);
            if (a < 0 || b < 0) throw new Error('prospecting styling: ' + part + ' has no header row');
            xml = xml.slice(0, a) + xml.slice(a, b).replace(/<c r="([A-Z]+1)"/g, '<c r="$1" s="1"') + xml.slice(b);
            files[part] = enc.encode(xml);
        });
        return fflate.zipSync(files, { level: 6 });
    }

    return { prospecting: prospecting, toWorkbook: toWorkbook, toBytes: toBytes, SHEETS: SHEETS };
}));
