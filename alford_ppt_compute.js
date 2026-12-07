/*
 * alford_ppt_compute.js — the values the Alford deck is built from.
 *
 * These are currently produced by Excel: the macro workbook's "For PPT" sheet
 * holds ~330 rows of formulas, and GeneratePPT reads 107 named ranges off it to
 * fill named shapes and chart data. This reproduces those values in JavaScript so
 * the deck can be built without Excel, VBA or the desktop flow.
 *
 * Input is what computeAnalytics already produces - the Gift Data and Constituent
 * Data sheets - so this sits downstream of work that is already proven, and the
 * boundary is exactly where the macro used to take over.
 *
 * The Excel formulas reach their columns through INDIRECT on a string built from
 * the year, e.g. INDIRECT("ConstituentData[" & EndYear & "]"). That indirection is
 * only string-building; here the column is looked up by the same name directly.
 *
 * Every value is named for the Excel range it replaces, so the two can be diffed
 * one for one. Where Excel returns "" on error (IFERROR), so does this.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AlfordPPTCompute = factory();
}(typeof self !== 'undefined' ? self : this, function () {

    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                  'July', 'August', 'September', 'October', 'November', 'December'];

    // ---- small helpers over a {columns, rows} table ------------------------
    function Table(columns, rows) {
        this.columns = columns || [];
        this.rows = rows || [];
        this._idx = {};
        for (var i = 0; i < this.columns.length; i++) this._idx[String(this.columns[i])] = i;
    }
    Table.prototype.has = function (name) { return this._idx[name] !== undefined; };
    Table.prototype.col = function (name) {
        var i = this._idx[name];
        if (i === undefined) return null;
        var out = new Array(this.rows.length);
        for (var r = 0; r < this.rows.length; r++) out[r] = this.rows[r][i];
        return out;
    };

    function num(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var n = parseFloat(String(v).replace(/[$,]/g, ''));
        return isFinite(n) ? n : null;
    }
    function nums(arr) {
        var out = [];
        for (var i = 0; i < (arr || []).length; i++) { var n = num(arr[i]); if (n !== null) out.push(n); }
        return out;
    }
    function sum(arr) { var s = 0, v = nums(arr); for (var i = 0; i < v.length; i++) s += v[i]; return s; }

    // Excel's MEDIAN: ignores blanks and text, averages the middle pair.
    function median(arr) {
        var v = nums(arr).sort(function (a, b) { return a - b; });
        if (!v.length) return '';
        var m = Math.floor(v.length / 2);
        return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
    }

    // COUNTIF/SUMIF criteria: ">0", "<250", "Retained*", "Yes", a bare value.
    function matcher(crit) {
        if (typeof crit === 'number') return function (v) { return num(v) === crit; };
        var s = String(crit);
        var op = /^(>=|<=|<>|>|<|=)(.*)$/.exec(s);
        if (op) {
            var rhs = op[2], rn = num(rhs);
            return function (v) {
                var a = num(v);
                if (rn !== null) {
                    if (a === null) return false;
                    switch (op[1]) {
                        case '>': return a > rn; case '<': return a < rn;
                        case '>=': return a >= rn; case '<=': return a <= rn;
                        case '=': return a === rn; case '<>': return a !== rn;
                    }
                }
                var sv = String(v === null || v === undefined ? '' : v);
                return op[1] === '<>' ? sv !== rhs : sv === rhs;
            };
        }
        if (s.indexOf('*') >= 0 || s.indexOf('?') >= 0) {
            // Excel wildcards, case-insensitive like COUNTIF.
            var rx = new RegExp('^' + s.replace(/[.+^${}()|[\]\\]/g, '\\$&')
                                       .replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
            return function (v) { return rx.test(String(v === null || v === undefined ? '' : v)); };
        }
        return function (v) {
            if (v === null || v === undefined || v === '') return s === '';
            return String(v).toLowerCase() === s.toLowerCase();
        };
    }

    // COUNTIFS(range1, crit1, range2, crit2, ...) - every range the same length.
    function countifs() {
        var a = arguments, n = (a[0] || []).length, hits = 0;
        for (var r = 0; r < n; r++) {
            var ok = true;
            for (var p = 0; p < a.length && ok; p += 2) ok = matcher(a[p + 1])(a[p][r]);
            if (ok) hits++;
        }
        return hits;
    }
    function sumifs(target) {
        var a = Array.prototype.slice.call(arguments, 1), n = target.length, s = 0;
        for (var r = 0; r < n; r++) {
            var ok = true;
            for (var p = 0; p < a.length && ok; p += 2) ok = matcher(a[p + 1])(a[p][r]);
            if (ok) { var v = num(target[r]); if (v !== null) s += v; }
        }
        return s;
    }
    // FILTER(values, cond1 * cond2 ...) as the sheet uses it, then MEDIAN.
    function filterValues(values, conds) {
        var out = [];
        for (var r = 0; r < values.length; r++) {
            var keep = true;
            for (var c = 0; c < conds.length && keep; c++) keep = !!conds[c][r];
            if (keep) out.push(values[r]);
        }
        return out;
    }
    function eq(colArr, v) {
        var out = new Array(colArr.length);
        for (var i = 0; i < colArr.length; i++) {
            out[i] = String(colArr[i] === null || colArr[i] === undefined ? '' : colArr[i])
                     === String(v === null || v === undefined ? '' : v);
        }
        return out;
    }
    function gt(colArr, n) {
        var out = new Array(colArr.length);
        for (var i = 0; i < colArr.length; i++) { var x = num(colArr[i]); out[i] = x !== null && x > n; }
        return out;
    }
    // IFERROR: Excel yields "" for a divide-by-zero or an empty FILTER.
    function safe(fn, fallback) {
        try {
            var v = fn();
            if (v === null || v === undefined) return fallback === undefined ? '' : fallback;
            if (typeof v === 'number' && !isFinite(v)) return fallback === undefined ? '' : fallback;
            return v;
        } catch (e) { return fallback === undefined ? '' : fallback; }
    }

    // ---- the values --------------------------------------------------------
    // params: { fyStartMonth, threshold, clientName, returnContact, returnEmail,
    //           boardMemberNumber, eventNames: [], spotlightNames: [] }
    function compute(giftTable, consTable, params) {
        var G = giftTable instanceof Table ? giftTable : new Table(giftTable.columns, giftTable.rows);
        var C = consTable instanceof Table ? consTable : new Table(consTable.columns, consTable.rows);
        params = params || {};
        var out = {};

        // The fiscal years present, taken from the Constituent Data year columns -
        // the same columns every INDIRECT below resolves to.
        var years = [];
        for (var i = 0; i < C.columns.length; i++) {
            if (/^(19|20)\d\d$/.test(String(C.columns[i]))) years.push(Number(C.columns[i]));
        }
        years.sort(function (a, b) { return a - b; });
        var endYear = years.length ? years[years.length - 1] : '';
        var startYear = years.length ? years[0] : '';

        out.EndYear = endYear;
        out.StartYear = startYear;
        out.LastFY = endYear;
        out.DataYears = years.length ? (endYear - startYear + 1) : '';
        out.FYAnalyzed = out.DataYears;
        out.ClientName = params.clientName || '';
        out.ReturnContact = params.returnContact || '';
        out.ReturnEmail = params.returnEmail || '';
        out.MajorContributionThreshold = params.threshold === undefined ? '' : params.threshold;
        out.CurrentBoardMembers = params.boardMemberNumber === undefined ? '' : params.boardMemberNumber;

        // TEXT(DATE(EndYear, FYStartMonthNumber, 1),"mmmm") & " - " & the month before.
        var fyStart = params.fyStartMonth;
        var fyIdx = typeof fyStart === 'number' ? fyStart - 1 : MONTHS.indexOf(String(fyStart));
        out.FYMonthRange = fyIdx >= 0 ? MONTHS[fyIdx] + ' - ' + MONTHS[(fyIdx + 11) % 12] : '';

        // The columns the INDIRECT strings resolve to.
        var lastGiving = C.col(String(endYear));              // ConstituentData[<EndYear>]
        var lastRet    = C.col(String(endYear) + ' Retention');
        var prevGiving = C.col(String(endYear - 1));
        var types      = C.col('Constituent Type');
        var total      = C.col('Total Giving');
        var consec     = C.col('Consecutive Year Donor');

        out.TotalUniqueDonors = safe(function () { return countifs(total, '>0'); });
        out.LYUniqueDonors    = safe(function () { return countifs(lastGiving, '>0'); });
        out.LYTotalRaised     = safe(function () { return sum(lastGiving); });
        out.TotalMedianGift   = median(lastGiving);

        out.LYRetentionRate = safe(function () {
            var d = countifs(prevGiving, '>0');
            if (!d) throw 0;
            return countifs(lastRet, 'Retained*') / d;
        });

        // COUNTIFS(E8,">0",E8,"<250") / COUNTIF(E8,">0")
        out.LYSmallGiftPercentage = safe(function () {
            var d = countifs(lastGiving, '>0');
            if (!d) throw 0;
            return countifs(lastGiving, '>0', lastGiving, '<250') / d;
        });

        // SUM(LARGE(E8, ROW(1:E14))) - the top 1% of donors by last-year giving.
        // ROUNDUP, not round: 118 donors gives 2, not 1. Rounding here understated
        // the headline Top 1% revenue by half on the reference client.
        out.LYTop1PercentCount = Math.ceil((num(out.LYUniqueDonors) || 0) * 0.01);
        out.LYTop1PercentDonorRevenue = safe(function () {
            var n = out.LYTop1PercentCount;
            if (!n) throw 0;
            var v = nums(lastGiving).sort(function (a, b) { return b - a; });
            var s = 0;
            for (var i = 0; i < n && i < v.length; i++) s += v[i];
            return s;
        });

        out.Donors5Years = safe(function () { return countifs(consec, 'Yes'); });

        // Year-over-year movement, summed on the side that moved.
        out.DonorsIncreased = safe(function () { return countifs(lastRet, 'Retained - Increase'); });
        out.DonorsDecreased = safe(function () { return countifs(lastRet, 'Retained - Decrease'); });
        out.IncreasedGiving = safe(function () {
            return sumifs(lastGiving, lastRet, 'Retained - Increase')
                 - sumifs(prevGiving, lastRet, 'Retained - Increase');
        });
        out.DecreasedGiving = safe(function () {
            return sumifs(prevGiving, lastRet, 'Retained - Decrease')
                 - sumifs(lastGiving, lastRet, 'Retained - Decrease');
        });

        // Retention per constituent type, and the change against the year before.
        //
        // The matching per-type MEDIAN values are deliberately not computed: every
        // line in GeneratePPT that reads them is commented out, so they reach no
        // shape. They are also mis-wired in the workbook - CorporationMedianGiving
        // points at the Individual row - which is harmless only because nothing
        // reads them. Worth fixing in the workbook before anyone un-comments those
        // lines and ships the wrong number under the right label.
        var TYPES = ['Individual', 'Family Foundation', 'Foundation', 'Corporation', 'Organization'];
        var KEY = { 'Individual': 'Individual', 'Family Foundation': 'FamilyFoundation',
                    'Foundation': 'Foundation', 'Corporation': 'Corporation',
                    'Organization': 'Organization' };
        var prevRet = C.col(String(endYear - 1) + ' Retention') || [];
        var twoBack = C.col(String(endYear - 2)) || [];
        for (var t = 0; t < TYPES.length; t++) {
            (function (label) {
                var key = KEY[label];
                var cur = safe(function () {
                    var d = countifs(prevGiving, '>0', types, label);
                    if (!d) throw 0;
                    return countifs(lastRet, 'Retained*', types, label) / d;
                });
                var prior = safe(function () {
                    var d = countifs(twoBack, '>0', types, label);
                    if (!d) throw 0;
                    return countifs(prevRet, 'Retained*', types, label) / d;
                });
                out[key + 'Retention'] = cur;
                out[key + 'RetentionChange'] = (cur === '' || prior === '') ? '' : cur - prior;
            })(TYPES[t]);
        }

        out.BoDCheck = countifs(C.col('Board Member?') || [], 'Y*') === 0 ? 'Skip' : '';

        out._years = years;
        return out;
    }

    return { compute: compute, Table: Table,
             _internals: { median: median, countifs: countifs, sumifs: sumifs, matcher: matcher } };
}));
