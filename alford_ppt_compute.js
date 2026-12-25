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

    // ---- the national figures, updated once a year --------------------------
    // Both of these describe the sector rather than the client, come out once a
    // year, and are read off a published source. They are kept together so the
    // yearly update is one place rather than a hunt.
    //
    // When these change, the slides that carry the same figures as artwork
    // change with them: the National Landscape image, and the line under the
    // retention dials that reads "Retention Rate National Average: 45.3% per
    // the Fundraising Effectiveness Project (AFP Global & GivingTuesday)".
    // Those are typed into the template, so this and the deck have to be
    // stepped together or the deck will quietly disagree with itself.
    var NATIONAL = {
        // The fiscal year the Giving USA breakdown on the landscape slides
        // describes. The client's own year is whatever their data says; this
        // one is fixed until the next report.
        landscapeFY: 2025,
        // Fundraising Effectiveness Project, AFP Global and GivingTuesday.
        // The donor journey quotes it rounded, as "about 45".
        retentionBenchmark: 45.3
    };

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
    //           boardMemberNumber, fundraisingExpenses,
    //           eventNames: [], spotlightNames: [] }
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
        out.LandscapeFY = NATIONAL.landscapeFY;
        out.RetentionBenchmark = NATIONAL.retentionBenchmark;
        out.CurrentBoardMembers = params.boardMemberNumber === undefined ? '' : params.boardMemberNumber;

        // TEXT(DATE(EndYear, FYStartMonthNumber, 1),"mmmm") & " - " & the month before.
        var fyStart = params.fyStartMonth;
        var fyIdx = typeof fyStart === 'number' ? fyStart - 1 : MONTHS.indexOf(String(fyStart));
        out.FYMonthRange = fyIdx >= 0 ? MONTHS[fyIdx] + ' - ' + MONTHS[(fyIdx + 11) % 12] : '';
        out.FYStartMonthNumber = fyIdx >= 0 ? fyIdx + 1 : '';

        // The fiscal year we are standing in, which is a year ahead of the
        // calendar once the fiscal year has turned over. The modeling workbook
        // projects forward from it.
        out.CurrentFY = safe(function () {
            if (!out.FYStartMonthNumber) throw 0;
            var now = params.now || new Date();
            return (out.FYStartMonthNumber === 1 || (now.getMonth() + 1) < out.FYStartMonthNumber)
                ? now.getFullYear() : now.getFullYear() + 1;
        });

        // The first year there is any gift at all, which can predate the window
        // the analytics cover - that window stops at ten years.
        out.OldestYear = safe(function () {
            var fy = nums(G.col('Gift FY') || []);
            if (!fy.length) throw 0;
            return Math.min.apply(Math, fy);
        });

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

        // What a donor gave in the last full year, on average, by how they came
        // to give that year: New, Retained (any of its three kinds) or
        // Recovered - the same three groups, from the same Retention column,
        // as Analysis of New, Retained and Recovered Donors charts beside it.
        // Per donor, not per gift (Duke, December 2026): the slide is about
        // donors. Recovered is a donor who missed one year or more and gave
        // again. Blank for a group nobody is in - at two years, nobody can
        // have been Recovered.
        function averagePerDonor(status) {
            return safe(function () {
                var n = countifs(lastRet, status, lastGiving, '>0');
                if (!n) throw 0;
                return sumifs(lastGiving, lastRet, status, lastGiving, '>0') / n;
            });
        }
        out.LYAverageGiftNew       = averagePerDonor('New Donor');
        out.LYAverageGiftRetained  = averagePerDonor('Retained*');
        out.LYAverageGiftRecovered = averagePerDonor('Recovered');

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

        // ---- Event Data ---------------------------------------------------
        // LoadEventData builds one row per constituent who has any non-blank Event,
        // then three blocks of calculated columns per event name. Rebuilt here
        // rather than read, since the sheet it lived on is going away.
        var gCid = G.col('Constituent ID') || [], gFy = G.col('Gift FY') || [],
            gAmt = G.col('Gift Amount') || [], gEvt = G.col('Event') || [],
            gSpot = G.col('Spotlights') || [];

        // ---- Beyond the Totals (slide 4, third column) --------------------
        // Five figures the deck draws only where the client can actually
        // supply them. Each is null when its input is missing, and the fill
        // takes a null metric off the slide rather than printing a guess.
        (function () {
            var ltg = C.col('Lifetime Giving') || [];
            var mgr = C.col('Relationship Manager') || [];
            var cIds = C.col('Constituent ID') || [];

            // Fundraising expenses over what the year raised. The client's
            // figure; nothing in the gift data can stand in for it.
            out.BTTCostToRaiseDollar = safe(function () {
                var spend = num(params.fundraisingExpenses);
                var raised = num(out.LYTotalRaised);
                if (spend === null || !raised) throw 0;
                return spend / raised;
            });

            // The median of each donor's lifetime giving. Lifetime means the
            // client's whole database, which can reach back decades further
            // than the ten years this analysis covers - so their own figure is
            // used where they gave one, and the total of the gifts in this
            // file stands in donor by donor where they did not.
            out.BTTMedianLifetimeValue = safe(function () {
                var v = [];
                for (var i = 0; i < total.length; i++) {
                    var own = num(ltg[i]);
                    var x = own === null ? num(total[i]) : own;
                    if (x !== null && x > 0) v.push(x);
                }
                if (!v.length) throw 0;
                v.sort(function (a, b) { return a - b; });
                var n = v.length, h = n >> 1;
                return n % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
            });

            // Share of the year's gifts that came from a donor who also gave
            // the year before. Not a monthly-giving plan, despite the label:
            // the metric is how much of the year's activity came from the
            // people the organisation had already kept.
            out.BTTRecurringGiftPct = safe(function () {
                var retained = {};
                for (var i = 0; i < lastRet.length; i++) {
                    if (/^Retained/.test(String(lastRet[i] || ''))) retained[String(cIds[i])] = true;
                }
                var seen = 0, from = 0;
                for (var r = 0; r < gCid.length; r++) {
                    if (num(gFy[r]) !== endYear) continue;
                    seen++;
                    if (retained[String(gCid[r])]) from++;
                }
                if (!seen) throw 0;
                return from / seen;
            });

            // How many people carry a portfolio: the distinct names left in
            // the Relationship Manager column, and nothing else.
            //
            // There was a box on the intake panel for this, and it is gone.
            // By the time this runs the consultant has been through every name
            // in the file and said which are still current - the ones who are
            // not have already been cleared out of these cells. Asking the same
            // question twice only invites the two answers to disagree, and the
            // one taken against the file is the one worth having.
            out.BTTRelationshipManagers = safe(function () {
                var distinct = {}, n = 0;
                for (var i = 0; i < mgr.length; i++) {
                    var k = String(mgr[i] === null || mgr[i] === undefined ? '' : mgr[i]).trim();
                    if (!k || distinct[k]) continue;
                    distinct[k] = true; n++;
                }
                if (!n) throw 0;
                return n;
            });

            // Any entry at all means the donor sits in somebody's portfolio -
            // a name, a "Yes", a code - because which of those a database
            // exports is its own business. A column with nothing in it is a
            // client who does not track portfolios, and that is what takes
            // this metric and the one above off the slide.
            out.BTTPortfolioTracked = safe(function () {
                for (var i = 0; i < mgr.length; i++) {
                    if (String(mgr[i] === null || mgr[i] === undefined ? '' : mgr[i]).trim()) return true;
                }
                return false;
            });
            out.BTTDonorsInPortfolio = safe(function () {
                if (out.BTTPortfolioTracked !== true) throw 0;
                var held = 0, donors = 0;
                for (var i = 0; i < total.length; i++) {
                    var t = num(total[i]);
                    if (t === null || !(t > 0)) continue;
                    donors++;
                    if (String(mgr[i] === null || mgr[i] === undefined ? '' : mgr[i]).trim()) held++;
                }
                if (!donors) throw 0;
                return held / donors;
            });
        })();

        // Sum a gift column for one constituent in one FY, optionally restricted to
        // (or excluded from) a named Event or Spotlight - the SUMIFS the sheet ran
        // once per row per event, done in a single pass and indexed instead.
        function giftIndex(tagCol) {
            var ix = {};
            for (var r = 0; r < gCid.length; r++) {
                var k = String(gCid[r]);
                (ix[k] || (ix[k] = [])).push(r);
            }
            return ix;
        }
        var byCid = giftIndex();

        function sumFor(cid, fy, tagCol, tag, exclude) {
            var rowsFor = byCid[String(cid)] || [], t = 0;
            for (var i = 0; i < rowsFor.length; i++) {
                var r = rowsFor[i];
                if (num(gFy[r]) !== fy) continue;
                if (tag !== undefined && tag !== null && tag !== '') {
                    var same = String(tagCol[r] || '') === String(tag);
                    if (exclude ? same : !same) continue;
                }
                var v = num(gAmt[r]); if (v !== null) t += v;
            }
            return t;
        }
        function countFor(cid, fy) {
            var rowsFor = byCid[String(cid)] || [], n = 0;
            for (var i = 0; i < rowsFor.length; i++) if (num(gFy[rowsFor[i]]) === fy) n++;
            return n;
        }
        function countTagged(cid, tagCol, tag) {
            var rowsFor = byCid[String(cid)] || [], n = 0;
            for (var i = 0; i < rowsFor.length; i++) if (String(tagCol[rowsFor[i]] || '') === String(tag)) n++;
            return n;
        }
        // "Retained" if they gave to it both years, "Recovered" if only this year.
        function retention(last, now) {
            if (last > 0 && now > 0) return 'Retained';
            if (last === 0 && now > 0) return 'Recovered';
            return '';
        }

        function uniqueTagged(tagCol) {
            // Null-prototype: a constituent ID or tag of "constructor" or
            // "toString" is truthy on a plain object and would be skipped.
            var seen = Object.create(null), ids = [];
            for (var r = 0; r < gCid.length; r++) {
                var tag = String(tagCol[r] === null || tagCol[r] === undefined ? '' : tagCol[r]).trim();
                var id = String(gCid[r] === null || gCid[r] === undefined ? '' : gCid[r]).trim();
                if (!tag || !id) continue;
                var k = id.toLowerCase();
                if (!seen[k]) { seen[k] = 1; ids.push(id); }
            }
            return ids;
        }

        // The Setup sheet held these as three typed-in names. They are already in
        // the data: the mapper writes a name into Gift Data[Event] for every gift
        // it mapped to one, so the distinct values are the events. They are taken
        // Which names fill the three event slots and the two spotlight slots,
        // and in which order. See presentInOrder at the foot of the module.
        var eventNames = presentInOrder(gEvt, params.eventNames, 3);
        var eventIds = uniqueTagged(gEvt);
        var eventRows = eventIds.map(function (id) {
            var row = { 'Constituent ID': id };
            for (var e = 0; e < 3; e++) {
                var nm = eventNames[e], n = e + 1;
                var last = nm ? sumFor(id, endYear - 1, gEvt, nm) : 0;
                var now  = nm ? sumFor(id, endYear,     gEvt, nm) : 0;
                row['Event ' + n + ' LastFY'] = last;
                row['Event ' + n + ' This FY'] = now;
                row['Event ' + n + ' Retention'] = retention(last, now);
                row['Giving Outside of Event ' + n] =
                    (nm && now > 0 && sumFor(id, endYear, gEvt, nm, true) > 0) ? 'Yes' : '';
            }
            return row;
        });
        out._eventData = eventRows;
        function evCol(name) { return eventRows.map(function (r) { return r[name]; }); }

        var spotNames = presentInOrder(gSpot, params.spotlightNames, 2);
        var spotIds = uniqueTagged(gSpot);
        var spotRows = spotIds.map(function (id) {
            var row = { 'Constituent ID': id };
            for (var e = 0; e < 2; e++) {
                var nm = spotNames[e], n = e + 1;
                var last = nm ? sumFor(id, endYear - 1, gSpot, nm) : 0;
                var now  = nm ? sumFor(id, endYear,     gSpot, nm) : 0;
                row['Spotlight ' + n + ' LastFY'] = last;
                row['Spotlight ' + n + ' This FY'] = now;
                row['Spotlight ' + n + ' Retention'] = retention(last, now);
                row['Spotlight ' + n + ' Multiple Gifts This FY'] =
                    (nm && countTagged(id, gSpot, nm) > 0) ? countFor(id, endYear) : '';
            }
            return row;
        });
        out._spotlightData = spotRows;
        function spCol(name) { return spotRows.map(function (r) { return r[name]; }); }

        // ---- Slides 18-20: one per event ------------------------------------
        for (var e = 0; e < 3; e++) {
            (function (e) {
                var n = e + 1, S = 'S' + (18 + e) + '_', nm = eventNames[e] || '';
                out[S + 'EventName'] = nm;
                out['Event' + n + 'Name'] = nm;
                var thisFY = evCol('Event ' + n + ' This FY');
                var ret = evCol('Event ' + n + ' Retention');
                var outside = evCol('Giving Outside of Event ' + n);
                out[S + 'AverageGift'] = safe(function () {
                    var v = nums(thisFY).filter(function (x) { return x > 0; });
                    if (!v.length) throw 0;
                    return sum(v) / v.length;
                }, 0);
                // Against everyone who gave to the event LAST year, not against
                // this year's attendees - "of those we had, how many came back".
                var lastFY = evCol('Event ' + n + ' LastFY');
                out[S + 'RetentionRate'] = safe(function () {
                    var d = countifs(lastFY, '>0');
                    if (!d) throw 0;
                    return countifs(ret, 'Retained') / d;
                }, 0);
                out[S + 'GivingOutsideEvent'] = safe(function () {
                    var d = countifs(thisFY, '>0');
                    if (!d) throw 0;
                    return countifs(outside, 'Yes') / d;
                }, 0);
                out[S + 'PercentTotalGiving'] = (e === 2 && !nm) ? '' : safe(function () {
                    var t = num(out.LYTotalRaised);
                    if (!t) throw 0;
                    return sum(thisFY) / t;
                });
            })(e);
        }

        // ---- Slide 21: the two spotlights -----------------------------------
        // How many distinct constituents carry a spotlight at all, counted over
        // Gift Data. The sheet does this with SUMPRODUCT over every gift row -
        // one divided by that constituent's row count, where any of their rows
        // carries the spotlight - which comes to the same thing.
        function spotlightConstituents(name) {
            if (!name) return 0;
            var ids = G.col('Constituent ID') || [], tags = G.col('Spotlights') || [];
            // COUNTIFS matches the ID case-insensitively, so two spellings of
            // one ID are one constituent here as they are in uniqueTagged.
            var want = String(name).trim().toLowerCase(), seen = Object.create(null), count = 0;
            for (var i = 0; i < ids.length; i++) {
                if (String(tags[i] === null || tags[i] === undefined ? '' : tags[i]).trim().toLowerCase() !== want) continue;
                var k = String(ids[i] === null || ids[i] === undefined ? '' : ids[i]).trim().toLowerCase();
                if (!k) continue;
                if (!seen[k]) { seen[k] = 1; count++; }
            }
            return count;
        }
        for (var sp = 0; sp < 2; sp++) {
            (function (sp) {
                var n = sp + 1, nm = spotNames[sp] || '';
                out['Spotlight' + n + 'Name'] = nm;
                out['S21_Spotlight' + n + 'Name'] = nm;
                // Each spotlight reads its own columns.
                //
                // The sheet does not. Spotlight 2's block is a copy of Spotlight
                // 1's that was never repointed: rows 383 to 386 - average gift,
                // retention rate, retained multiple gifts and share of total
                // revenue - all still read the Spotlight 1 columns, so every
                // deck with a second spotlight has carried Spotlight 1's four
                // figures under Spotlight 2's name. The only cell that was
                // repointed is the constituent count at E382, which is why the
                // multiple-gift rate came out as one spotlight's numerator over
                // the other's denominator.
                //
                // That was reproduced for a while so the new pipeline could be
                // compared against the old one without it in the way. The
                // comparison is done, so it is corrected here. Four figures on
                // slide 21 will differ from any deck built before this.
                var spThis = spCol('Spotlight ' + n + ' This FY');
                var spRet  = spCol('Spotlight ' + n + ' Retention');
                var spLast = spCol('Spotlight ' + n + ' LastFY');
                out['S21_AverageGift' + n] = safe(function () {
                    var v = nums(spThis).filter(function (x) { return x > 0; });
                    if (!v.length) throw 0;
                    return sum(v) / v.length;
                });
                out['S21_Retention' + n] = safe(function () {
                    var d = countifs(spLast, '>0');
                    if (!d) throw 0;
                    return countifs(spRet, 'Retained') / d;
                }, 0);
                out['S21_TotalRevenue' + n] = safe(function () {
                    var t = num(out.LYTotalRaised);
                    if (!t) throw 0;
                    return sum(spThis) / t;
                });
                // "x% of retained <spotlight> donors gave multiple gifts in FYxx".
                //
                // Three things here are not what they look like, and all three
                // are the sheet's (rows 375 and 378).
                //
                // The count is of donors who are Retained AND have a multiple-
                // gift figure above zero, not of everyone with more than one
                // gift: the retention condition is half the sentence and was
                // missing, and the column is already a count of the extra
                // gifts, so the test is > 0 rather than > 1.
                //
                // The denominator is not the donors who gave this year. It is
                // the number of distinct constituents carrying the spotlight at
                // all, counted over Gift Data - the SUMPRODUCT idiom in E375,
                // which is one per constituent with at least one tagged gift.
                //
                // Both of those are the sheet's and are kept. What is not kept
                // is E385 reading Spotlight 1's multiple-gift and retention
                // columns over Spotlight 2's constituent count - one
                // spotlight's numerator over the other's denominator. That is
                // the copied-block bug above, and the numerator now moves with
                // the denominator.
                var spMult = spCol('Spotlight ' + n + ' Multiple Gifts This FY');
                out['S21_MultipleGifts' + n] = safe(function () {
                    var d = spotlightConstituents(nm);
                    if (!d) throw 0;
                    return countifs(spMult, '>0', spRet, 'Retained') / d;
                });
            })(sp);
        }

        // ---- Donor Journey --------------------------------------------------
        // A five-year window ending at EndYear: J150 is EndYear and each column to
        // its left is one year earlier, so Year0 is EndYear-5 and Year5 is EndYear.
        var djYears = [];
        for (var k = 5; k >= 0; k--) djYears.push(endYear - k);
        for (var y = 0; y <= 5; y++) out['DonorJourneyYear' + y] = djYears[y];
        out.DistributionByLevelYear1 = endYear - 2;
        out.DistributionByLevelYear2 = endYear - 1;
        out.DistributionByLevelYear3 = endYear;

        var dj = C.col('Donor Journey Donor') || [];
        for (var y = 0; y <= 5; y++) {
            (function (y) {
                var yr = djYears[y];
                var giving = C.col(String(yr)) || [];
                out['DJYear' + y + 'Donors'] = countifs(giving, '>0', dj, 'Yes');
                out['DJYear' + y + 'MG'] = countifs(giving, '>=' + (params.threshold || 0), dj, 'Yes');
                // Row 154 is MEDIAN(FILTER(col, dj="Yes")) with no ">0" - unlike
                // the board median on row 343, which has one. So a journey donor
                // with a recorded $0 gift counts toward this median. Blanks drop
                // out either way, because Excel's MEDIAN ignores text and so does
                // ours. Matching the sheet, asymmetry included.
                out['DJYear' + y + 'Median'] = median(filterValues(giving, [eq(dj, 'Yes')]));
            })(y);
        }
        // NOT CURRENTLY READ BY THE DECK. Analytics 2.0 replaced the three
        // donor journey slides with six that measure something else: each year
        // partitions the base cohort into five statuses summing to exactly
        // 100, where these are shares of the Year 0 count that can and do
        // exceed 100%. Kept because the new measure is built from the same
        // retention column and the same cohort, and because the figures below
        // are still the ones the old decks carry; it goes when the 2.0 journey
        // lands.
        //
        // Years 1 to 5 of the journey, every one of them measured against the
        // Year 0 cohort.
        //
        // The macro lays this out as a grid on 'For PPT' rows 167-180, columns
        // F to J, and every cell in it divides by $E$153 - the Year 0 donor
        // count - rather than by the preceding year. So these are shares of the
        // original cohort throughout, which is why a later year can read over
        // 100%: more of the cohort can be giving in year four than the year
        // zero count caught. That looks wrong and is what the sheet does.
        //
        // Two of these do not say what they appear to. "Stayed the same" is the
        // retention value "Retained" exactly - not "Retained - Same", which no
        // row ever holds - and "Lost" is the value "Lost", not a Lapsed prefix.
        // Year 1 had both wrong, which is why its stayed-the-same read 0% and
        // $0 against the macro's 29% and $250.
        for (var djy = 1; djy <= 5; djy++) {
            (function (y) {
                var yr = djYears[y];
                var giving = C.col(String(yr)) || [];
                var ret = C.col(String(yr) + ' Retention') || [];
                var ll = C.col(String(yr) + ' Lift/Loss') || [];
                var prev = C.col(String(djYears[y - 1])) || [];
                var base = out.DJYear0Donors || 0;
                var P = 'DJYear' + y;
                function share(crit) {
                    return safe(function () {
                        if (!base) throw 0;
                        return countifs(dj, 'Yes', ret, crit) / base;
                    });
                }
                function djMedian(label) {
                    var v = median(filterValues(giving, [eq(dj, 'Yes'), eq(ret, label)]));
                    return v === '' ? 0 : v;
                }
                out[P + 'Retained']   = share('Retained*');
                out[P + 'Increased']  = share('Retained - Increase');
                out[P + 'StayedSame'] = share('Retained');
                out[P + 'Decreased']  = share('Retained - Decrease');
                out[P + 'IncreasedMedian']  = djMedian('Retained - Increase');
                out[P + 'StayedSameMedian'] = djMedian('Retained');
                out[P + 'DecreasedMedian']  = djMedian('Retained - Decrease');
                out[P + 'IncreasedTotal'] = sumifs(ll, ret, '*Increase', dj, 'Yes');
                out[P + 'DecreasedTotal'] = sumifs(ll, ret, '*Decrease', dj, 'Yes');
                // Recovered starts at Year 2. Year 1 has no such named range in
                // the macro and no series on its chart: one year into the
                // window there is no earlier lapse for anyone to have come back
                // from. It matters beyond the missing segment, because Lost
                // subtracts Recovered - treat Year 1 as having an empty one and
                // its Lost comes out 4.5% against the macro's 35.3%.
                if (y >= 2) {
                    out[P + 'Recovered'] = share('Recovered');
                    out[P + 'RecoveredMedian'] = djMedian('Recovered');
                    out[P + 'RecoveredTotal'] = sumifs(ll, ret, 'Recovered', dj, 'Yes');
                }
                out[P + 'Lost'] = safe(function () {
                    if (out[P + 'Retained'] === '') throw 0;
                    return (1 - out[P + 'Retained']) - (num(out[P + 'Recovered']) || 0);
                });
                // Against the previous year's giving: what was lost is what
                // they last gave, not what they did not give this year.
                out[P + 'LostTotal'] = -sumifs(prev, dj, 'Yes', ret, 'Lost');
            })(djy);
        }

        // ---- Board ----------------------------------------------------------
        var board = C.col('Board Member?') || [];
        out.ThisFYBoardGiving = safe(function () { return sumifs(lastGiving, board, 'Yes'); });
        out.ThisFYBoardMedianGift = median(filterValues(lastGiving, [eq(board, 'Yes'), gt(lastGiving, 0)]));
        out.ThisFYBoardParticipation = safe(function () {
            var d = num(out.CurrentBoardMembers);
            if (!d) throw 0;
            return countifs(board, 'Yes', lastGiving, '>0') / d;
        });
        out.ThisFYBoardPercentageofTotalGiving = safe(function () {
            var t = sum(lastGiving);
            if (!t) throw 0;
            return num(out.ThisFYBoardGiving) / t;
        });

        out.BoDCheck = countifs(C.col('Board Member?') || [], 'Y*') === 0 ? 'Skip' : '';

        out._years = years;
        out.charts = computeCharts(G, C, params, out);

        // The five column totals under the slide 6 block, and the year-over-year
        // change between them. Slide 6 prints these above the bars.
        (function () {
            var rows = out.charts.slide6.rows, prior = null;
            for (var i = 0; i < out.charts.slide6.categories.length; i++) {
                var t = 0;
                for (var r = 0; r < rows.length; r++) t += num(rows[r].values[i]) || 0;
                out['TPRYear' + (i + 1) + 'Total'] = t;
                if (i > 0) out['TPRYear' + (i + 1) + 'Change'] = prior ? (t - prior) / prior : '';
                prior = t;
            }
        })();

        return out;
    }

    // ---- chart data ---------------------------------------------------------
    // SetChartRanges points eleven named ranges at blocks of the "For PPT" sheet,
    // and GeneratePPT copies each block into the chart's embedded workbook. The
    // blocks are reproduced here in the shape the charts consume, not in the
    // sheet's own row-and-column layout, which only exists to make the formulas
    // fill sideways.
    var CONSTITUENT_TYPES = ['Individual', 'Organization', 'Government', 'Foundation',
                             'Estate', 'Family Foundation', 'Corporation'];
    var LANDSCAPE = ['Individuals', 'Foundations', 'Bequests', 'Corporations'];

    // The order Analytics 2.0 lists constituent types in, which is not the
    // order the workbook holds them. It runs down the constituency table, down
    // the labels beside the average and median gift bars, and the first three
    // against the last four are the two slides either side of the table's
    // rule. alford_deck_fill names the same list for the shapes it addresses;
    // test/alford/branches.js checks the two still agree.
    var CONSTITUENCY_ORDER = ['Individual', 'Family Foundation', 'Estate',
                              'Foundation', 'Corporation', 'Organization', 'Government'];

    // Giving by a person rather than an institution: the first three of the
    // order above. The gift-level distributions are about how much people
    // give, so a corporate cheque sitting in the same band as a major donor's
    // legacy would read as the same behaviour when it is not.
    var PRIVATE_TYPES = CONSTITUENCY_ORDER.slice(0, 3);

    // Counts out of a hundred that total exactly a hundred.
    //
    // The donor journey paints one figure per cent of a cohort, so the five
    // statuses have to fill the grid: round each down, then hand the spare
    // figures to the largest remainders. Rounding each to nearest
    // independently would leave 99 or 101 and a grid with a hole in it or a
    // figure too many.
    //
    // Only the fractional parts compete for the spares, so a status can gain
    // at most one, which is why it is safe to mark each as spent.
    function per100(counts) {
        var total = 0, i;
        for (i = 0; i < counts.length; i++) total += counts[i];
        if (!total) return counts.map(function () { return 0; });

        var out = [], rem = [], used = 0;
        for (i = 0; i < counts.length; i++) {
            var exact = counts[i] / total * 100;
            var down = Math.floor(exact);
            out.push(down); rem.push(exact - down); used += down;
        }
        for (var k = used; k < 100; k++) {
            var best = 0;
            for (i = 1; i < rem.length; i++) if (rem[i] > rem[best]) best = i;
            out[best]++; rem[best] = -1;
        }
        return out;
    }

    // Gift levels for slides 8-10.
    //
    // Each level is its lower bound, inclusive; the upper bound is the next
    // level's lower bound, exclusive. The workbook instead had an exclusive
    // lower and an inclusive upper, so every round boundary amount - $250,
    // $500, $1,000 - belonged to no level at all and simply vanished from these
    // charts. On one real client that was 826 donors, 5.6% of the file, and it
    // hit the commonest amounts people give hardest. Closed here deliberately:
    // these charts no longer agree with decks built before this change.
    //
    // The labels are written out rather than derived so a standard threshold
    // produces exactly the strings the deck has always shown, spacing quirks
    // and all. Only a level that the threshold splits gets a generated label.
    //
    // Every level is charted, including ones no donor is in. Do not trim them.
    // A band sitting empty between two that are not - no donors at all between
    // $500k and $1M, say - is the chart saying something, and it is the kind of
    // hole in a giving pyramid these slides exist to show. An empty row reads
    // like a rendering fault and is not one.
    var GIFT_LEVELS = [
        { label: '$249 & Below',     from: 0 },
        { label: '$250 - $499',      from: 250 },
        { label: '$500 - $999',      from: 500 },
        { label: '$1k  - $4.9k',     from: 1000 },
        { label: '$5k - $9.9k',      from: 5000 },
        { label: '$10k  - $24.9k',   from: 10000 },
        { label: '$25k  - $49.9k',   from: 25000 },
        { label: '$50k  - $99.9k',   from: 50000 },
        { label: '$100k  - $499.9k', from: 100000 },
        { label: '$500k  - $999.9k', from: 500000 },
        { label: '$1M & Above',      from: 1000000 }
    ];

    // $250, $15k, $1.5M - the way the existing labels write an amount.
    function shortMoney(n) {
        function trim(x) { return String(Math.round(x * 10) / 10); }
        if (n >= 1000000) return '$' + trim(n / 1000000) + 'M';
        if (n >= 1000) return '$' + trim(n / 1000) + 'k';
        return '$' + Math.round(n);
    }
    // The top of a level whose next level starts at `to`. Written the way the
    // sheet writes it: $499 under a thousand, $24.9k above, $1.9M above that.
    // The step down has to match the scale the result is shown at, or it
    // rounds straight back to the boundary it is meant to sit below - a
    // hundred under $2M is still $2M to one decimal place.
    function levelTop(to) {
        if (to <= 1000) return shortMoney(to - 1);
        if (to <= 1000000) return shortMoney(to - 100);
        return shortMoney(to - 100000);
    }

    // The ladder, with the major-gift threshold guaranteed to be one of its
    // boundaries.
    //
    // The ladder alone cannot do that. A $15,000 threshold falls inside the
    // $10k-$24.9k level, and cutting at the nearest edge put everyone from
    // $10,000 to $14,999 - below the threshold - on the Major Gifts slide. So
    // the level the threshold lands inside is split in two at the threshold,
    // and both halves keep round edges because the threshold itself is the only
    // new edge. A threshold already on a boundary changes nothing.
    function levelsFor(threshold) {
        var t = num(threshold);
        var out = GIFT_LEVELS.map(function (lv) { return { label: lv.label, from: lv.from }; });
        if (t === null || t <= 0) return out;
        for (var i = 0; i < out.length; i++) {
            if (out[i].from === t) return out;          // already a boundary
            if (out[i].from > t) break;
        }
        var at = -1;
        for (var j = 0; j < out.length; j++) if (out[j].from < t) at = j;
        if (at < 0) return out;
        var upper = out[at + 1] ? out[at + 1].from : null;
        var lower = out[at].from;
        var split = [
            { label: (lower === 0 ? levelTop(t) + ' & Below'
                                  : shortMoney(lower) + ' - ' + levelTop(t)), from: lower },
            { label: (upper === null ? shortMoney(t) + ' & Above'
                                     : shortMoney(t) + ' - ' + levelTop(upper)), from: t }
        ];
        out.splice(at, 1, split[0], split[1]);
        return out;
    }

    function fyLabel(y) { return 'FY' + String(y).slice(-2); }

    // TEXT(n,"#,###") and TEXT(n,"$#,###") as the label formulas use them.
    function commas(n) {
        var v = Math.round(num(n) || 0);
        return String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function computeCharts(G, C, params, v) {
        var endYear = v.EndYear, startYear = v.StartYear, dataYears = num(v.DataYears) || 0;
        var types = C.col('Constituent Type') || [];
        var giftFY = G.col('Gift FY') || [];
        var giftAmt = G.col('Gift Amount') || [];
        var giftMonth = G.col('Gift Month') || [];
        var ch = {};
        function giving(y) { return C.col(String(y)) || []; }
        function retention(y) { return C.col(String(y) + ' Retention') || []; }

        // Slide 4 - revenue and donors by fiscal year. The split is the sheet's:
        // anything a single donor gave that is 30% or more of the whole year sits
        // in its own series so one transformational gift cannot flatten the rest.
        (function () {
            var labels = [], rest = [], large = [], donors = [];
            for (var y = endYear - dataYears + 1; y <= endYear; y++) {
                var col = giving(y), total = sum(col);
                var big = sumifs(col, col, '>=' + (total * 0.3));
                labels.push(fyLabel(y));
                large.push(big);
                rest.push(total - big);
                donors.push(countifs(col, '>0'));
            }
            ch.slide4 = { categories: labels, rest: rest, large: large, donors: donors };
        })();

        // Average and median giving by constituent type, with an Overall row
        // above the seven types.
        //
        // One observation per donor per year, which is what 1.0 measured and
        // what the deck keeps: a constituent who gave twelve monthly gifts
        // counts once, at the sum of them. So these read the per-year columns
        // of Constituent Data, each of which holds a constituent's total for
        // that year, and count only the years they actually gave in.
        //
        // The change from 1.0 is the period. It read last year's column alone;
        // this pools every year the analysis covers, which is what "Entire
        // Dataset" on the slide means.
        //
        // Bounded to those years rather than to the file. A client whose
        // current year is part way through uploads gifts for it, and that year
        // is excluded everywhere else in the deck - the constituency table,
        // the revenue chart and the gift levels all stop at EndYear. Reading
        // the year columns bounds it for free, since Constituent Data only
        // carries the reported years; the gift rows do not, and on one real
        // file they held a sixth year worth $1,040,949 against $4,569,078 for
        // the five reported.
        (function () {
            var buckets = Object.create(null), all = [];
            CONSTITUENCY_ORDER.forEach(function (t) { buckets[t] = []; });
            for (var y = startYear; y <= endYear; y++) {
                var col = giving(y);
                for (var r = 0; r < col.length; r++) {
                    var amt = num(col[r]);
                    // A year a donor gave nothing in is not an observation of
                    // what they give; it would otherwise drag every average
                    // towards zero by however long the window is.
                    if (amt === null || !(amt > 0)) continue;
                    all.push(amt);
                    var t = String(types[r] === null || types[r] === undefined ? '' : types[r]).trim();
                    if (buckets[t]) buckets[t].push(amt);
                }
            }
            function avgOf(a) { return a.length ? sum(a) / a.length : 0; }
            function medOf(a) { var m = median(a); return m === '' ? 0 : m; }

            // The bars plot bottom to top, so the chart's categories run the
            // reverse of the labels down the side of the slide: Government
            // first, Overall last.
            var order = CONSTITUENCY_ORDER.slice().reverse().concat(['Overall']);
            ch.slide4b = {
                categories: order,
                average: order.map(function (t) { return avgOf(t === 'Overall' ? all : buckets[t]); }),
                median:  order.map(function (t) { return medOf(t === 'Overall' ? all : buckets[t]); })
            };
        })();

        // Slide 5 - transactions per month over the last three years, the months
        // ordered from the start of the fiscal year rather than from January.
        (function () {
            var fyIdx = typeof params.fyStartMonth === 'number'
                ? params.fyStartMonth - 1 : MONTHS.indexOf(String(params.fyStartMonth));
            if (fyIdx < 0) fyIdx = 0;
            var months = [], series = [[], [], []], yrs = [endYear - 2, endYear - 1, endYear];
            for (var m = 0; m < 12; m++) {
                var mi = (fyIdx + m) % 12;
                months.push(MONTHS[mi].slice(0, 3));
                for (var s = 0; s < 3; s++) {
                    series[s].push(countifs(giftFY, yrs[s], giftMonth, mi + 1));
                }
            }
            ch.slide5 = { categories: months, years: yrs, series: series };
        })();

        // Slide 6 - revenue by constituency over five years. A type with nothing
        // in any year is left blank so the chart can drop the series entirely.
        (function () {
            var labels = [], cols = [];
            for (var y = endYear - 4; y <= endYear; y++) { labels.push(fyLabel(y)); cols.push(giving(y)); }
            var rows = [];
            for (var t = 0; t < CONSTITUENT_TYPES.length; t++) {
                var vals = [];
                for (var i = 0; i < cols.length; i++) {
                    var s = sumifs(cols[i], types, CONSTITUENT_TYPES[t]);
                    vals.push(s === 0 ? '' : s);
                }
                rows.push({ type: CONSTITUENT_TYPES[t], values: vals });
            }
            ch.slide6 = { categories: labels, rows: rows };
        })();

        // Slide 7 - last year's mix against the national Giving USA breakdown.
        // A source with nothing raised writes the literal "#N/A", which is how the
        // sheet tells the chart to leave a gap rather than plot a zero.
        (function () {
            var br = G.col('National Breakdown') || [], totals = [], grand = 0;
            for (var i = 0; i < LANDSCAPE.length; i++) {
                var s = sumifs(giftAmt, br, LANDSCAPE[i], giftFY, endYear);
                totals.push(s); grand += s;
            }
            var share = totals.map(function (s) {
                return s === 0 ? '#N/A' : (grand ? s / grand : '');
            });
            ch.slide7 = { categories: LANDSCAPE.slice(), values: share };
        })();

        // Donor counts by gift level for three years, split at the major gift
        // threshold across three slides. Each bar carries a label of the count
        // and the dollars behind it.
        //
        // Analytics 2.0 restricts these to private giving - individuals,
        // family foundations and estates - which is what the slides now say
        // they show: "All Individual & FF Donors", and the same two below it
        // either side of the threshold. Institutional giving has its own slide
        // now and does not belong in a distribution of personal gift sizes,
        // where one corporate cheque sits in the same band as a major donor's
        // legacy and reads as the same behaviour.
        //
        // The count and the dollars have to be filtered the same way. They
        // were not before: the count separated individuals and family
        // foundations from everyone else and then added them back together,
        // while the dollars were taken over the whole file. The sum of all
        // three was right, so nothing showed, but the halves were never used.
        (function () {
            var yrs = [endYear - 2, endYear - 1, endYear], cols = yrs.map(giving);
            var ladder = levelsFor(params.threshold);
            var levels = ladder.map(function (lv, li) {
                // Lower bound inclusive, upper exclusive and taken from the next
                // level, so every amount lands in exactly one level - the round
                // boundary ones and the ones carrying cents alike. The top level
                // has no upper bound at all rather than a large pretend one.
                var lo = '>=' + lv.from;
                var next = ladder[li + 1];
                var hi = next ? ['<' + next.from] : [];
                var per = [];
                for (var i = 0; i < 3; i++) {
                    var col = cols[i], band = hi.length ? [col, hi[0]] : [];
                    var count = 0, dollars = 0;
                    PRIVATE_TYPES.forEach(function (t) {
                        count += countifs.apply(null, [types, t, col, lo].concat(band));
                        dollars += sumifs.apply(null, [col, types, t, col, lo].concat(band));
                    });
                    per.push({
                        count: count,
                        label: dollars === 0 ? '' : commas(count) + ' ($' + commas(dollars) + ')'
                    });
                }
                return { label: lv.label, years: per };
            });
            ch.slide8 = { years: yrs, levels: levels,
                          thresholdIndex: thresholdLevelIndex(params.threshold) };
        })();

        // Slide 14 - retention rate by year: last year's donors who gave again,
        // over the donors there were to retain.
        (function () {
            var labels = [], rates = [];
            for (var y = startYear + 1; y <= endYear; y++) {
                labels.push(fyLabel(y));
                rates.push(safe(function () {
                    var d = countifs(giving(y - 1), '>0');
                    if (!d) throw 0;
                    return countifs(retention(y), 'Retained*') / d;
                }));
            }
            ch.slide14 = { categories: labels, values: rates };
        })();

        // Slide 15 - retention by gift level: of the donors in a band one year, the
        // share who were in the same band the next.
        (function () {
            var BANDS = [
                { label: '$500 - $999',   from: 500,    to: 999.99 },
                { label: '$1k - $4.9k',   from: 1000,   to: 4999.99 },
                { label: '$5k - $9.9k',   from: 5000,   to: 9999.99 },
                { label: '$10k - $24.9k', from: 10000,  to: 24999.99 },
                { label: '$25k - $99.9k', from: 25000,  to: 99999.99 },
                { label: '$100k+',        from: 100000, to: null }
            ];
            var yrs = [endYear - 2, endYear - 1, endYear], labels = yrs.map(fyLabel);
            var rows = BANDS.map(function (b) {
                var vals = yrs.map(function (y) {
                    var prior = giving(y - 1), cur = giving(y);
                    var r = safe(function () {
                        var d = b.to === null
                            ? countifs(prior, '>=' + b.from)
                            : countifs(prior, '>=' + b.from, prior, '<=' + b.to);
                        if (!d) throw 0;
                        var n = b.to === null
                            ? countifs(prior, '>=' + b.from, cur, '>=' + b.from)
                            : countifs(prior, '>=' + b.from, prior, '<=' + b.to,
                                       cur, '>=' + b.from, cur, '<=' + b.to);
                        return n / d;
                    });
                    return r === 0 ? '' : r;
                });
                return { label: b.label, values: vals };
            });
            ch.slide15 = { categories: labels, rows: rows };
        })();

        // Slide 16 - new, retained and recovered donors by year, and their total.
        (function () {
            var labels = [], fresh = [], kept = [], back = [], all = [];
            for (var y = startYear + 1; y <= endYear; y++) {
                var ret = retention(y);
                var a = countifs(ret, 'New Donor'), b = countifs(ret, 'Retained*'), c = countifs(ret, 'Recovered');
                labels.push(fyLabel(y)); fresh.push(a); kept.push(b); back.push(c);
                all.push(a + b + c === 0 ? '' : a + b + c);
            }
            ch.slide16 = { categories: labels, newDonors: fresh, retained: kept, recovered: back, total: all };
        })();

        // The donor journey: one cohort followed year by year, a hundred
        // figures a slide, one figure for one per cent of it.
        //
        // The cohort is whoever gave in the base year. Every year after it,
        // each of them is in exactly one of five states, measured against the
        // year before rather than against the base year - gave more, gave the
        // same, gave less, came back after a year away, or lapsed. That is a
        // partition, so the five always total the cohort, and the per-100
        // counts always total 100.
        //
        // This is a different measure from the one the three doughnut slides
        // carried, which divided everything by the base-year count without
        // partitioning it and so could read 113%. The two decks will not agree
        // on these slides, and should not.
        //
        // Lapsed absorbs both 'Lost' and 'Non-Donor': someone who lapsed in
        // year two and stayed away in year three reads as a non-donor in year
        // three's retention column and is still lapsed. Without that the five
        // would not sum.
        (function () {
            var slides = Math.min(dataYears || 0, 6);
            if (slides < 2) { ch.journey = null; return; }
            var n = slides - 1;                       // follow-up years
            var years = [];
            for (var k = n; k >= 0; k--) years.push(endYear - k);

            var base = giving(years[0]);
            var inCohort = base.map(function (x) { return (num(x) || 0) > 0; });
            var cohort = inCohort.reduce(function (a, b) { return a + (b ? 1 : 0); }, 0);
            if (!cohort) { ch.journey = null; return; }

            // 0 gave more, 1 gave the same, 2 gave less, 3 came back, 4 lapsed.
            var STATUS = { 'Retained - Increase': 0, 'Retained': 1,
                           'Retained - Decrease': 2, 'Recovered': 3 };

            var out = {
                years: years.map(fyLabel),
                donors: [],
                counts: [],      // per-100, summing to 100, for t >= 1
                medians: [],     // per status, for t >= 1
                lift: [], loss: [],
                benchmark: Math.round(NATIONAL.retentionBenchmark),
                cohort: cohort
            };

            for (var t = 0; t <= n; t++) {
                var col = giving(years[t]);
                var gave = 0;
                for (var r = 0; r < inCohort.length; r++) {
                    if (inCohort[r] && (num(col[r]) || 0) > 0) gave++;
                }
                out.donors.push(gave);
                if (t === 0) { out.counts.push(null); out.medians.push(null);
                               out.lift.push(0); out.loss.push(0); continue; }

                var ret = C.col(String(years[t]) + ' Retention') || [];
                var ll = C.col(String(years[t]) + ' Lift/Loss') || [];
                var raw = [0, 0, 0, 0, 0], pot = [[], [], [], []];
                var lift = 0, loss = 0;
                for (var i = 0; i < inCohort.length; i++) {
                    if (!inCohort[i]) continue;
                    var key = String(ret[i] === null || ret[i] === undefined ? '' : ret[i]).trim();
                    var s = STATUS[key];
                    if (s === undefined) s = 4;
                    raw[s]++;
                    var amt = num(col[i]);
                    if (s < 4 && amt !== null && amt > 0) pot[s].push(amt);
                    var d = num(ll[i]);
                    if (d !== null) { if (s === 0 || s === 3) lift += d; else if (s === 2 || s === 4) loss += d; }
                }
                out.counts.push(per100(raw));
                out.medians.push(pot.map(function (a) { var m = median(a); return m === '' ? null : m; }));
                out.lift.push(lift);
                out.loss.push(-loss);           // reported as a positive number
            }

            // The base year's own three figures.
            out.baseTotal = 0;
            var baseVals = [], majors = 0, threshold = num(params.threshold);
            for (var b = 0; b < inCohort.length; b++) {
                if (!inCohort[b]) continue;
                var amt2 = num(base[b]) || 0;
                out.baseTotal += amt2;
                baseVals.push(amt2);
                if (threshold !== null && amt2 >= threshold) majors++;
            }
            var bm = median(baseVals);
            out.baseMedian = bm === '' ? 0 : bm;
            out.baseMajor = majors;
            ch.journey = out;
        })();

        // Slide 17 - board giving over three years. Participation needs the board's
        // size, which is typed in rather than derived, so it is blank without it.
        (function () {
            var board = C.col('Board Member?') || [];
            var size = num(params.boardMemberNumber);
            var labels = [], share = [], part = [], total = [];
            for (var y = endYear - 2; y <= endYear; y++) {
                var col = giving(y), given = safe(function () { return sumifs(col, board, 'Yes'); }, 0);
                labels.push(fyLabel(y));
                total.push(given);
                share.push(safe(function () {
                    var t = sum(col);
                    if (!t) throw 0;
                    return given / t;
                }, 0));
                part.push(safe(function () {
                    if (!size) throw 0;
                    return countifs(board, 'Yes', col, '>0') / size;
                }, 0));
            }
            ch.slide17 = { categories: labels, share: share, participation: part, total: total };

            // Analytics 2.0's board slide: three cards each with a figure, a
            // change against last year and a sparkline behind it, and one
            // person drawn per board member.
            //
            // Six years of sparkline, or the whole dataset where that is
            // shorter - a client with four years gets four points rather than
            // two empty ones.
            var span = Math.min(dataYears || 0, 6);
            var byYear = { years: [], total: [], median: [], share: [] };
            for (var sy = endYear - span + 1; sy <= endYear; sy++) {
                var c2 = giving(sy);
                byYear.years.push(fyLabel(sy));
                byYear.total.push(safe(function () { return sumifs(c2, board, 'Yes'); }, 0));
                byYear.median.push((function () {
                    var m = median(filterValues(c2, [eq(board, 'Yes'), gt(c2, 0)]));
                    return m === '' ? 0 : m;
                })());
                byYear.share.push(safe(function () {
                    var t2 = sum(c2);
                    if (!t2) throw 0;
                    return sumifs(c2, board, 'Yes') / t2;
                }, 0));
            }
            // The board's size is typed in rather than derived, because a
            // board member who gave nothing is still a board member and the
            // file only knows the ones who gave. Without it there is no
            // denominator and no row of people to draw.
            var gave = countifs(board, 'Yes', giving(endYear), '>0');
            ch.board = {
                years: byYear.years, total: byYear.total,
                median: byYear.median, share: byYear.share,
                size: size || 0,
                // A file naming more board donors than the board has is the
                // typed-in number being wrong, not the file; showing more
                // people than the board holds would be worse than capping.
                gave: size ? Math.min(gave, size) : gave,
                participation: size ? Math.min(gave, size) / size : ''
            };
        })();

        // One event a slide, its revenue over the last five fiscal years split
        // into gift revenue and sponsorship - the two the 2.0 chart stacks.
        //
        // Five years, the same five the constituency slides show, rather than
        // the ten 1.0 plotted and then trimmed back to wherever the event
        // started. Two events on neighbouring slides now cover the same span
        // and can be read against each other.
        //
        // An event with no sponsorship revenue, or none that was mapped as
        // such, gets a chart of gift revenue alone rather than a flat second
        // band; the same the other way round, for an event that is entirely
        // sponsorship.
        (function () {
            var ev = G.col('Event') || [];
            // A file whose event revenue was never split - mapped before the
            // split existed, or on a run that did not offer it - is treated as
            // all gift revenue rather than as none of anything, so the chart
            // still draws.
            //
            // Tested on the values rather than on the column being there. The
            // column is written for every client now; it is only filled in on
            // the runs that asked, so its presence says nothing.
            var kind = G.col('Event Revenue Type') || [];
            var hasKind = kind.some(function (x) {
                return x !== null && x !== undefined && String(x).trim() !== '';
            });
            var years = [];
            for (var y = endYear - 4; y <= endYear; y++) years.push(y);
            for (var n = 1; n <= 3; n++) {
                (function (n) {
                    var name = v['Event' + n + 'Name'] || '';
                    function band(which) {
                        return years.map(function (y) {
                            if (y < startYear) return '';
                            // An unnamed event matches nothing. Zeros rather
                            // than blanks, because the slide is dropped later
                            // on the empty name and a blank series would read
                            // as an event that simply raised nothing.
                            if (!name) return 0;
                            if (!hasKind) return which === 'Gift' ? sumifs(giftAmt, giftFY, y, ev, name) : 0;
                            return sumifs(giftAmt, giftFY, y, ev, name, kind, which);
                        });
                    }
                    var gift = band('Gift'), sponsor = band('Sponsorship');
                    var any = function (a) { return a.some(function (x) { return num(x); }); };
                    ch['slide' + (17 + n)] = {
                        name: name,
                        categories: years.map(fyLabel),
                        gift: gift,
                        sponsorship: sponsor,
                        // What the slide can actually show. Both where both
                        // exist; the one that does where only one does; and
                        // gift alone for an event whose revenue was never
                        // split, so an older mapping still charts.
                        bands: (any(gift) || !any(sponsor)) ? (any(sponsor) ? ['gift', 'sponsorship'] : ['gift'])
                                                           : ['sponsorship'],
                        // Kept for the per-event figures beside the chart,
                        // which are about the event as a whole.
                        values: years.map(function (y, i) {
                            if (gift[i] === '' && sponsor[i] === '') return '';
                            return (num(gift[i]) || 0) + (num(sponsor[i]) || 0);
                        })
                    };
                })(n);
            }
        })();

        // Slide 21 - the two donor spotlights side by side over the same ten years.
        (function () {
            var sp = G.col('Spotlights') || [];
            var year = [];                       // plain years here too
            for (var y = endYear - 9; y <= endYear; y++) year.push(y);
            var series = [1, 2].map(function (n) {
                var name = v['Spotlight' + n + 'Name'] || '';
                return {
                    name: name,
                    // An exact match, as the sheet does it: a constituent tagged
                    // with two spotlights at once is counted under neither.
                    values: year.map(function (y) {
                        if (y < startYear) return '';
                        if (!name) return 0;
                        return sumifs(giftAmt, giftFY, y, sp, name);
                    })
                };
            });
            ch.slide21 = { categories: year, series: series };
        })();

        return ch;
    }

    // Where slide 9 starts and slide 10 stops: the first level at or above the
    // threshold. Slide 9 keeps the levels from it up, slide 10 the ones below.
    //
    // This was GET_THRESHHOLD_ROW, which found the level the threshold fell
    // inside and cut at that level's edge. Since levelsFor now guarantees the
    // threshold is itself an edge, the cut is exactly at the threshold and a
    // donor is on the Major Gifts slide if and only if they gave at least it.
    function thresholdLevelIndex(threshold) {
        var t = num(threshold);
        if (t === null || t <= 0) return 0;
        var ladder = levelsFor(t);
        for (var i = 0; i < ladder.length; i++) if (ladder[i].from >= t) return i;
        return ladder.length - 1;
    }

    // Which names fill the event or spotlight slots, and in which order.
    //
    // Only names that reached a gift are eligible. That is the rule
    // LoadEventData worked by - it read the Event column and took the first
    // three distinct values it found - and it is what makes slides 18 to 21
    // drop when there is nothing to put on them. A name with no gift behind it
    // would otherwise keep its slide and chart a flat zero.
    //
    // Case-folded, because LoadEventData and LoadSpotlightData key their
    // Scripting.Dictionary with CompareMode = 1, vbTextCompare, so "Spring
    // Gala" and "SPRING GALA" are one event to the macro. The first spelling
    // seen is the one kept and the one every later SUMIFS is given, which is
    // right: Excel matches criteria case-insensitively too, so the variants
    // aggregate under it. uniqueTagged folds constituent IDs the same way.
    //
    // `preferred` sets the order. Without it the names come back in gift-row
    // order, which is what the macro did and is arbitrary - on one test file
    // the three events sat in the data as 3, 2, 1, so the deck led with the
    // third. The mapper has the order its user typed them in and passes it, so
    // slide 18 is the first event they entered. Preferred names the data does
    // not have are dropped, not charted empty; names the data has that are not
    // preferred are dropped too, because the mapper wrote that column from the
    // same list and anything else is not a name the user chose.
    function presentInOrder(col, preferred, limit) {
        var seen = Object.create(null), found = [];
        for (var i = 0; i < (col || []).length; i++) {
            var v = String(col[i] === null || col[i] === undefined ? '' : col[i]).trim();
            if (!v) continue;
            var k = v.toLowerCase();
            if (seen[k]) continue;
            seen[k] = true; found.push(v);
        }
        if (!preferred || !preferred.length) return found.slice(0, limit);

        var rank = Object.create(null);
        for (var p = 0; p < preferred.length; p++) {
            var pk = String(preferred[p] === null || preferred[p] === undefined ? '' : preferred[p])
                .trim().toLowerCase();
            if (pk && rank[pk] === undefined) rank[pk] = p;
        }
        return found
            .filter(function (v) { return rank[v.toLowerCase()] !== undefined; })
            .sort(function (a, b) { return rank[a.toLowerCase()] - rank[b.toLowerCase()]; })
            .slice(0, limit);
    }

    // ---- benchmark figures -------------------------------------------------
    // One row per fiscal year the Constituent Data has a column for, which is
    // every year up to the last full one and none after (the run's own rule).
    // fy is the year the fiscal year ends in, as the columns are named. The
    // contract is monitor/EVENTS.md, "Benchmark records".
    //
    // Each figure is worked out the way the deck works out its own last-year
    // figure, so the benchmark for a client's last year is the number on its
    // slide: medianGift and giftsUnder250Share are per donor, of a donor's
    // giving that year (TotalMedianGift, LYSmallGiftPercentage), and a major
    // donor is one whose year's giving reaches the threshold. A figure the run
    // cannot know is left out, never sent as 0: the year before a client's
    // first has no retention, a client with no board list has no board
    // figures, and consecutive-year donors and fundraising expenses are only
    // known for the last year.
    var NAMED_TYPES = { 'Individual': 'revenueIndividuals', 'Foundation': 'revenueFoundations',
        'Family Foundation': 'revenueFoundations', 'Corporation': 'revenueCorporations',
        'Organization': 'revenueOrganizations' };
    function benchmarkYears(giftTable, consTable, params) {
        var G = giftTable instanceof Table ? giftTable : new Table(giftTable.columns, giftTable.rows);
        var C = consTable instanceof Table ? consTable : new Table(consTable.columns, consTable.rows);
        params = params || {};
        var years = [];
        for (var i = 0; i < C.columns.length; i++) {
            if (/^(19|20)\d\d$/.test(String(C.columns[i]))) years.push(Number(C.columns[i]));
        }
        years.sort(function (a, b) { return a - b; });
        if (!years.length) return [];
        var last = years[years.length - 1];
        var types = C.col('Constituent Type') || [];
        var board = C.col('Board Member?') || [];
        var hasBoard = countifs(board, 'Y*') > 0;
        var threshold = num(params.threshold);
        var gFy = G.col('Gift FY') || [], gAmt = G.col('Gift Amount') || [];
        var giftsIn = {};
        for (var g = 0; g < gFy.length; g++) {
            var a = num(gAmt[g]);
            if (a !== null && a > 0) giftsIn[gFy[g]] = (giftsIn[gFy[g]] || 0) + 1;
        }
        // Whole numbers stay whole; money and rates keep their cents and
        // four places, which is all a percentile needs.
        function money(x) { return Math.round(x * 100) / 100; }
        function rate(x) { return Math.round(x * 10000) / 10000; }
        // A figure goes in only when it is a finite number: safe() answers ''
        // for a division by nothing, and that is "unknown", not zero.
        function put(row, k, v) { if (typeof v === 'number' && isFinite(v) && v >= 0) row[k] = v; }

        return years.map(function (y) {
            var row = { fy: y };
            var giving = C.col(String(y)) || [];
            var ret = C.col(y + ' Retention');
            var prev = C.col(String(y - 1));
            var donors = countifs(giving, '>0');
            if (!donors) return row;
            var revenue = sumifs(giving, giving, '>0');
            put(row, 'revenue', money(revenue));
            put(row, 'donors', donors);
            put(row, 'gifts', giftsIn[y] || giftsIn[String(y)]);
            put(row, 'medianGift', median(giving));
            put(row, 'avgGiftPerDonor', money(revenue / donors));
            put(row, 'giftsUnder250Share', rate(countifs(giving, '>0', giving, '<250') / donors));
            // The top 1% by the year's giving, rounded up, as the deck does.
            var top = Math.ceil(donors * 0.01), v = nums(giving).sort(function (p, q) { return q - p; }), t = 0;
            for (var k = 0; k < top && k < v.length; k++) t += v[k];
            put(row, 'top1PctShare', rate(t / revenue));
            if (ret && prev) {
                function n(status) { return countifs(ret, status, giving, '>0'); }
                function avg(status) {
                    var c = n(status);
                    return c ? money(sumifs(giving, ret, status, giving, '>0') / c) : '';
                }
                var before = countifs(prev, '>0');
                put(row, 'retentionRate', before ? rate(countifs(ret, 'Retained*') / before) : '');
                put(row, 'newDonors', n('New Donor'));
                put(row, 'retainedDonors', n('Retained*'));
                put(row, 'recoveredDonors', n('Recovered'));
                put(row, 'avgGiftNew', avg('New Donor'));
                put(row, 'avgGiftRetained', avg('Retained*'));
                put(row, 'avgGiftRecovered', avg('Recovered'));
                put(row, 'upgradedDonors', countifs(ret, 'Retained - Increase'));
                put(row, 'downgradedDonors', countifs(ret, 'Retained - Decrease'));
            }
            if (threshold !== null && threshold > 0) {
                put(row, 'majorThreshold', threshold);
                put(row, 'majorDonors', countifs(giving, '>=' + threshold));
                put(row, 'majorRevenue', money(sumifs(giving, giving, '>=' + threshold)));
            }
            put(row, 'major10kDonors', countifs(giving, '>=10000'));
            put(row, 'major10kRevenue', money(sumifs(giving, giving, '>=10000')));
            if (hasBoard) {
                put(row, 'boardDonors', countifs(board, 'Yes', giving, '>0'));
                put(row, 'boardRevenue', money(sumifs(giving, board, 'Yes', giving, '>0')));
            }
            var byType = { revenueIndividuals: 0, revenueFoundations: 0, revenueCorporations: 0,
                           revenueOrganizations: 0, revenueOther: 0 };
            for (var r = 0; r < giving.length; r++) {
                var amt = num(giving[r]);
                if (amt === null || amt <= 0) continue;
                byType[NAMED_TYPES[String(types[r] == null ? '' : types[r]).trim()] || 'revenueOther'] += amt;
            }
            for (var key in byType) put(row, key, money(byType[key]));
            if (y === last) {
                put(row, 'consecutive5Donors', countifs(C.col('Consecutive Year Donor') || [], 'Yes'));
                put(row, 'fundraisingExpenses', num(params.fundraisingExpenses));
            }
            return row;
        });
    }

    return { compute: compute, computeCharts: computeCharts, Table: Table, benchmarkYears: benchmarkYears,
             _internals: { median: median, countifs: countifs, sumifs: sumifs, matcher: matcher,
                           giftLevels: GIFT_LEVELS, levelsFor: levelsFor,
                           thresholdLevelIndex: thresholdLevelIndex,
                           presentInOrder: presentInOrder,
                           constituencyOrder: CONSTITUENCY_ORDER,
                           privateTypes: PRIVATE_TYPES, per100: per100 } };
}));
