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

    return { prospecting: prospecting, toWorkbook: toWorkbook, SHEETS: SHEETS };
}));
