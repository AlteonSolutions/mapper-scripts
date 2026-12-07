/*
 * alford_workbooks.js — the two spreadsheets that ship beside the deck.
 *
 * CreateProspectingFile copied eight sheets out of the macro workbook into a
 * new one. Those sheets were themselves formulas over Constituent Data, so what
 * actually leaves the building is a filtered view of that sheet. That is what is
 * built here, straight from the same table the deck is built from, which skips
 * the round trip through Excel entirely.
 *
 * The prospect flags are not recomputed: computeAnalytics already sets them, and
 * already clears them for a donor marked deceased, so prospecting never names
 * someone who has died.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AlfordWorkbooks = factory();
}(typeof self !== 'undefined' ? self : this, function () {

    var FLAGS = ['Renewals', 'Major Gift Prospect', 'Lapsed Major Donors',
                 'Mid-Level Giving Prospect', 'Planned Giving Prospect'];
    // The sheet each flag gets, in the order CreateProspectingFile copied them.
    var FLAG_SHEETS = [
        ['Renewals', 'Renewals'],
        ['Major Gift Prospects', 'Major Gift Prospect'],
        ['Lapsed Major Donors', 'Lapsed Major Donors'],
        ['Mid-Level Giving Prospects', 'Mid-Level Giving Prospect'],
        ['Planned Giving Prospects', 'Planned Giving Prospect']
    ];
    var MAX_YEAR_COLUMNS = 5;

    function yes(v) { return String(v === null || v === undefined ? '' : v).trim().toLowerCase() === 'yes'; }
    function num(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var n = parseFloat(String(v).replace(/[$,]/g, ''));
        return isFinite(n) ? n : null;
    }

    // consTable: { columns, rows } - the Constituent Data sheet as built upstream
    // Returns { "<sheet name>": [[header...], [row...], ...] }, in sheet order.
    function prospecting(consTable) {
        var cols = consTable.columns || [], rows = consTable.rows || [];
        var idx = {};
        for (var i = 0; i < cols.length; i++) if (idx[cols[i]] === undefined) idx[cols[i]] = i;
        function cell(row, name) {
            var i = idx[name];
            return i === undefined ? '' : (row[i] === undefined || row[i] === null ? '' : row[i]);
        }

        var years = [];
        for (var c = 0; c < cols.length; c++) {
            if (/^(19|20)\d\d$/.test(String(cols[c]))) years.push(Number(cols[c]));
        }
        years.sort(function (a, b) { return a - b; });
        var endYear = years.length ? years[years.length - 1] : null;

        var out = {};

        // All Prospects: every constituent carrying at least one flag, and which.
        var all = [['Constituent ID', 'Constituent Name'].concat(FLAGS)];
        rows.forEach(function (r) {
            var flags = FLAGS.map(function (f) { return yes(cell(r, f)) ? 'Yes' : ''; });
            if (flags.every(function (f) { return !f; })) return;
            all.push([cell(r, 'Constituent ID'), cell(r, 'Constituent Name')].concat(flags));
        });
        out['All Prospects'] = all;

        // One sheet per flag, just who is on it.
        FLAG_SHEETS.forEach(function (s) {
            var sheet = [['Constituent ID', 'Constituent Name']];
            rows.forEach(function (r) {
                if (yes(cell(r, s[1]))) sheet.push([cell(r, 'Constituent ID'), cell(r, 'Constituent Name')]);
            });
            out[s[0]] = sheet;
        });

        // Donors who gave less than the year before, and by how much.
        if (endYear !== null) {
            var prior = endYear - 1;
            var dec = [['Constituent ID', 'Constituent Name', prior + ' Giving', endYear + ' Giving', 'Loss']];
            rows.forEach(function (r) {
                if (String(cell(r, endYear + ' Retention')) !== 'Retained - Decrease') return;
                var was = num(cell(r, String(prior))) || 0, now = num(cell(r, String(endYear))) || 0;
                dec.push([cell(r, 'Constituent ID'), cell(r, 'Constituent Name'), was, now, now - was]);
            });
            out['Decreased Giving Donors'] = dec;

            // Donors who gave in every year, with the years alongside. The sheet
            // holds five year columns at most, as the template's did.
            var span = years.slice(Math.max(0, years.length - MAX_YEAR_COLUMNS));
            var con = [['Constituent ID', 'Constituent Name'].concat(
                span.map(function (y) { return y + ' Giving'; }))];
            rows.forEach(function (r) {
                if (!yes(cell(r, 'Consecutive Year Donor'))) return;
                con.push([cell(r, 'Constituent ID'), cell(r, 'Constituent Name')].concat(
                    span.map(function (y) { return num(cell(r, String(y))) || 0; })));
            });
            out['Consecutive Giving Donors'] = con;
        }

        return out;
    }

    // Writes the sheets to a workbook. Needs a writer: the SheetJS already loaded
    // for the upload in the browser, or the xlsx package in Node.
    function toWorkbook(sheets, XLSX) {
        var wb = XLSX.utils.book_new();
        Object.keys(sheets).forEach(function (name) {
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets[name]), name);
        });
        return wb;
    }

    return { prospecting: prospecting, toWorkbook: toWorkbook, _flags: FLAGS };
}));
