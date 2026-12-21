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

    function styles(colour) {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + '<fonts count="2">'
            + '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'
            + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'
            + '</fonts>'
            + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            + '<fill><patternFill patternType="solid"><fgColor rgb="FF' + colour + '"/><bgColor indexed="64"/></patternFill></fill></fills>'
            + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + '<cellXfs count="2">'
            + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>'
            + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">'
            + '<alignment vertical="center" wrapText="1"/></xf>'
            + '</cellXfs>'
            + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            + '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/>'
            + '</styleSheet>';
    }

    function swap(xml, from, to, where) {
        if (xml.indexOf(from) < 0) throw new Error('prospecting styling: ' + where + ' has no ' + from);
        return xml.replace(from, function () { return to; });
    }

    function toBytes(sheets, XLSX, fflate, opts) {
        var colour = String((opts && opts.colour) || '').replace(/^#/, '').toUpperCase();
        if (!/^[0-9A-F]{6}$/.test(colour)) throw new Error('prospecting styling: no brand colour, got "' + (opts && opts.colour) + '"');
        var wb = toWorkbook(sheets, XLSX);
        wb.SheetNames.forEach(function (name) {
            var ws = wb.Sheets[name];
            ws['!cols'] = widths(sheets[name]);
            ws['!rows'] = [{ hpt: HEADER_H }];
        });
        var files = fflate.unzipSync(new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' })));
        var dec = new TextDecoder('utf-8'), enc = new TextEncoder();
        files['xl/styles.xml'] = enc.encode(styles(colour));
        wb.SheetNames.forEach(function (name, i) {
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
