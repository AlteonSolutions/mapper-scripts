/*
 * alford_deck_fill.js — what GeneratePPT and FinishUp do, without PowerPoint.
 *
 * alford_ppt_compute produces the numbers; alford_deck opens the template and
 * edits its XML. This is the part in between: which number goes in which shape,
 * in which format, on which slide, and which slides come out at the end.
 *
 * The slide numbers below are the template's, and they stay the template's all
 * the way through: slides are deleted last, in one pass, so nothing above has to
 * track a shifting index the way the macro did.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AlfordDeckFill = factory();
}(typeof self !== 'undefined' ? self : this, function () {

    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
                  'July', 'August', 'September', 'October', 'November', 'December'];

    var GREEN = '006E63', RED = 'C00000';

    // The ceiling for a bar's data label. The macro had none worth the name: it
    // searched down from 18pt, so a label that already fitted was blown up to
    // 18 regardless of what the designer set, which is how a 6pt label became a
    // 15pt one. Eleven matches the legend and axis text on these slides.
    var MAX_LABEL_SIZE = 11;

    // ---- where each thing lives in the template -----------------------------
    // Slide numbers were written into every op, which was fine while the deck
    // held still. Analytics 2.0 moved almost all of them - the giving
    // landscape went from 7 to 5, the gift levels from 8-10 to 14-16, what was
    // one slide of revenue and average gift became 11 and 12 - so they are
    // named here once and the ops read the name. A future deck revision is
    // then this block, not a hunt through 137 call sites.
    //
    // test/alford/shapenames.js checks every one of them against the template.
    var S = {
        title:            1,   // 1.0 slide 1
        about:            3,   // was 2
        takeaways:        4,   // was 3
        landscape:        5,   // was 7
        constituency:     7,   // was 6
        constituencyIndFF:   8,   // new in 2.0
        constituencyInst:    9,   // new in 2.0
        constituencyTable:  10,   // new in 2.0
        revenueByFY:     11,   // was 4, together with avgMedianGift
        avgMedianGift:   12,   // was 4
        transactions:    13,   // was 5
        giftLevelAll:    14,   // was 8
        giftLevelMajor:  15,   // was 9
        giftLevelBelow:  16,   // was 10
        journey:        [17, 18, 19, 20, 21, 22],   // was 11-13, redesigned
        retention:       23,   // was 14
        retentionByLevel: 24,  // was 15
        comparison:      25,   // new: added by the template build, 30 Dec 2026
        analysisOfDonors: 26,  // was 16
        board:           27,   // was 17, redesigned
        events:         [28, 29, 30],   // was 18-20; 30 is new
        spotlights:      31,   // was 21
        maps: { all: 32, major: 33, regional: 34, local: 35 }   // was 22-25
    };

    // ---- what 2.0 does not fill yet -----------------------------------------
    // These slides are new or redesigned and their numbers are not computed
    // yet. A slide left unfilled keeps the template's sample data - another
    // organisation's 1,284 donors and $3.8M - so they come out of the deck
    // rather than going to a client reading as fact. Every op aimed at one is
    // skipped, and the slide is deleted at the end with the rest.
    //
    // Each comes off this list as it is built:
    //
    //   8, 9    revenue from Individuals/FF/Estate and from institutions:
    //           the same chart as 7 filtered two ways, series matched by name
    //   10      the same five years as a table, which the deck layer cannot
    //           write yet
    //   12      average and median gift over the entire dataset rather than
    //           last year, with an Overall row above the seven types
    //   14-16   gift levels, now Individual, Family Foundation and Estate
    //           only, still split at the major gift threshold
    //   17-22   the donor journey, a hundred figures per year against a
    //           cohort, replacing three doughnut slides
    //   26      board giving, cards with deltas and sparklines and one figure
    //           per board member
    //   27-29   event spotlights, each year now split into gift revenue and
    //           sponsorship
    // The order the 2.0 deck lists constituent types in, top to bottom on the
    // table and left to right through the chart series. It is not the order
    // the workbook holds them in, and the two splits either side of slide 10's
    // rule are the first three and the last four of it.
    var CONSTITUENCY_ORDER = ['Individual', 'Family Foundation', 'Estate',
                              'Foundation', 'Corporation', 'Organization', 'Government'];

    // Nothing left: every slide 2.0 redesigned is built. The list stays
    // because the next deck revision will want it again.
    var PENDING = [];
    function pending(slide) { return PENDING.indexOf(slide) >= 0; }

    var PENDING_SHAPES = [];

    // "Beyond the Totals", slide 4's third column: five metrics, each drawn
    // only where this client can supply what it needs. Three of the five rest
    // on inputs the upload did not used to carry - fundraising expense, a
    // count of relationship managers, and portfolio membership per donor - so
    // a client who gives none of them sees the column it had before.
    //
    // Each entry is its value shape, the label under it, and the computed
    // field. A metric with nothing behind it takes its own label off the slide
    // with it: a label over a blank reads as a fault rather than an omission.
    //
    // The last two carry the designer's own rule, from the note removed during
    // the template build - "if Clients don't track Portfolios or Moves
    // Management, automatically delete the last two Beyond the Totals
    // metrics". It needs no special case here: a client who tracks neither
    // leaves both fields empty, and empty is already what removes a metric.
    var BEYOND_THE_TOTALS = [
        { shape: 'BTT_CostToRaiseDollar',    label: 'TextBox 16', key: 'BTTCostToRaiseDollar',
          text: function (x) { return money2(x); } },
        { shape: 'BTT_MedianLifetimeValue',  label: 'TextBox 24', key: 'BTTMedianLifetimeValue',
          text: function (x) { return cur(x); } },
        { shape: 'BTT_RecurringGiftPct',     label: 'TextBox 54', key: 'BTTRecurringGiftPct',
          text: function (x) { return pct(x, 0); } },
        { shape: 'BTT_RelationshipManagers', label: 'TextBox 67', key: 'BTTRelationshipManagers',
          text: function (x) { return n0(x); } },
        { shape: 'BTT_DonorsInPortfolio',    label: 'TextBox 61', key: 'BTTDonorsInPortfolio',
          text: function (x) { return pct(x, 0); } }
    ];
    // What goes when none of the five is left: the column's heading, and the
    // rule that divides it from the panel beside it.
    var BTT_FRAME = ['TextBox 102', 'Straight Connector 119'];

    function num(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        var n = parseFloat(String(v).replace(/[$,%]/g, ''));
        return isFinite(n) ? n : null;
    }

    // VBA rounds half away from zero in these format calls, not half to even.
    function round(n, places) {
        var f = Math.pow(10, places || 0);
        var x = n * f;
        // nudge off the binary representation of an exact half before rounding
        var r = Math.round(Math.abs(x) + 1e-9) * (x < 0 ? -1 : 1);
        return r / f;
    }
    function group(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

    // Format(n, "#,###") - and like VBA, zero prints as nothing at all.
    function n0(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0);
        if (r === 0) return '';
        return (r < 0 ? '-' : '') + group(String(Math.abs(r)));
    }
    // Format(n, "$#,###") - the same, with a currency symbol and zero blank.
    function money0(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0);
        if (r === 0) return '';
        return (r < 0 ? '-$' : '$') + group(String(Math.abs(r)));
    }
    // FormatCurrency(n, 0) - zero prints as $0, and negatives are parenthesised.
    function cur(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0), s = '$' + group(String(Math.abs(r)));
        return r < 0 ? '(' + s + ')' : s;
    }
    // Format(n, "$#,##0.00") - two decimals, and zero prints as $0.00.
    function money2(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 2), s = Math.abs(r).toFixed(2), dot = s.indexOf('.');
        return (r < 0 ? '-$' : '$') + group(s.slice(0, dot)) + s.slice(dot);
    }
    // FormatPercent(x, d)
    function pct(v, d) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n * 100, d || 0);
        var s = Math.abs(r).toFixed(d || 0);
        var dot = s.indexOf('.');
        s = (dot < 0 ? group(s) : group(s.slice(0, dot)) + s.slice(dot));
        return (r < 0 ? '-' : '') + s + '%';
    }
    function fy(y) { return 'FY' + String(y).slice(-2); }

    // How many years of a window of `len` ending at EndYear fall before the
    // client's first year. Those years hold no data at all, so every cloud
    // deck starts its charts and table at the client's first year instead of
    // drawing them blank with a "$0" under them (Duke, December 2026, for
    // every brand; HF already did, at Mary's request). A year inside the
    // client's history that happens to be empty - an event that did not run
    // - is not trimmed. test/alford/firstyear.js holds every brand to it.
    function leadYears(v, len) {
        var end = num(v.EndYear), start = num(v.StartYear);
        if (end === null || start === null || !len) return 0;
        return Math.max(0, Math.min(len - 1, start - (end - len + 1)));
    }

    // The same rule where each year is a series rather than a bar: the last
    // three years side by side. True when the client's data starts later than
    // the year, so there is nothing to draw for it and nothing to name. The
    // series is dropped in place, so the years left keep their template
    // colours. As HF's.
    function beforeFirst(v, year) {
        var start = num(v.StartYear);
        return start !== null && num(year) !== null && num(year) < start;
    }
    // Under five years nobody can have given five years running, so the row
    // comes off (fiveYearRow) rather than reading " Donors"; at five or more,
    // none is "0 Donors". As HF's.
    function hasFiveYears(v) { return num(v.EndYear) - num(v.StartYear) >= 4; }

    // ---- constituency revenue, shared by slides 7 to 10 ---------------------
    // One year's revenue across a set of constituent types, and the change
    // against the year before it. Slides 7, 8 and 9 each total the types they
    // chart, and slide 10's table totals all of them, so all four come through
    // here and cannot drift apart.
    function constituencyRows(v) {
        var c = v.charts;
        return (c && c.slide6 && c.slide6.rows) || [];
    }
    function constituencyTotal(v, types, yearIdx) {
        var t = 0;
        constituencyRows(v).forEach(function (r) {
            if (types.indexOf(r.type) < 0) return;
            t += num(r.values[yearIdx]) || 0;
        });
        return t;
    }
    function constituencyChange(v, types, yearIdx) {
        if (yearIdx < 1) return '';
        var prior = constituencyTotal(v, types, yearIdx - 1);
        if (!prior) return '';
        return (constituencyTotal(v, types, yearIdx) - prior) / prior;
    }

    // ---- the shape map ------------------------------------------------------
    // One entry per write GeneratePPT makes. Kept as data so the whole deck can
    // be listed, diffed and tested without running any of it.
    //
    //   slide  template slide number
    //   shape  the <p:cNvPr name> on that slide
    //   token  replace this placeholder inside the shape instead of the whole text
    //   text   (values, slide) -> the string to write, or null to skip the write
    //   color  (values) -> "RRGGBB" to recolour the shape's runs
    function textOps() {
        var ops = [];
        function op(slide, shape, text, token, color) {
            ops.push({ slide: slide, shape: shape, text: text, token: token || null, color: color || null });
        }

        // Title slide
        op(S.title, 'Month & Year', function (v, o) {
            var d = o.now || new Date();
            return MONTHS[d.getMonth()] + ' ' + d.getFullYear();
        });
        op(S.title, 'ContactInfo', function (v) { return v.ReturnContact; }, 'xxx');
        op(S.title, 'ContactInfo', function (v) { return v.ReturnEmail; }, 'yyy');

        // About your analytics
        op(S.about, 'Fiscal Years Title', function (v) { return v.FYAnalyzed + ' Years'; });
        op(S.about, 'Constituents Title', function (v) { return n0(v.TotalUniqueDonors); });
        op(S.about, 'Fiscal Months Title', function (v) { return v.FYMonthRange; });

        // Takeaways. The right-hand "Beyond the Totals" panel is new in 2.0 and
        // needs inputs the upload does not carry yet, so its five BTT_ shapes
        // are deliberately not written here.
        op(S.takeaways, 'Client Name', function (v) { return v.ClientName; });
        op(S.takeaways, 'Takeaways Title', function (v) { return 'Takeaways from ' + fy(v.LastFY); });
        op(S.takeaways, 'Retained Donors Title', function (v) {
            return 'Comparison of Retained Donors ' + fy(v.LastFY - 1) + ' to ' + fy(v.LastFY);
        });
        op(S.takeaways, 'Unique Donors', function (v) { return n0(v.LYUniqueDonors); });
        op(S.takeaways, 'Total Raised', function (v) { return cur(v.LYTotalRaised); });
        op(S.takeaways, 'Retention Rate', function (v) { return pct(v.LYRetentionRate, 0); });
        op(S.takeaways, 'Top 1% Donor Revenue', function (v) { return cur(v.LYTop1PercentDonorRevenue) + ' in Revenue'; });
        op(S.takeaways, 'Small Gift Percentage', function (v) { return pct(v.LYSmallGiftPercentage, 0); });
        op(S.takeaways, '5 Year Donors', function (v) {
            return hasFiveYears(v) ? (n0(v.Donors5Years) || '0') + ' Donors' : null;
        });
        op(S.takeaways, 'Net Donor Gain', function (v) { return n0(v.DonorsIncreased); }, 'AAA');
        op(S.takeaways, 'Donor Increase Giving', function (v) { return cur(v.IncreasedGiving); });
        op(S.takeaways, 'Net Donor Loss', function (v) { return n0(v.DonorsDecreased); }, 'AAA');
        op(S.takeaways, 'Donor Decrease Giving', function (v) { return cur(v.DecreasedGiving); });
        // 1.0 showed the overall median gift here. The 2.0 slide has six boxes
        // on the left and no median among them, so it is not written. The
        // value is still computed - TotalMedianGift - and nothing else reads
        // it, so this is the line to restore if the box comes back.

        // Constituency totals above the bars, each change coloured by its sign.
        //
        // All three constituency slides carry the same ten shapes, and each
        // totals only the types it charts: slide 7 all seven, slide 8 the
        // first three of the deck's order, slide 9 the last four. So the
        // figures are summed from the rows rather than read from one set of
        // named values, which is also how the totals row of slide 10's table
        // is built - the three have to agree.
        [[S.constituency, CONSTITUENCY_ORDER],
         [S.constituencyIndFF, CONSTITUENCY_ORDER.slice(0, 3)],
         [S.constituencyInst, CONSTITUENCY_ORDER.slice(3)]].forEach(function (p) {
            var slide = p[0], types = p[1];
            for (var i = 1; i <= 5; i++) {
                (function (i) {
                    // Box i shows the i-th year the chart plots, which starts
                    // at the client's first year; boxes past the last year
                    // come off, and the rest move under their bars, in
                    // constituencyBoxes.
                    var year = function (v) {
                        var k = i - 1 + leadYears(v, 5);
                        return k > 4 ? -1 : k;
                    };
                    op(slide, 'TPRYear' + i + 'Total', function (v) {
                        return year(v) < 0 ? null : cur(constituencyTotal(v, types, year(v)));
                    });
                    if (i === 1) return;
                    op(slide, 'TPRYear' + i + 'Change', function (v) {
                        if (year(v) < 0) return null;
                        var s = pct(constituencyChange(v, types, year(v)), 1);
                        // No change to report - the year before it raised
                        // nothing, so the sheet's (this-last)/last is #DIV/0!.
                        // Written blank, so the template's sample figure
                        // (such as "-14.3%") goes rather than standing under
                        // the bar as if it were the client's. The macro got a
                        // VBA type mismatch off the error cell and produced
                        // no deck at all, so there is nothing to match.
                        if (s === '') return '';
                        return s.charAt(0) === '-' ? s : '+' + s;
                    }, null, function (v) {
                        if (year(v) < 0) return null;
                        var s = pct(constituencyChange(v, types, year(v)), 1);
                        return s === '' ? null : (s.charAt(0) === '-' ? RED : GREEN);
                    });
                })(i);
            }
        });

        // Giving landscape. The national figures come out once a year and are
        // typed into the template, so the year they describe is fixed there;
        // only the client's own fiscal year moves.
        op(S.landscape, 'Title', function (v) {
            return fy(v.LastFY) + ' Giving Compared to ' + fy(v.LandscapeFY || v.LastFY) + ' National Landscape';
        });
        op(S.landscape, 'Client Name', function (v) { return v.ClientName; });
        op(S.landscape, 'Client Total Giving', function (v) {
            return money2((num(v.LYTotalRaised) || 0) / 1000000) + ' Million by source of contributions';
        });

        // The three years in each gift-level legend. The 2.0 template draws a
        // legend on all three slides, so all three are written - and as fiscal
        // years, the way the rest of the deck labels a year and the design
        // shows it. (1.0 had one legend, copied onto the two slides beneath;
        // with that copy now skipped, the other two kept the template's fixed
        // FY23-FY25.)
        [S.giftLevelAll, S.giftLevelMajor, S.giftLevelBelow].forEach(function (slide) {
            [1, 2, 3].forEach(function (k) {
                op(slide, 'Year' + k, function (v) {
                    var y = v['DistributionByLevelYear' + k];
                    return beforeFirst(v, y) ? null : fy(y);     // giftLevelLegend takes the row off
                });
            });
        });

        // The donor journey, slides 17-22, is written by journeyOps below. It
        // shares nothing with the three slides it replaces - not the shapes,
        // not the measure - so it is kept apart rather than folded in here.

        // Retention, overall and by constituent type
        // The average gift panel beside New, Retained and Recovered: what a
        // donor in each group gave in the last full year, per donor rather
        // than per gift, since the slide is about donors (Duke, 23 Dec 2026).
        // Recovered is a donor who missed a year or more and gave again, as
        // the chart beside it. A group nobody is in - Recovered, at two years
        // - shows a dash, never "$0". Until 23 Dec the panel came off,
        // because it carried the designer's sample $500 / $250 / $88.
        op(S.analysisOfDonors, 'SWS13_AverageGiftsHeader', function (v) { return fy(v.LastFY) + ' Average Gift'; });
        [['SWS13_NewDonorsAverageGift', 'LYAverageGiftNew'],
         ['SWS13_RetainedDonorsAverageGift', 'LYAverageGiftRetained'],
         ['SWS13_RecoveredDonorsAverageGift', 'LYAverageGiftRecovered']].forEach(function (p) {
            op(S.analysisOfDonors, p[0], function (v) { return num(v[p[1]]) === null ? '\u2013' : cur(v[p[1]]); });
        });

        op(S.retention, 'FYBox', function (v) { return fy(v.LastFY); });
        [['Individual', 'Individuals', 'IndividualsChange'],
         ['FamilyFoundation', 'FamilyFoundations', 'FamilyFoundationChange'],
         ['Foundation', 'Foundations', 'FoundationsChange'],
         ['Corporation', 'Corporations', 'CorporationsChange'],
         ['Organization', 'Organizations', 'OrganizationsChange']].forEach(function (t) {
            var key = t[0], base = t[1], changeShape = t[2];
            op(S.retention, base + 'Label', function (v) {
                return v[key + 'Retention'] === '' ? null : pct(v[key + 'Retention'], 0);
            });
            op(S.retention, changeShape, function (v) {
                if (v[key + 'Retention'] === '') return null;
                var s = pct(v[key + 'RetentionChange'], 0);
                // No rate the year before to have changed from: blank, not a
                // sign with no figure after it.
                if (s === '') return '';
                return s.charAt(0) === '-' ? s : '+' + s;
            });
        });

        // Board giving, slide 26, is a different slide in 2.0 - cards with
        // their own deltas and sparklines, and one figure per board member
        // rather than a paragraph of text. Written by boardOps below.

        // Event spotlights
        S.events.forEach(function (slide, i) {
            var P = 'S' + (18 + i) + '_';
            op(slide, P + 'EventName', function (v) {
                return v[P + 'EventName'] ? 'Event Spotlight | ' + v[P + 'EventName'] : null;
            });
            op(slide, P + 'FYBox', function (v) { return fy(v.EndYear) + ' Findings'; });
            op(slide, P + 'AverageGift', function (v) { return cur(v[P + 'AverageGift']); });
            op(slide, P + 'RetentionRate', function (v) { return pct(v[P + 'RetentionRate'], 0); });
            op(slide, P + 'GivingOutsideEvent', function (v) { return pct(v[P + 'GivingOutsideEvent'], 0); });
            op(slide, P + 'PercentTotalGiving', function (v) { return pct(v[P + 'PercentTotalGiving'], 0); });
        });

        // Two donor spotlights in one findings box
        op(S.spotlights, 'S21_FYBox', function (v) { return fy(v.EndYear) + ' Findings'; });
        [[1, ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']], [2, ['FFF', 'GGG', 'HHH', 'III', 'JJJ']]]
            .forEach(function (pair) {
                var n = pair[0], t = pair[1];
                op(S.spotlights, 'S21_FindingsBox', function (v) { return money0(v['S21_AverageGift' + n]); }, t[0]);
                op(S.spotlights, 'S21_FindingsBox', function (v) { return pct(v['S21_Retention' + n], 0); }, t[1]);
                op(S.spotlights, 'S21_FindingsBox', function (v) { return pct(v['S21_MultipleGifts' + n], 0); }, t[2]);
                // In 1.0 this token sat where a sentence wanted a fiscal year
                // and was given "FY25 Findings", so the deck read "...gave
                // multiple gifts in FY25 Findings." The 2.0 sentence ends at
                // the year, which is what it always wanted.
                op(S.spotlights, 'S21_FindingsBox', function (v) { return fy(v.EndYear); }, t[3]);
                op(S.spotlights, 'S21_FindingsBox', function (v) { return pct(v['S21_TotalRevenue' + n], 0); }, t[4]);
            });

        // The four donor maps
        op(S.maps.all, 'Title', function (v) { return 'National Footprint of ' + fy(v.EndYear) + ' Donors'; });
        op(S.maps.major, 'Title', function (v) { return 'National Footprint of ' + fy(v.EndYear) + ' Major Gift Donors'; });
        op(S.maps.regional, 'Title', function (v) { return 'Regional Footprint of ' + fy(v.EndYear) + ' Donors'; });
        op(S.maps.local, 'Title', function (v) { return 'Local Footprint of ' + fy(v.EndYear) + ' Donors'; });

        return ops;
    }

    // ---- charts -------------------------------------------------------------
    // Each entry turns a computed block into the { categories, series } shape the
    // deck writes into both the cached values and the embedded workbook.
    function chartOps(v) {
        var c = v.charts, out = [];
        function chart(slide, shape, data) { out.push({ slide: slide, shape: shape, data: data }); }

        chart(S.revenueByFY, 'TotalRevenueandDonorChart', {
            categories: c.slide4.categories,
            series: [{ values: c.slide4.rest }, { values: c.slide4.large }, { values: c.slide4.donors }],
            fitLabels: true,
            lineLabelContrast: true
        });
        // A constituent type with no average and no median is dropped rather than
        // plotted as a zero, as the macro did by filtering the category and hiding
        // the label shape beside it.
        var keep = c.slide4b.categories.map(function (_, i) {
            return num(c.slide4b.average[i]) || num(c.slide4b.median[i]);
        });
        var pick = function (arr) { return arr.filter(function (_, i) { return keep[i]; }); };
        chart(S.avgMedianGift, 'AverageGiftChart', {
            categories: pick(c.slide4b.categories), series: [{ values: pick(c.slide4b.average) }]
        });
        chart(S.avgMedianGift, 'MedianGiftChart', {
            categories: pick(c.slide4b.categories), series: [{ values: pick(c.slide4b.median) }]
        });
        chart(S.transactions, 'TransactionsPerMonth', {
            categories: c.slide5.categories,
            series: c.slide5.series.map(function (s, i) {
                if (beforeFirst(v, c.slide5.years[i])) return null;
                // named FY24-style, as every other year in the deck; the
                // legend shows them
                return { name: fy(c.slide5.years[i]), values: s };
            })
        });
        // A constituent type that gave nothing in any of the five years is left
        // out of the stack entirely. It is dropped in place, not closed up: each
        // series carries its own colour in the template, so moving the rest along
        // would repaint every constituent type below it.
        // The same stack three ways: every constituent type, then the three
        // the deck calls individual giving, then the four it calls
        // institutional. Series are matched by name, because each of the
        // three slides orders its seven differently and a series carries its
        // own colour - writing by position would hand Estate's revenue to
        // Government. A type not named is dropped, which is what makes slides
        // 8 and 9 show three and four of the seven.
        [[S.constituency, CONSTITUENCY_ORDER],
         [S.constituencyIndFF, CONSTITUENCY_ORDER.slice(0, 3)],
         [S.constituencyInst, CONSTITUENCY_ORDER.slice(3)]].forEach(function (p) {
            var lead = leadYears(v, c.slide6.categories.length);
            chart(p[0], 'RevenuebyConstituency', {
                categories: c.slide6.categories.slice(lead),
                byName: true,
                fitLabels: true,
                // The small constituencies are slivers of bar; their labels
                // come out and sit above the stack rather than across their
                // neighbours.
                liftLabels: true,
                series: c.slide6.rows.filter(function (r) {
                    if (p[1].indexOf(r.type) < 0) return false;
                    // A type that gave nothing in any of the five years is left
                    // out of the stack entirely rather than plotted as zeros.
                    return r.values.some(function (x) { return x !== '' && x !== null; });
                }).map(function (r) { return { name: r.type, values: r.values.slice(lead) }; })
            });
        });
        chart(S.landscape, 'GivingbyConstituentcy', {
            categories: c.slide7.categories, series: [{ values: c.slide7.values }],
            // the ring is thin and the labels do not fit inside it
            pieLabels: 1.3
        });

        // Slides 8-10 share one chart: every level, then the levels from the major
        // gift threshold up, then the levels below it.
        var all = c.slide8.levels, cut = c.slide8.thresholdIndex;
        [[S.giftLevelAll, all], [S.giftLevelMajor, all.slice(cut)], [S.giftLevelBelow, all.slice(0, cut)]].forEach(function (p) {
            if (!p[1].length) return;
            chart(p[0], 'Distribution by Gift Level', giftLevelBlock(p[1], c.slide8.years, v));
        });

        // One series. 1.0's chart carried two over the same numbers - a filled
        // area and a line - and the first was dropped, which is what
        // SetSourceData did. The 2.0 chart has only the line, so dropping the
        // first dropped the only one there was and the slide came out with no
        // chart at all. Written by name so it cannot happen again whichever
        // way the chart is next rebuilt.
        chart(S.retention, 'RetentionRateTrend', {
            categories: c.slide14.categories,
            byName: true,
            series: [{ name: 'Line', values: c.slide14.values }]
        });
        // The five donut charts are each a single percentage against its remainder,
        // so the ring reads as a share of the whole.
        [['IndividualsChart', 'Individual'], ['FamilyFoundationsChart', 'FamilyFoundation'],
         ['FoundationsChart', 'Foundation'], ['CorporationsChart', 'Corporation'],
         ['OrganizationsChart', 'Organization']].forEach(function (d) {
            var r = num(v[d[1] + 'Retention']);
            if (r === null) return;
            // Rounded to a whole percent, because that is what reaches the
            // chart. The macro formats the rate for the label first -
            // IndividualsRate = FormatPercent(rate, 0) - and then writes that
            // same string into the chart cell, where Excel reads "44%" back as
            // 0.44. So the ring is drawn from the rounded figure, and it agrees
            // with the label printed beside it rather than sitting a fraction
            // of a percent off it.
            r = round(r * 100, 0) / 100;
            // No categories: the macro only wrote the value, and the two the
            // template names - Retention and Fill - are what the ring means.
            chart(S.retention, d[0], { series: [{ values: [r, 1 - r] }] });
        });

        // Retention by gift level is plotted the other way round: the gift bands
        // are the categories and each fiscal year is a series across them.
        //
        // Both delivered decks plot the newest year first, so the most recent
        // reads at the top of each band. That is done by reversing the plot
        // order, not by moving the values between series: a series carries its
        // own colour, so swapping the values would leave FY24 in FY26's colour.
        //
        // This one reads its series down columns rather than across rows, so the
        // workbook behind it is handed over as a grid; built row-wise, Edit Data
        // would show a transposed table beside a correct chart.
        (function () {
            var years = c.slide15.categories, rows = c.slide15.rows;
            var aoa = [[''].concat(years)];
            rows.forEach(function (r) { aoa.push([r.label].concat(r.values)); });
            chart(S.retentionByLevel, 'RetentionByAmount', {
                categories: rows.map(function (r) { return r.label; }),
                // A rate needs the year before as well, so the client's own
                // first year has none to draw and is left out along with any
                // before it - the historical retention line starts a year in
                // for the same reason.
                series: years.map(function (label, i) {
                    if (beforeFirst(v, num(v.EndYear) - years.length + i)) return null;
                    return { name: label, values: rows.map(function (r) { return r.values[i]; }) };
                }),
                aoa: aoa
                // No reversal. This used to pass reversePlotOrder, because both
                // decks delivered for the October client plot their years newest
                // first and reversing made slide 15 match them pixel for pixel.
                // A deck the same flow produced in December plots them oldest
                // first - FY23, FY24, FY25 - which is also the order the macro's
                // own source range runs in, E to G being EndYear-2 to EndYear,
                // and the order the template's own FY1/FY2/FY3 series sit in.
                // The October file was saved three hours after its run, so it
                // had been opened by hand and a legend is an easy thing to drag.
                // Following the untouched December file and the source range.
            });
        })();
        // The donor journey has no charts in 2.0 - the doughnuts became a grid
        // of a hundred figures, which journeyOps recolours shape by shape.

        // Recovering takes three years - give, lapse, come back - so a client
        // with two has no recovered line, rather than one at zero. As HF's.
        var canRecover = num(v.EndYear) - num(v.StartYear) >= 2;
        chart(S.analysisOfDonors, 'AnalysisofDonors', {
            categories: c.slide16.categories,
            series: [{ values: c.slide16.newDonors }, { values: c.slide16.retained },
                     canRecover ? { values: c.slide16.recovered } : null, { values: c.slide16.total }]
        });

        // Board giving's three cards each carry a sparkline behind the figure:
        // six years, or the whole dataset where that is shorter. The figures,
        // the change against last year and the row of people are boardOps.
        if (c.board) {
            // The bar card picks out this year's column; the two line cards
            // mark the ends of their run and leave the years between plain.
            [['chtTotal', c.board.total, 'bar'], ['chtMedian', c.board.median, 'line'],
             ['chtPctTotal', c.board.share, 'line']].forEach(function (p) {
                chart(S.board, p[0], {
                    categories: c.board.years, series: [{ values: p[1] }],
                    highlightLast: p[2] === 'bar',
                    markersFirstLast: p[2] === 'line'
                });
            });
        }

        // Each event's five years, stacked into gift revenue and sponsorship.
        //
        // Matched by name, so an event with only one of the two keeps that
        // one's colour and place in the stack rather than taking the first
        // series' - the unmatched band is dropped, which is what the slide
        // should show for an event that is all sponsorship or all gift.
        //
        // 1.0 trimmed leading empty years so a young event did not drag a flat
        // line behind it. 2.0 shows the same five years as the rest of the
        // deck instead, so two events can be read against each other - from
        // the client's first year, like every chart (leadYears), but a young
        // event's own empty years stay.
        var BAND = { gift: 'Gift Revenue', sponsorship: 'Sponsorships' };
        S.events.forEach(function (slide, i) {
            var b = c['slide' + (18 + i)];
            if (!b || !b.bands || !b.bands.length) return;
            var lead = leadYears(v, b.categories.length);
            chart(slide, 'S' + (18 + i) + '_Chart', {
                categories: b.categories.slice(lead),
                byName: true,
                series: b.bands.map(function (k) { return { name: BAND[k], values: b[k].slice(lead) }; }),
                fitLabels: true,
                // Sponsorship beside gift revenue is often a sliver - a few
                // hundred against tens of thousands - and its label was being
                // drawn across the top edge of the bar, cut in half. Lifted
                // clear, the same as the constituency stacks.
                liftLabels: true,
                // The constituency stacks can need six lifted labels over one
                // bar and set them at 7pt to fit. An event has at most one -
                // the sponsorship sliver - on a chart drawn nearly twice as
                // wide, where 7pt reads as a footnote beside an 11pt figure
                // inside the bar.
                liftedSize: 9,
                // An event that did not run until FY24 keeps FY21-FY23 on the
                // axis so it can be read against the other events, but "$0" on
                // the axis beside a bar of no height says nothing - and with
                // two bands it says it twice in the same place.
                hideZeroLabels: true
            });
        });
        (function () {
            var b = c.slide21, from = firstFilled(b.series[0].values);
            if (from < 0) return;
            chart(S.spotlights, 'S21_Chart', {
                // the compute gives plain years; labelled FY17-style like
                // every other year in the deck
                categories: b.categories.slice(from).map(function (y) { return typeof y === 'number' ? fy(y) : y; }),
                series: b.series.map(function (s) { return { values: s.values.slice(from) }; }),
                fitLabels: true,
                hideZeroLabels: true
            });
        })();

        return out;
    }
    // The gift-level chart is a stacked bar whose three years are deliberately
    // offset: each level takes four rows, and a year's bar sits on a different one
    // of them, which is what staggers the bars instead of stacking them. The
    // layout is the sheet's, kept because the chart in the template is built
    // around it - seven columns, one row per step, blanks where a year is silent.
    //
    //   row 4k    nothing, except the first and last, which hold a zero that
    //             pins the axis
    //   row 4k+1  year 1: count in B, bar label in C
    //   row 4k+2  level name in A, year 2 in D and E
    //   row 4k+3  year 3 in F and G
    function giftLevelBlock(levels, years, v) {
        var n = levels.length, rows = 4 * n + 1;
        var blank = function () { var a = new Array(rows); for (var i = 0; i < rows; i++) a[i] = ''; return a; };
        var cats = blank(), col = [blank(), blank(), blank()], lbl = [blank(), blank(), blank()];
        for (var k = 0; k < n; k++) {
            cats[4 * k + 2] = levels[k].label;
            for (var y = 0; y < 3; y++) {
                col[y][4 * k + 1 + y] = levels[k].years[y].count;
                lbl[y][4 * k + 1 + y] = levels[k].years[y].label;
            }
        }
        col[0][0] = 0;
        col[0][rows - 1] = 0;

        var series = [];
        for (var y = 0; y < 3; y++) {
            // the year's bars and its labels, dropped as a pair
            if (beforeFirst(v, years[y])) { series.push(null, null); continue; }
            series.push({ name: String(years[y]), values: col[y] });
            // the label series is a flat zero wherever there is text to show
            series.push({
                name: years[y] + ' Label',
                values: lbl[y].map(function (t) { return t === '' ? '' : 0; }),
                labels: lbl[y]
            });
        }
        var aoa = [['', years[0], years[0] + ' Label', years[1], years[1] + ' Label',
                    years[2], years[2] + ' Label']];
        for (var r = 0; r < rows; r++) {
            aoa.push([cats[r], col[0][r], lbl[0][r], col[1][r], lbl[1][r], col[2][r], lbl[2][r]]);
        }
        return { categories: cats, series: series, aoa: aoa };
    }

    function firstFilled(values) {
        for (var i = 0; i < values.length; i++) if (values[i] !== '' && values[i] !== null) return i;
        return -1;
    }

    // ---- shapes that come off a slide --------------------------------------
    // The macro hid these rather than deleting them, then slid the survivors
    // along to close the gap. The hiding is here; the sliding is in reflow(),
    // which fill() calls straight after with the set that came off.
    function hiddenShapes(v) {
        var out = [];
        var c = v.charts;
        // The labels down the side of the average and median gift bars.
        // GiftType0 is Overall at the top, then the seven constituent types in
        // the deck's order; the chart's own categories run the other way,
        // bottom to top, so a category is matched to its label by name rather
        // than by index. A type with neither an average nor a median has no
        // bar, so its label goes.
        c.slide4b.categories.forEach(function (name, i) {
            if (num(c.slide4b.average[i]) || num(c.slide4b.median[i])) return;
            var at = name === 'Overall' ? 0 : CONSTITUENCY_ORDER.indexOf(name) + 1;
            if (at > 0 || name === 'Overall') out.push({ slide: S.avgMedianGift, shape: 'GiftType' + at });
        });
        [['Individual', 'Individuals'], ['FamilyFoundation', 'Family Foundations'],
         ['Foundation', 'Foundations'], ['Corporation', 'Corporations'],
         ['Organization', 'Organizations']].forEach(function (t) {
            if (v[t[0] + 'Retention'] === '') out.push({ slide: S.retention, shape: t[1] });
        });
        return out;
    }

    // ---- closing the gaps a hidden shape leaves ----------------------------
    // Both of these shapes sit beside a chart rather than inside it, so hiding
    // one leaves the rest lined up against bars and dials that have moved. The
    // macro re-placed them from the rendered chart; here the same positions come
    // out of the template's own geometry, which needs no PowerPoint to read.
    // Overall at the top, then the seven types: eight rows in 2.0 where 1.0
    // had seven.
    var GIFT_TYPE_SHAPES = ['GiftType0', 'GiftType1', 'GiftType2', 'GiftType3',
                            'GiftType4', 'GiftType5', 'GiftType6', 'GiftType7'];
    var RETENTION_SHAPES = ['Individuals', 'Family Foundations', 'Foundations',
                            'Corporations', 'Organizations'];

    function reflow(deck, slide4, slide14, hidden) {
        var moved = 0;
        if (slide4) {
            // Bars run bottom to top, so the first visible type takes the lowest
            // band. The band height comes from the spacing the template already
            // uses for seven, widened in proportion as types drop out.
            var boxes = GIFT_TYPE_SHAPES.map(function (n) { return deck.shapeBox(slide4, n); });
            if (boxes[0] && boxes[1]) {
                var step = boxes[0].y - boxes[1].y;
                var bottom = boxes[0].y + boxes[0].cy / 2 + step / 2;
                var shown = GIFT_TYPE_SHAPES.filter(function (n) { return !hidden[S.avgMedianGift + ':' + n]; });
                var band = step * GIFT_TYPE_SHAPES.length / Math.max(shown.length, 1);
                shown.forEach(function (n, i) {
                    var b = deck.shapeBox(slide4, n);
                    if (b && deck.moveShape(slide4, n, null, bottom - (i + 0.5) * band - b.cy / 2)) moved++;
                });
            }
        }
        if (slide14) {
            // The five retention dials are spread evenly across the frame behind
            // them, exactly as the macro spaced them.
            var frame = deck.shapeBox(slide14, 'ChartFrame');
            var first = deck.shapeBox(slide14, RETENTION_SHAPES[0]);
            var visible = RETENTION_SHAPES.filter(function (n) { return !hidden[S.retention + ':' + n]; });
            if (frame && first && visible.length && visible.length < RETENTION_SHAPES.length) {
                var spacing = frame.cx / visible.length;
                var adj = -(first.cx / 2) - (spacing / 2);
                visible.forEach(function (n, i) {
                    if (deck.moveShape(slide14, n, frame.x + spacing * (i + 1) + adj, null)) moved++;
                });
            }
        }
        return moved;
    }

    // ---- which slides come out ---------------------------------------------
    // FinishUp's rules, read off the same values rather than off the filled deck.
    // The macro's own rules, and only those: a slide comes out because this
    // client has nothing to put on it. Kept apart from the pending list so
    // each can be read and tested on its own.
    function slideGates(v, opts) {
        var out = [];
        if (!v.S21_Spotlight1Name || !v.S21_Spotlight2Name) out.push(S.spotlights);
        if (!v.S20_EventName) out.push(S.events[2]);
        if (!v.S19_EventName) out.push(S.events[1]);
        if (!v.S18_EventName) out.push(S.events[0]);
        if (v.BoDCheck === 'Skip') out.push(S.board);
        // The journey runs a base year plus as many follow-up years as there
        // are, up to five. A client with four years of data gets four slides
        // and a four-stop timeline, not a deck of empty grids; with fewer than
        // two there is no journey to show at all.
        var years = Math.min(num(v.DataYears) || 0, S.journey.length);
        out.push.apply(out, S.journey.slice(years < 2 ? 0 : years));
        if (opts && opts.maps === false) out.push(S.maps.all, S.maps.major, S.maps.regional, S.maps.local);
        return out;
    }

    // Everything that comes out of the deck: the gates above, the comparison
    // slide when there is nothing to compare, plus anything 2.0 cannot fill yet, which goes rather than shipping the template's
    // sample numbers. Deduplicated, since several pending slides are already
    // on the list for their own reasons.
    function slidesToDelete(v, opts) {
        var out = slideGates(v, opts);
        PENDING.forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); });
        // Not the macro's, so not among its gates: no peer group, or fewer
        // than three figures to set against it, and the comparison comes out
        // rather than showing empty.
        if (comparisonRows(v).length < COMPARE_MIN_ROWS) out.push(S.comparison);
        return out;
    }

    // ---- the pictures -------------------------------------------------------
    // ReplaceImage, both of its arms. Given a file it swaps the picture in,
    // keeping the top-left corner and the height; given no file it DELETES the
    // picture. That second arm is easy to miss and costly: a client who sends
    // no logo otherwise gets the template's own Alford svg on their title
    // slide, looking like their mark failed to load. Confirmed against a deck
    // the flow produced for such a client - slide 1 has four shapes where the
    // template has five.
    //
    // The same goes for each of the four maps. Slides 22-25 are dropped
    // wholesale when there are no maps at all, but a run where the maps
    // succeeded and one of the four came back empty - no major donor with an
    // address, say - keeps its slide, and that placeholder has to come off.
    //
    // Separate from fill() so the no-file arms can be tested without a client.
    // ---- the donor journey --------------------------------------------------
    // Six slides following one cohort, a hundred figures each, one figure for
    // one per cent of it. The base year's figures are all one colour; every
    // year after it paints them in the order of the statuses below, so the
    // bands of colour grow and shrink as the cohort does. Advancing the slides
    // morphs them, which is why every shape carries the same name on every
    // slide and why none of them may be moved or renamed.
    //
    // Colours and wording are the deck's own build spec.
    var JOURNEY = [
        { name: 'Gave more',     fill: 'F99E33', count: 'E08A1E' },
        { name: 'Gave the same', fill: '006D63', count: '006D63' },
        { name: 'Gave less',     fill: '9FD3C8', count: '4E9C8C' },
        { name: 'Came back',     fill: '2FB886', count: '24A374' },
        { name: 'Lapsed',        fill: null,     count: '8C8C8C',
          line: { color: 'C8C8C8', widthPt: 0.75 } }
    ];
    var JOURNEY_BASE_FILL = '006D63';

    function words(n) {
        return ['', '', 'two', 'three', 'four', 'five', 'six', 'seven',
                'eight', 'nine', 'ten'][n] || String(n);
    }
    // "about one in three" and the rest, for the closing sentence.
    function fraction(p) {
        if (p >= 66) return 'about two in three';
        if (p >= 50) return 'over half';
        if (p >= 45) return 'nearly half';
        if (p >= 30) return 'about one in three';
        if (p >= 22) return 'about one in four';
        if (p >= 18) return 'about one in five';
        if (p >= 10) return 'about one in ' + words(Math.round(100 / p));
        return 'fewer than one in ten';
    }

    // One sentence a slide, first matching rule wins. The rules are the build
    // spec's; they read the shape of the year rather than restating the big
    // number beside them.
    function journeySentence(j, t) {
        var n = j.counts.length - 1;
        var still = function (k) { var c = j.counts[k]; return c ? c[0] + c[1] + c[2] + c[3] : 100; };
        var S = still(t);

        if (t === 0) {
            // Nobody can come back from a lapse inside a single year.
            if (n === 1) {
                return 'Each figure stands for 1 of every 100 of your ' + n0(j.cohort)
                     + ' donors in ' + j.years[0] + '. Over the next year, watch who stays and who gives more.';
            }
            return 'Each figure stands for 1 of every 100 of your ' + n0(j.cohort)
                 + ' donors in ' + j.years[0] + '. Over the next ' + words(n)
                 + ' years, watch who stays, who gives more and who comes back.';
        }
        var P = still(t - 1), c = j.counts[t], med = j.medians[t];
        if (t === 1) {
            var b = j.benchmark;
            if (S - b >= 3) return S + ' of every 100 came back for a second year, above the national average of about ' + b + '.';
            if (S - b <= -3) return 'Only ' + S + ' of every 100 came back for a second year, below the national average of about ' + b + '.';
            return S + ' of every 100 came back for a second year, in line with the national average of about ' + b + '.';
        }
        if (t === n) {
            var lead = 'After ' + words(n) + ' years, ' + fraction(S) + ' of the original donors are still giving';
            var first = j.medians[1] && j.medians[1][0];
            if (c[0] > 0 && med[0] !== null && first !== null && first !== undefined && med[0] >= 1.5 * first) {
                return lead + (S >= 50 ? ', and ' : ', but ') + 'those who stepped up now give a '
                     + cur(med[0]) + ' median gift, up from ' + cur(first) + ' in ' + j.years[1] + '.';
            }
            if (c[3] > 0) return lead + ', including ' + c[3] + ' who came back after time away.';
            return lead + '.';
        }
        var maxBack = 0, maxDrop = 0;
        for (var k = 2; k <= n; k++) {
            if (j.counts[k][3] > maxBack) maxBack = j.counts[k][3];
            var drop = still(k - 1) - still(k);
            if (drop > maxDrop) maxDrop = drop;
        }
        if (j.lift[t] > j.loss[t]) {
            return 'Upgrades and returning donors outweighed downgrades and lapses this year, a net gain of '
                 + cur(j.lift[t] - j.loss[t]) + '.';
        }
        if (c[3] >= 3 && c[3] === maxBack) {
            // Two years can tie; each claiming "the most" reads as a mistake.
            var ties = 0;
            for (var q = 2; q <= n; q++) if (j.counts[q][3] === maxBack) ties++;
            return c[3] + ' lapsed donors came back this year, '
                 + (ties > 1 ? 'matching the most of any year, ' : 'the most of any year, ')
                 + (S >= P ? 'helping the group grow this year.' : 'though the group still shrank overall.');
        }
        if (S - P >= -2) return 'Retention is leveling off, with ' + S + ' of every 100 still giving.';
        if (P - S === maxDrop) return 'The steepest drop since the first year: the group fell from ' + P + ' to ' + S + ' of every 100.';
        if (c[2] - c[0] >= 3) return 'More donors scaled back (' + c[2] + ') than stepped up (' + c[0] + '), and ' + S + ' of every 100 are still giving.';
        if (c[0] - c[2] >= 3) return 'More donors stepped up (' + c[0] + ') than scaled back (' + c[2] + '), with ' + S + ' of every 100 still giving.';
        return 'Another ' + (P - S) + ' of every 100 stopped giving this year.';
    }

    // Split a built sentence into plain and emphasised runs.
    //
    // The journey's commentary and footnote are written at run time with the
    // client's own figures in them, and the figures are what the sentence is
    // about - how many of the hundred are still giving, what they give, which
    // year it was. Bolding them lets the slide be read at a glance instead of
    // word by word.
    //
    // Everything that is a number is emphasised: counts, money, percentages
    // and fiscal years. Picking out one of them by hand would mean a rule per
    // sentence, and there are a dozen sentences.
    var FIGURE = /(\$[\d,]+(?:\.\d+)?|FY\d{2,4}|\b\d[\d,]*(?:\.\d+)?%?)/g;
    // "1 of every 100" is the unit the whole sequence is counted in, not a
    // finding. Bolding its digits puts weight on the one number that is the
    // same on every slide of every deck, and drags it off the number beside
    // it that actually moved.
    function isUnit(sentence, m) {
        if (m[0] === '100' && /\bevery $/.test(sentence.slice(0, m.index))) return true;
        if (m[0] === '1' && /^ of every\b/.test(sentence.slice(m.index + 1))) return true;
        return false;
    }
    function emphasise(sentence) {
        var out = [], at = 0, m;
        FIGURE.lastIndex = 0;
        while ((m = FIGURE.exec(sentence)) !== null) {
            if (isUnit(sentence, m)) continue;
            if (m.index > at) out.push({ text: sentence.slice(at, m.index), bold: false });
            out.push({ text: m[0], bold: true });
            at = m.index + m[0].length;
        }
        if (at < sentence.length) out.push({ text: sentence.slice(at), bold: false });
        return out.length ? out : [{ text: sentence, bold: false }];
    }

    function journeyOps(deck, parts, values) {
        var j = values.charts && values.charts.journey;
        var log = { text: 0, figures: 0, trimmed: 0, missing: [] };
        if (!j) return log;
        var n = j.counts.length - 1;

        function partFor(i) { return parts[S.journey[i] - 1] || null; }
        function write(part, name, text) {
            if (deck.setText(part, name, text)) log.text++;
            else log.missing.push(name);
        }
        function detail(part, name, text) {
            // Two paragraphs: the status or stat name, then the line under it.
            // Only the second is ours; the first is the template's wording.
            if (deck.setParagraphs(part, name, [null, text])) log.text++;
            else log.missing.push(name);
        }

        for (var t = 0; t <= n; t++) {
            var part = partFor(t);
            if (!part) continue;

            write(part, '!!Title', 'Donor Behavior ' + j.years[0] + ' through ' + j.years[n]);
            // The timeline line runs from the first year's dot to the sixth's.
            // A shorter journey spreads the years it has along the whole of
            // it, rather than stopping part way with the line running on into
            // years the client does not have. Measured before anything moves.
            // As HF's.
            var last = S.journey.length - 1;
            var from = deck.shapeBox(part, '!!YearDot0'), to = deck.shapeBox(part, '!!YearDot' + last);
            for (var i = 0; i < S.journey.length; i++) {
                if (i <= n) write(part, '!!YearLbl' + i, j.years[i]);
                // A client with four years gets a four-stop timeline rather
                // than two stray dots past the end of their data.
                else {
                    if (deck.removeShape(part, '!!YearLbl' + i)) log.trimmed++;
                    if (deck.removeShape(part, '!!YearDot' + i)) log.trimmed++;
                }
            }
            if (n > 0 && n < last && from && to) {
                var c0 = from.x + from.cx / 2, step = (to.x + to.cx / 2 - c0) / n;
                for (var k = 1; k <= n; k++) {
                    ['!!YearDot', '!!YearLbl'].forEach(function (nm) {
                        var b = deck.shapeBox(part, nm + k);
                        if (b && deck.moveShape(part, nm + k, Math.round(c0 + k * step - b.cx / 2), null)) log.spaced = (log.spaced || 0) + 1;
                        else log.missing.push(nm + k);
                    });
                }
                // the ring round this slide's year goes with its dot
                var mk = deck.shapeBox(part, '!!YearMarker');
                if (t > 0) {
                    if (mk && deck.moveShape(part, '!!YearMarker', Math.round(c0 + t * step - mk.cx / 2), null)) log.spaced = (log.spaced || 0) + 1;
                    else log.missing.push('!!YearMarker');
                }
            }
            if (deck.setRuns(part, '!!Commentary', emphasise(journeySentence(j, t)))) log.text++;
            else log.missing.push('!!Commentary');

            if (t === 0) {
                write(part, '!!StatVal0', n0(j.cohort));
                detail(part, '!!StatLbl0', 'In ' + j.years[0]);
                write(part, '!!StatVal1', cur(j.baseTotal));
                detail(part, '!!StatLbl1', cur(j.cohort ? j.baseTotal / j.cohort : 0) + ' average gift');
                write(part, '!!StatVal2', cur(j.baseMedian));
                detail(part, '!!StatLbl2', 'Half gave ' + cur(j.baseMedian) + ' or more');
                write(part, '!!StatVal3', n0(j.baseMajor));
                detail(part, '!!StatLbl3', pct(j.cohort ? j.baseMajor / j.cohort : 0, 0) + ' of all donors');
            } else {
                var c = j.counts[t], med = j.medians[t];
                var still = c[0] + c[1] + c[2] + c[3];
                write(part, '!!BigNum', String(still));
                write(part, '!!BigLbl', 'of every 100 still giving');
                var foot = 'Each figure represents about 1% of the ' + n0(j.cohort)
                    + ' donors who gave in ' + j.years[0] + '. ' + n0(j.donors[t])
                    + ' gave in ' + j.years[t] + '.';
                if (deck.setRuns(part, '!!Footnote', emphasise(foot))) log.text++;
                else log.missing.push('!!Footnote');
                for (var s = 0; s < JOURNEY.length; s++) {
                    // The first follow-up year has no Came Back row - nobody
                    // can return from a lapse that cannot have happened yet -
                    // and the slide is built without it.
                    if (t === 1 && s === 3) continue;
                    write(part, '!!Cnt' + s, String(c[s]));
                    detail(part, '!!Lbl' + s, s === 4 ? 'No gift this year'
                        : (c[s] === 0 || med[s] === null ? 'None this year' : cur(med[s]) + ' median gift'));
                }
            }

            // The grid. Figures are filled in status order and stand for a
            // share of the cohort rather than for particular donors, so the
            // first c[0] are the ones who gave more, the next c[1] gave the
            // same, and so on. Morph recolours them in place between slides.
            var edges = [], run = 0;
            for (var e = 0; e < JOURNEY.length; e++) { run += t === 0 ? 0 : j.counts[t][e]; edges.push(run); }
            for (var f = 1; f <= 100; f++) {
                var status = 4;
                if (t === 0) status = -1;
                else for (var g = 0; g < 4; g++) { if (f <= edges[g]) { status = g; break; } }
                var spec = status < 0 ? { fill: JOURNEY_BASE_FILL, line: null } : JOURNEY[status];
                var nm = '!!Fig' + (f < 10 ? '00' : f < 100 ? '0' : '') + f;
                if (deck.setShapeFill(part, nm + 'h', spec.fill, spec.line || null)
                    && deck.setShapeFill(part, nm + 'b', spec.fill, spec.line || null)) log.figures++;
                else log.missing.push(nm);
            }
        }
        return log;
    }

    // ---- board giving -------------------------------------------------------
    // Three cards with a figure, a change against last year and six years of
    // sparkline, and a row of people - one per board member, the ones who gave
    // filled in and the ones who did not drawn as an outline.
    //
    // The template is built for a board of eighteen, twelve to a row. A real
    // board is whatever the client typed, so the figures are added, removed,
    // moved and shrunk to match it. One per member rather than a percentage
    // bar: "16 of 18" is a room, and a room is the point.
    var BOARD_FILL = 'C5DC24';
    var BOARD_TEMPLATE_FIGURES = 18;
    var BOARD_PER_ROW = 12;
    var BOARD_MAX_ROWS = 4;

    function boardDelta(now, prior) {
        if (prior === null || prior === undefined || prior === '' || !num(prior)) return null;
        var change = (num(now) - num(prior)) / Math.abs(num(prior));
        var shown = round(change * 100, 0);
        if (shown === 0) return { text: 'Flat', up: null };
        return { text: (shown > 0 ? '▲ ' : '▼ ') + Math.abs(shown) + '%', up: shown > 0 };
    }

    // ---- Beyond the Totals --------------------------------------------------
    // Write what this client can support and take the rest off the slide. A
    // metric with no value loses its label too, and if none of the five
    // survives, the column's heading and the rule beside it go as well -
    // leaving the slide as the two columns it was before any of this.
    function beyondTheTotals(deck, part, values) {
        var log = { written: 0, removed: 0, moved: 0, missing: [] };
        if (!part) return log;

        // Each metric is a little group of its own - the figure and the label
        // under it - and the group is what carries a position on the slide. A
        // child's own <a:off> is in the group's child coordinate space, so
        // writing slide coordinates into it puts the text somewhere else
        // entirely; moving the group is the honest way to move a metric.
        // Read before anything is removed, so the survivors can be centred.
        var boxes = BEYOND_THE_TOTALS.map(function (m) {
            var g = deck.groupContaining(part, m.shape);
            return g ? { group: g, box: deck.shapeBox(part, g) } : null;
        });

        var kept = [];
        BEYOND_THE_TOTALS.forEach(function (m, i) {
            var text = m.text(values[m.key]);
            if (text === '') {
                // The group goes, and the label goes with it.
                if (boxes[i] && deck.removeShape(part, boxes[i].group)) log.removed++;
                else [m.shape, m.label].forEach(function (name) {
                    if (deck.removeShape(part, name)) log.removed++;
                });
                return;
            }
            kept.push({ metric: m, from: i });
            if (deck.setText(part, m.shape, text)) log.written++;
            else log.missing.push(m.shape);
        });

        if (!kept.length) {
            BTT_FRAME.forEach(function (name) {
                if (deck.removeShape(part, name)) log.removed++;
            });
            return log;
        }

        // Keep the designer's pitch and centre what is left on the column, so
        // two metrics sit in the middle of it rather than at the top with
        // three empty slots underneath.
        var first = boxes[0] && boxes[0].box, last = boxes[boxes.length - 1] && boxes[boxes.length - 1].box;
        if (first && last && kept.length < boxes.length) {
            var pitch = (last.y - first.y) / (boxes.length - 1);
            var top = first.y + pitch * (boxes.length - kept.length) / 2;
            kept.forEach(function (k, i) {
                var was = boxes[k.from];
                if (!was || !was.box) return;
                var y = Math.round(top + i * pitch);
                if (y === was.box.y) return;
                if (deck.setShapeBox(part, was.group,
                    { x: was.box.x, y: y, cx: was.box.cx, cy: was.box.cy })) log.moved++;
            });
        }
        return log;
    }

    function boardOps(deck, parts, values) {
        var log = { text: 0, figures: 0, added: 0, removed: 0, missing: [] };
        var part = parts[S.board - 1];
        var b = values.charts && values.charts.board;
        if (!part || !b) return log;

        function write(name, text) {
            if (text === null) return;
            if (deck.setText(part, name, text)) log.text++;
            else log.missing.push(name);
        }
        var last = b.years.length - 1;
        write('Text Placeholder 4', fy(values.LastFY) + ' Board Giving');

        [['Total', cur(b.total[last]), b.total],
         ['Median', cur(b.median[last]), b.median],
         ['PctTotal', pct(b.share[last], 1), b.share]].forEach(function (card) {
            write('txt' + card[0], card[1]);
            var d = boardDelta(card[2][last], card[2][last - 1]);
            write('txt' + card[0] + 'Delta', d === null ? null
                : d.text + ' vs. ' + b.years[last - 1]);
        });

        write('txtParticipation', pct(b.participation, 0));
        write('txtParticipationDetail', n0(b.gave) + ' of ' + n0(b.size)
            + ' board member' + (b.size === 1 ? '' : 's') + ' gave');

        // One figure per board member, laid out in the box the template's own
        // two rows of twelve occupy and centred in the card.
        //
        // The rows are chosen for size, not by a fixed count: a board of fifty
        // in two rows is twenty-five figures at 48% of the drawn size, in three
        // it is seventeen at 70%. Whatever the count, the block never grows
        // past the template's own extent in either direction, so it keeps the
        // designer's margins inside the panel rather than hanging below it.
        var n = b.size;
        if (n > 0) {
            var first = deck.shapeBox(part, 'pplHead01');
            var firstBody = deck.shapeBox(part, 'pplBody01');
            var second = deck.shapeBox(part, 'pplHead02');
            var row2 = deck.shapeBox(part, 'pplHead13');
            if (first && firstBody && second && row2) {
                var step = second.x - first.x;
                var rowStep = row2.y - first.y;

                // A figure is a head above a wider body: its left edge and its
                // full height both come from the body, not the head.
                var figLeft = Math.min(0, firstBody.x - first.x);
                var figW = Math.max(first.cx, firstBody.x - first.x + firstBody.cx) - figLeft;
                var figH = firstBody.y - first.y + firstBody.cy;
                var maxW = (BOARD_PER_ROW - 1) * step + figW;
                var maxH = rowStep + figH;

                var rows = 1, scale = 0, cols = n;
                for (var tryRows = 1; tryRows <= BOARD_MAX_ROWS; tryRows++) {
                    var tryCols = Math.ceil(n / tryRows);
                    var s = Math.min(1,
                        maxW / ((tryCols - 1) * step + figW),
                        maxH / ((tryRows - 1) * rowStep + figH));
                    if (s > scale + 1e-9) { scale = s; rows = tryRows; cols = tryCols; }
                }
                var dx = step * scale, dy = rowStep * scale;
                var blockW = (cols - 1) * dx + figW * scale;
                var blockH = (rows - 1) * dy + figH * scale;

                // Centred on the card, falling back to the template's own block
                // if the panel has been renamed underneath us.
                var card = deck.shapeBox(part, 'cardParticipation');
                var originX = first.x + figLeft + (maxW - blockW) / 2;
                var originY = card ? card.y + (card.cy - blockH) / 2
                                   : first.y + (maxH - blockH) / 2;

                var name = function (kind, i) { return 'ppl' + kind + (i < 10 ? '0' : '') + i; };
                // Grow the row by cloning the first figure, which carries the
                // geometry and styling the rest are copies of anyway.
                for (var add = BOARD_TEMPLATE_FIGURES + 1; add <= n; add++) {
                    ['Head', 'Body'].forEach(function (kind) {
                        if (!deck.copyShape(part, part, name(kind, 1))) return;
                        if (deck.renameShapeAt(part, name(kind, 1), 1, name(kind, add))) log.added++;
                    });
                }
                for (var cut = n + 1; cut <= BOARD_TEMPLATE_FIGURES; cut++) {
                    ['Head', 'Body'].forEach(function (kind) {
                        if (deck.removeShape(part, name(kind, cut))) log.removed++;
                    });
                }

                for (var i = 1; i <= n; i++) {
                    var r = Math.floor((i - 1) / cols), c = (i - 1) % cols;
                    // A last row with a gap in it is centred under the rest,
                    // rather than left with the hole on its right.
                    var inRow = Math.min(cols, n - r * cols);
                    var indent = (blockW - ((inRow - 1) * dx + figW * scale)) / 2;
                    var x = originX + indent - figLeft * scale + c * dx;
                    var y = originY + r * dy;
                    deck.setShapeBox(part, name('Head', i),
                        { x: x, y: y, cx: first.cx * scale, cy: first.cy * scale });
                    deck.setShapeBox(part, name('Body', i), {
                        x: x + (firstBody.x - first.x) * scale,
                        y: y + (firstBody.y - first.y) * scale,
                        cx: firstBody.cx * scale, cy: firstBody.cy * scale
                    });
                    var gave = i <= b.gave;
                    ['Head', 'Body'].forEach(function (kind) {
                        deck.setShapeFill(part, name(kind, i),
                            gave ? BOARD_FILL : null,
                            gave ? null : { color: BOARD_FILL, widthPt: 1 });
                    });
                    log.figures++;
                }
            }
        }
        return log;
    }

    // ---- tables -------------------------------------------------------------
    // Slide 10 restates the constituency chart as a table: a header of fiscal
    // years, one row per constituent type in the deck's own order, and a
    // totals row. The rule across its middle separates the three types slide 8
    // charts from the four on slide 9, so the order is not decorative.
    //
    // The first column is left alone - the type names and "Totals" are the
    // template's, and a type with nothing to show keeps its row rather than
    // closing the gap, the same reasoning as the empty gift levels.
    function tableOps(v) {
        var c = v.charts;
        if (!c || !c.slide6) return [];
        var lead = leadYears(v, c.slide6.categories.length);
        var years = c.slide6.categories.slice(lead);
        var byType = Object.create(null);
        c.slide6.rows.forEach(function (r) { byType[r.type] = r.values.slice(lead); });

        var rows = [[undefined].concat(years)];
        CONSTITUENCY_ORDER.forEach(function (type) {
            var vals = byType[type] || [];
            rows.push([undefined].concat(years.map(function (_, i) {
                return vals[i] === '' || vals[i] === null || vals[i] === undefined
                    ? '' : cur(vals[i]);
            })));
        });
        rows.push([undefined].concat(years.map(function (_, i) {
            return cur(v['TPRYear' + (lead + i + 1) + 'Total']);
        })));

        // Years before the client's first come out of the table altogether.
        return [{ slide: S.constituencyTable, shape: 'Table 17', rows: rows,
                  drop: lead ? Array.apply(null, Array(lead)).map(function (_, k) { return k + 1; }) : [] }];
    }

    function dropTableColumns(deck, part, name, drop) {
        var sh = deck.findShapes(part, name)[0];
        if (!sh || !drop.length) return 0;
        var colRe = /<a:gridCol\b([^>]*?)(\/>|>[\s\S]*?<\/a:gridCol>)/g;
        var cols = sh.xml.match(colRe) || [];
        if (/gridSpan|hMerge|vMerge/.test(sh.xml) || drop.some(function (k) { return k < 1 || k >= cols.length; })) return 0;
        var width = function (col) { return +(/\bw="(\d+)"/.exec(col) || [0, 0])[1]; };
        var freed = drop.reduce(function (a, k) { return a + width(cols[k]); }, 0);
        var keep = cols.map(function (_, k) { return k; }).filter(function (k) { return drop.indexOf(k) < 0; });
        var share = Math.floor(freed / (keep.length - 1)), rest = freed - share * (keep.length - 1);
        var grid = keep.map(function (k, j) {
            if (j === 0) return cols[k];
            var w = width(cols[k]) + share + (j === keep.length - 1 ? rest : 0);
            return cols[k].replace(/\bw="\d+"/, 'w="' + w + '"');
        }).join('');
        var x = sh.xml.replace(/<a:tblGrid>[\s\S]*?<\/a:tblGrid>/, function () { return '<a:tblGrid>' + grid + '</a:tblGrid>'; });
        x = x.replace(/(<a:tr\b[^>]*>)([\s\S]*?)(<\/a:tr>)/g, function (_, open, body, close) {
            var cells = body.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || [];
            var tail = body.slice(body.lastIndexOf('</a:tc>') + 7);
            return open + cells.filter(function (_, k) { return drop.indexOf(k) < 0; }).join('') + tail + close;
        });
        var xml = deck.xml(part);
        deck.setXml(part, xml.slice(0, sh.start) + x + xml.slice(sh.end));
        return drop.length;
    }

    function constituencyBoxes(deck, parts, values) {
        var log = { moved: 0, removed: 0, missing: [] };
        var lead = leadYears(values, 5);
        if (!lead) return log;
        var n = 5 - lead;
        [S.constituency, S.constituencyIndFF, S.constituencyInst].forEach(function (slide) {
            if (pending(slide)) return;
            var part = parts[slide - 1];
            if (!part) return;
            var box = [];
            for (var i = 1; i <= 5; i++) box[i] = deck.shapeBox(part, 'TPRYear' + i + 'Total');
            if (box.slice(1).some(function (b) { return !b; })) { log.missing.push(slide + ':TPRYear*Total'); return; }
            var mid = function (b) { return b.x + b.cx / 2; };
            var step = (mid(box[5]) - mid(box[1])) / 4, left = mid(box[1]) - step / 2;
            for (var j = 1; j <= 5; j++) {
                var names = ['TPRYear' + j + 'Total'].concat(j > 1 ? ['TPRYear' + j + 'Change'] : []);
                if (j > n) {
                    names.forEach(function (nm) {
                        if (deck.removeShape(part, nm)) log.removed++; else log.missing.push(slide + ':' + nm);
                    });
                    continue;
                }
                var shift = Math.round(left + (j - 0.5) * 5 * step / n - mid(box[j]));
                names.forEach(function (nm) {
                    var b = deck.shapeBox(part, nm);
                    if (b && deck.moveShape(part, nm, b.x + shift, null)) log.moved++;
                    else log.missing.push(slide + ':' + nm);
                });
            }
        });
        return log;
    }

    function imageOps(deck, parts, opts) {
        opts = opts || {};
        var out = { images: 0, logoRemoved: false, mapsRemoved: 0 };
        function partFor(n) { return parts[n - 1] || null; }

        if (partFor(S.title)) {
            if (opts.logo && opts.logo.bytes) {
                if (deck.replaceImage(partFor(S.title), 'ClientLogo', opts.logo.bytes, opts.logo.ext)) out.images++;
            } else if (deck.removeShape(partFor(S.title), 'ClientLogo')) {
                out.logoRemoved = true;
            }
        }

        var maps = opts.maps || {};
        [[S.maps.all, 'AllDonors', maps.all], [S.maps.major, 'MajorDonors', maps.major],
         [S.maps.regional, 'RegionalDonors', maps.regional], [S.maps.local, 'LocalDonors', maps.local]]
            .forEach(function (m) {
                if (!partFor(m[0])) return;
                if (m[2]) {
                    if (deck.replaceImage(partFor(m[0]), m[1], m[2], 'png')) out.images++;
                } else if (deck.removeShape(partFor(m[0]), m[1])) {
                    out.mapsRemoved++;
                }
            });
        return out;
    }

    // ---- a line's labels over columns ---------------------------------------
    // Where a line runs across columns - donors over revenue on slide 11 - its
    // labels sit just above each point, and a point inside a column puts its
    // label on the column: dark grey on dark teal, which cannot be read. Each label
    // is placed here against the column behind it and given whichever colour
    // reads better there, white or the series' own dark grey. A label that
    // would straddle a column's top is moved below its point, into the column,
    // so no label is ever half on the column and half off it.
    //
    // To know where anything lands the axes have to be known, so both are
    // fixed here, the way the engine fixes a bar chart's axis before lifting
    // its labels: zero to a round number just above the data.
    var LABEL_LINE = 1.368;           // a label's height, in multiples of its font size
    var LABEL_GAP = 3;                // points between a point and a label above or below it
    var WHITE = 'FFFFFF';
    function niceMax(dataMax) {
        if (!(dataMax > 0)) return 1;
        var head = dataMax * 1.05;
        var step = Math.pow(10, Math.floor(Math.log(head / 10) / Math.LN10));
        [1, 2, 5, 10].some(function (m) {
            if (step * m >= head / 10) { step = step * m; return true; }
            return false;
        });
        return Math.ceil(head / step) * step;
    }
    function luminance(hex) {
        var c = [0, 2, 4].map(function (i) {
            var v = parseInt(hex.slice(i, i + 2), 16) / 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    function contrast(a, b) {
        var x = luminance(a), y = luminance(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    }
    function contrastLineLabels(deck, cp, frame) {
        var xml = deck.xml(cp);
        if (xml === null || !frame) return 0;
        var bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
        var line = /<c:lineChart>[\s\S]*?<\/c:lineChart>/.exec(xml);
        var lay = /<c:plotArea><c:layout>[\s\S]*?<\/c:layout>/.exec(xml);
        var hFrac = lay && /<c:layoutTarget val="inner"\/>/.test(lay[0]) && /<c:h val="([^"]+)"\/>/.exec(lay[0]);
        var wFrac = lay && /<c:w val="([^"]+)"\/>/.exec(lay[0]);
        if (!bar || !line || !hFrac || !wFrac || !/<c:grouping val="stacked"\/>/.test(bar[0])) return 0;

        var theme = {};
        (deck.xml('ppt/theme/theme1.xml') || '').replace(/<a:(accent\d|dk\d|lt\d)><a:(?:srgbClr val|sysClr val="\w+" lastClr)="([0-9A-Fa-f]{6})"/g,
            function (m, k, v) { theme[k] = v.toUpperCase(); return m; });
        theme.tx1 = theme.dk1; theme.bg1 = theme.lt1;
        var values = function (ser) {
            var block = /<c:val>[\s\S]*?<\/c:val>/.exec(ser);
            var count = block && /<c:ptCount val="(\d+)"\/>/.exec(block[0]);
            var out = new Array(count ? Number(count[1]) : 0), m, pt = /<c:pt idx="(\d+)"[^>]*><c:v>([^<]*)<\/c:v>/g;
            while (block && (m = pt.exec(block[0]))) out[Number(m[1])] = num(m[2]);
            return out;
        };
        var colourOf = function (ser) {
            var f = /<c:spPr><a:solidFill>(<a:(srgbClr|schemeClr) val="(\w+)"\/>)/.exec(ser);
            if (!f) return null;
            return f[2] === 'srgbClr' ? f[3].toUpperCase() : (theme[f[3]] || null);
        };
        var cols = (bar[0].match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(function (s) {
            return { v: values(s), colour: colourOf(s) };
        });
        var lineSer = (line[0].match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []);
        if (lineSer.length !== 1 || cols.some(function (c) { return !c.colour; })) return 0;
        var pts = values(lineSer[0]);
        var dl = /<c:dLbls>[\s\S]*?<\/c:dLbls>/.exec(lineSer[0]);
        if (!dl || !/<c:showVal val="1"\/>/.test(dl[0]) || !/<c:dLblPos val="t"\/>/.test(dl[0])) return 0;
        var txPr = /<c:txPr>[\s\S]*?<\/c:txPr>/.exec(dl[0]);
        var dark = txPr && /<a:defRPr[^>]*>\s*<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(txPr[0]);
        var size = txPr && /<a:defRPr[^>]*\bsz="(\d+)"/.exec(txPr[0]);
        if (!txPr || !dark) return 0;
        // the series' own label colour, as it renders: tx1 at 75% / 25%
        var darkHex = (function () {
            var s = /<a:srgbClr val="(\w{6})"/.exec(dark[1]);
            if (s) return s[1];
            var base = theme[(/<a:schemeClr val="(\w+)"/.exec(dark[1]) || [])[1]] || '000000';
            var mod = Number((/lumMod val="(\d+)"/.exec(dark[1]) || [0, 100000])[1]) / 100000;
            var off = Number((/lumOff val="(\d+)"/.exec(dark[1]) || [0, 0])[1]) / 100000;
            return [0, 2, 4].map(function (i) {
                var v = Math.round(Math.min(255, parseInt(base.slice(i, i + 2), 16) * mod + 255 * off));
                return (v < 16 ? '0' : '') + v.toString(16);
            }).join('').toUpperCase();
        })();

        var n = pts.length, totals = [];
        for (var c = 0; c < n; c++) {
            totals.push(cols.reduce(function (a, col) { return a + Math.max(0, num(col.v[c]) || 0); }, 0));
        }
        var colMax = niceMax(Math.max.apply(Math, totals));
        var lineMax = niceMax(Math.max.apply(Math, pts.map(function (v) { return num(v) || 0; })));

        // The axes the two charts plot against, by id, then fixed. CT_Scaling
        // runs orientation, max, min - a max after the min is a broken file.
        var axIds = function (block) { return (block.match(/<c:axId val="(\d+)"\/>/g) || []).map(function (a) { return /\d+/.exec(a)[0]; }); };
        var pin = function (id, max) {
            xml = xml.replace(/<c:valAx>[\s\S]*?<\/c:valAx>/g, function (ax) {
                if (ax.indexOf('<c:axId val="' + id + '"/>') !== 0 && ax.indexOf('<c:valAx><c:axId val="' + id + '"/>') !== 0) return ax;
                return ax.replace(/<c:scaling>[\s\S]*?<\/c:scaling>/, function () {
                    return '<c:scaling><c:orientation val="minMax"/><c:max val="' + max + '"/><c:min val="0"/></c:scaling>';
                });
            });
        };
        var barAx = axIds(bar[0]), lineAx = axIds(line[0]);
        if (barAx.length !== 2 || lineAx.length !== 2) return 0;
        pin(barAx[1], colMax);
        pin(lineAx[1], lineMax);

        var plotH = frame.cy / 12700 * Number(hFrac[1]);
        var plotW = frame.cx / 12700 * Number(wFrac[1]);
        var gap = num((/<c:gapWidth val="(\d+)"\/>/.exec(bar[0]) || [])[1]);
        var colW = plotW / n / (1 + (gap === null ? 150 : gap) / 100);
        var fontPt = size ? Number(size[1]) / 100 : 9;
        var lblH = fontPt * LABEL_LINE;
        var fmt = (/<c:formatCode>([^<]*)<\/c:formatCode>/.exec(lineSer[0]) || [])[1] || '';

        var labels = [];
        for (var i = 0; i < n; i++) {
            var v = num(pts[i]);
            if (v === null) continue;
            var y = v / lineMax * plotH;                       // points above the axis
            var top = totals[i] / colMax * plotH;
            var text = /#,##/.test(fmt) ? Math.round(v).toLocaleString('en-US') : String(v);
            if (text.length * fontPt * 0.62 > colW) continue;   // wider than its column: leave it be
            var above = [y + LABEL_GAP, y + LABEL_GAP + lblH];
            var below = [y - LABEL_GAP - lblH, y - LABEL_GAP];
            var pos = 't', span = above;
            if (above[0] >= top) continue;                     // clear of the column: as designed
            if (above[1] > top) {                              // would straddle the column's top
                if (below[0] < 0) continue;
                pos = 'b'; span = below;
            }
            // the segment behind the middle of the label
            var mid = (span[0] + span[1]) / 2, at = 0, behind = null;
            for (var k = 0; k < cols.length; k++) {
                at += Math.max(0, num(cols[k].v[i]) || 0) / colMax * plotH;
                if (mid <= at) { behind = cols[k].colour; break; }
            }
            if (!behind) continue;
            var colour = contrast(WHITE, behind) > contrast(darkHex, behind) ? WHITE : null;
            if (!colour && pos === 't') continue;
            labels.push('<c:dLbl><c:idx val="' + i + '"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>'
                + (colour ? txPr[0].replace(dark[0], dark[0].replace(dark[1], '<a:srgbClr val="' + colour + '"/>')) : txPr[0])
                + '<c:dLblPos val="' + pos + '"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/>'
                + '<c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbl>');
        }
        var ser = lineSer[0].replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, '');
        var fresh = ser.replace('<c:dLbls>', function () { return '<c:dLbls>' + labels.join(''); });
        xml = xml.replace(lineSer[0], function () { return fresh; });
        deck.setXml(cp, xml);
        return labels.length;
    }

    // The drawn legend beside each gift-level chart: a group per year, newest
    // on top. A year before the client's first goes, swatch and label; it is
    // the oldest, so the bottom row, and nothing above it moves.
    var LEGEND_ROWS = {};    // Year1 (oldest) to Year3, by slide
    LEGEND_ROWS[S.giftLevelAll]   = ['Group 13', 'Group 12', 'Group 9'];
    LEGEND_ROWS[S.giftLevelMajor] = ['Group 21', 'Group 20', 'Group 19'];
    LEGEND_ROWS[S.giftLevelBelow] = ['Group 21', 'Group 20', 'Group 19'];
    function giftLevelLegend(deck, parts, values) {
        var log = { removed: 0, missing: [] };
        Object.keys(LEGEND_ROWS).forEach(function (slide) {
            var part = parts[slide - 1], rows = LEGEND_ROWS[slide];
            if (!part || pending(Number(slide))) return;
            rows.forEach(function (nm, i) {
                if (!beforeFirst(values, values['DistributionByLevelYear' + (i + 1)])) return;
                if (deck.removeShape(part, nm)) log.removed++;
                else log.missing.push(slide + ':' + nm);
            });
        });
        return log;
    }

    // '5 Year Donors' and its icon, the last row of the takeaways column, for
    // a client with under five years (see hasFiveYears).
    function fiveYearRow(deck, parts, values) {
        var part = parts[S.takeaways - 1];
        if (!part || pending(S.takeaways) || hasFiveYears(values)) return [];
        return deck.removeShape(part, 'Group 99') ? [] : [S.takeaways + ':Group 99'];
    }

    // ---- how the client compares --------------------------------------------
    // "How [client] compares" (Duke, 29 Dec 2026; OPEN_ITEMS.md): up to six of
    // the client's figures for its last full year against its peers, other
    // Alford clients only. values.benchmark is the peer group alford_pipeline.js
    // chose from what the run monitor publishes, or null. One year, the
    // group's own, so there is no run of years here for leadYears to trim. A
    // row needs the figure from the group and from the client; with fewer than
    // three the slide comes out. Hey Fundraiser!'s slide works the same way in
    // its own files; the verdicts and positions are the same arithmetic.
    var COMPARE_MIN_ROWS = 3;
    var COMPARE_ROWS = [
        { key: 'retentionRate',     lower: false, text: function (x) { return pct(x, 0); } },
        { key: 'medianGift',        lower: false, text: cur },
        { key: 'newDonorShare',     lower: false, text: function (x) { return pct(x, 0); } },
        { key: 'avgGiftPerDonor',   lower: false, text: cur },
        { key: 'top1PctShare',      lower: true,  text: function (x) { return pct(x, 0); } },
        { key: 'costToRaiseDollar', lower: true,  text: money2 }
    ];
    // Where p10 and p90 sit along a row's track, the same on every row. What
    // lies beyond them has the last eighth at each end; a client further out
    // still sits at the end of the track.
    var COMPARE_LOW = 0.12, COMPARE_HIGH = 0.88;
    var PCTS = [10, 25, 50, 75, 90];
    var COMPARE_SECTOR = {
        arts_culture: 'arts and culture organizations', education: 'education organizations',
        healthcare: 'healthcare organizations', human_services: 'human services organizations',
        environmental: 'environmental organizations', religion: 'religious organizations',
        associations: 'associations and national organizations', family_foundation: 'community foundations'
    };
    var COMPARE_SIZE = {
        under_250k: 'under $250K', '250k_1m': '$250K\u20131M', '1m_5m': '$1\u20135M',
        '5m_25m': '$5\u201325M', '25m_plus': '$25M or more'
    };
    var COMPARE_REGION = { northeast: 'Northeast', midwest: 'Midwest', south: 'South', west: 'West' };

    function finite(x) { return typeof x === 'number' && isFinite(x); }
    function comparisonRows(v) {
        var b = v && v.benchmark;
        if (!b || !b.figures || !b.client) return [];
        var out = [];
        COMPARE_ROWS.forEach(function (r, i) {
            var f = b.figures[r.key], x = b.client[r.key];
            if (!f || !finite(x) || !PCTS.every(function (p) { return finite(f['p' + p]); })) return;
            out.push({ index: i + 1, row: r, peers: f, client: x });
        });
        return out;
    }
    // The share of peers below x, between two published percentiles. Only
    // asked outside the middle half and inside the middle 80%.
    function percentileOf(f, x) {
        for (var i = 1; i < PCTS.length; i++) {
            var a = f['p' + PCTS[i - 1]], b = f['p' + PCTS[i]];
            if (x <= b) return b === a ? PCTS[i] : PCTS[i - 1] + (PCTS[i] - PCTS[i - 1]) * (x - a) / (b - a);
        }
        return 90;
    }
    function verdict(f, x, lowerIsBetter) {
        if (x >= f.p25 && x <= f.p75) return 'In line with peers';
        var high = x > f.p75;
        var word = high === !lowerIsBetter ? 'Ahead of ' : 'Behind ';
        if (x < f.p10 || x > f.p90) return word + 'more than 90% of peers';
        var below = percentileOf(f, x);
        return word + round(high ? below : 100 - below, 0) + '% of peers';
    }
    function trackPosition(f, x) {
        if (f.p90 === f.p10) return x < f.p10 ? 0 : x > f.p90 ? 1 : 0.5;
        var at = COMPARE_LOW + (COMPARE_HIGH - COMPARE_LOW) * (x - f.p10) / (f.p90 - f.p10);
        return Math.max(0, Math.min(1, at));
    }
    // Who the peers are, in the words the group's level allows and no others.
    function peerWords(b) {
        var s = 'organizations';
        if (b.level !== 'brand') s = COMPARE_SECTOR[b.sector] || s;
        if (b.level === 'sector_size_region') s += ' in the ' + (COMPARE_REGION[b.region] || b.region);
        if (/size/.test(b.level)) s += ' raising ' + (COMPARE_SIZE[b.size] || b.size);
        return s;
    }
    // FY26-style, as every year in Alford's deck.
    function comparisonSubtitle(b) {
        return fy(b.fy) + ', among ' + b.orgs + ' ' + peerWords(b) + ' that Alford has worked with';
    }
    function comparisonFooter(b) {
        var same = { sector_size_region: ' in the same sector, size and region',
                     sector_size: ' in the same sector and size', sector: ' in the same sector' }[b.level] || '';
        return 'Peers are other organizations Alford has worked with' + same
            + '. None is named or identifiable; a group is shown only with 10 or more.';
    }
    // The rows kept share the space the six were drawn in, no further apart
    // than half as much again.
    var COMPARE_SPREAD = 1.5;
    // A long client name takes a smaller size rather than a second line, which
    // would run into the subtitle: [longest title in characters, size].
    var COMPARE_TITLE_SIZES = [[44, 0], [58, 1600], [Infinity, 1300]];

    function comparisonOps(deck, part, values) {
        var log = { written: 0, removed: 0, missing: [] };
        var rows = comparisonRows(values);
        if (!part || rows.length < COMPARE_MIN_ROWS) return log;
        var b = values.benchmark;
        function write(name, s) {
            if (deck.setText(part, name, s)) log.written++; else log.missing.push(name);
        }
        var title = 'How ' + values.ClientName + ' compares';
        write('CompareTitle', title);
        var size = COMPARE_TITLE_SIZES.filter(function (t) { return title.length <= t[0]; })[0][1];
        if (size) {
            var sh = deck.findShapes(part, 'CompareTitle')[0], xml = deck.xml(part);
            deck.setXml(part, xml.slice(0, sh.start) + sh.xml.replace(/(<a:rPr\b[^>]*?)\s+sz="\d+"/g, '$1').replace(/<a:rPr\b/g, '<a:rPr sz="' + size + '"') + xml.slice(sh.end));
        }
        write('CompareSubtitle', comparisonSubtitle(b));
        write('CompareFooter', comparisonFooter(b));

        var first = deck.shapeBox(part, 'Compare1_Row'), last = deck.shapeBox(part, 'Compare' + COMPARE_ROWS.length + '_Row');
        if (!first || !last) { log.missing.push('Compare1_Row'); return log; }
        var drawn = (last.y - first.y) / (COMPARE_ROWS.length - 1);
        var pitch = Math.min(drawn * COMPARE_SPREAD, (last.y - first.y + drawn) / rows.length);
        var kept = {};
        rows.forEach(function (r, place) {
            var n = 'Compare' + r.index + '_', f = r.peers, track = deck.shapeBox(part, n + 'Track');
            kept[r.index] = true;
            if (!track) { log.missing.push(n + 'Track'); return; }
            function at(x) { return track.x + track.cx * trackPosition(f, x); }
            // one shape across, height and row unchanged
            function span(name, x, cx) {
                var box = deck.shapeBox(part, n + name);
                if (!box) { log.missing.push(n + name); return; }
                deck.setShapeBox(part, n + name, { x: Math.round(x), y: box.y, cx: Math.round(cx === undefined ? box.cx : cx), cy: box.cy });
            }
            function centre(name, x) {
                var box = deck.shapeBox(part, n + name);
                if (!box) { log.missing.push(n + name); return; }
                span(name, x - box.cx / 2);
            }
            span('Wide', at(f.p10), at(f.p90) - at(f.p10));
            span('Middle', at(f.p25), at(f.p75) - at(f.p25));
            centre('Median', at(f.p50));
            centre('MedianValue', at(f.p50));
            centre('Dot', at(r.client));
            centre('DotValue', at(r.client));
            write(n + 'MedianValue', r.row.text(f.p50));
            write(n + 'DotValue', r.row.text(r.client));
            write(n + 'Value', r.row.text(r.client));
            write(n + 'Verdict', verdict(f, r.client, r.row.lower));
            deck.moveShape(part, n + 'Row', null, Math.round(first.y + pitch * place + (pitch - drawn) / 2));
        });
        COMPARE_ROWS.forEach(function (r, i) {
            if (kept[i + 1]) return;
            if (deck.removeShape(part, 'Compare' + (i + 1) + '_Row')) log.removed++;
            else log.missing.push('Compare' + (i + 1) + '_Row');
        });
        return log;
    }
    // Every shape comparisonOps addresses, for shapenames.js.
    function requiredShapes() {
        var out = [];
        function need(shape, kind) { out.push({ slide: S.comparison, shape: shape, kind: kind }); }
        ['CompareTitle', 'CompareSubtitle', 'CompareFooter'].forEach(function (n) { need(n, 'text'); });
        COMPARE_ROWS.forEach(function (r, i) {
            var n = 'Compare' + (i + 1) + '_';
            ['Row', 'Track', 'Wide', 'Middle', 'Median', 'Dot'].forEach(function (x) { need(n + x, 'geometry'); });
            ['Label', 'DotValue', 'MedianValue', 'Value', 'Verdict'].forEach(function (x) { need(n + x, 'text'); });
        });
        return out;
    }

    // ---- putting it together ------------------------------------------------
    // deck     an alford_deck Deck over the template
    // values   alford_ppt_compute output
    // opts     { XLSX, now, logo: {bytes, ext}, maps: {all,major,regional,local},
    //            images: false to skip every image }
    function fill(deck, values, opts) {
        opts = opts || {};
        var parts = deck.slideParts();
        var log = { text: 0, skipped: 0, charts: 0, images: 0, missing: [] };
        function partFor(n) { return parts[n - 1] || null; }

        textOps().forEach(function (o) {
            var part = partFor(o.slide);
            if (!part || pending(o.slide)) return;
            var s = (o.paragraphs || o.text)(values, opts);
            if (s === null || s === undefined) { log.skipped++; return; }
            var ok = o.paragraphs ? deck.setParagraphs(part, o.shape, s)
                   : o.token ? deck.replaceToken(part, o.shape, o.token, s)
                             : deck.setText(part, o.shape, s);
            if (!ok) { log.missing.push(o.slide + ':' + o.shape + (o.token ? '/' + o.token : '')); return; }
            log.text++;
            if (o.color) {
                var rgb = o.color(values);
                if (rgb) deck.setColor(part, o.shape, rgb);
            }
        });

        // The two gift-level slides beneath the first carry nothing but a
        // title: the chart and its legend are copied over from the first, as
        // the macro did with a clipboard paste, before each copy is given its
        // own slice of the data. 2.0 draws both on every slide, so today this
        // copies nothing; it is kept for a template that goes back to bare
        // slides.
        if (!pending(S.giftLevelAll)) {
            ['Distribution by Gift Level', 'Legend'].forEach(function (name) {
                [S.giftLevelMajor, S.giftLevelBelow].forEach(function (n) {
                    if (!partFor(n) || pending(n)) return;
                    // Only where the slide has none of its own. In 1.0 these
                    // two were bare but for a title and the macro pasted the
                    // chart across from the first; the 2.0 template draws all
                    // three, so copying put a second chart on top of the one
                    // already there - two charts, two legends, two sets of
                    // year labels, each drawn over the other.
                    if (deck.findShapes(partFor(n), name).length) return;
                    if (deck.copyShape(partFor(S.giftLevelAll), partFor(n), name)) log.copied = (log.copied || 0) + 1;
                    else log.missing.push(n + ':' + name + ' (copy)');
                });
            });
        }

        chartOps(values).forEach(function (o) {
            var part = partFor(o.slide);
            if (!part || pending(o.slide)) return;
            var cp = deck.chartPartFor(part, o.shape);
            if (!cp) { log.missing.push(o.slide + ':' + o.shape + ' (chart)'); return; }
            if (deck.setChartData(cp, o.data)) log.charts++;
            // A series dropped above is gone from the chart, so both of these
            // line up with what is left, not with what was asked for.
            var live = o.data.series.filter(function (s) { return s !== null; });
            var sized = 0;
            if (o.data.fitLabels) {
                sized = deck.fitBarLabels(cp, deck.shapeBox(part, o.shape),
                    live.map(function (s) {
                        return s.values.map(function (v) { return num(v) === null ? '' : cur(v); });
                    }), { maxSize: opts.maxLabelSize || MAX_LABEL_SIZE });
                if (sized) log.sized = (log.sized || 0) + 1;
            }
            if (o.data.liftLabels) {
                // No values passed: it reads them back out of the chart,
                // which is the only place that knows what order the series
                // ended up in once they were matched by name.
                var up = deck.liftSmallBarLabels(cp, deck.shapeBox(part, o.shape),
                    { fontSize: sized || undefined, liftedSize: o.data.liftedSize });
                if (up) log.lifted = (log.lifted || 0) + up;
            }
            // After the lift, which clears the template's own point labels.
            if (o.data.hideZeroLabels) {
                var gone = deck.hideZeroLabels(cp);
                if (gone) log.zeroLabels = (log.zeroLabels || 0) + gone;
            }
            if (o.data.lineLabelContrast) {
                var moved = contrastLineLabels(deck, cp, deck.shapeBox(part, o.shape));
                if (moved) log.lineLabels = (log.lineLabels || 0) + moved;
            }
            if (o.data.pieLabels) {
                deck.setPieLabelOffsets(cp, deck.shapeBox(part, o.shape),
                                        o.data.series[0].values, o.data.pieLabels);
            }
        });

        if (!pending(S.journey[0])) {
            var jl = journeyOps(deck, parts, values);
            if (jl.text) log.journeyText = jl.text;
            if (jl.figures) log.journeyFigures = jl.figures;
            if (jl.trimmed) log.journeyTrimmed = jl.trimmed;
            jl.missing.forEach(function (m) { log.missing.push(S.journey[0] + '+:' + m); });
        }

        if (!pending(S.board)) {
            var bl = boardOps(deck, parts, values);
            if (bl.text) log.boardText = bl.text;
            if (bl.figures) log.boardFigures = bl.figures;
            if (bl.added || bl.removed) log.boardResized = (bl.added || 0) + (bl.removed || 0);
            bl.missing.forEach(function (m) { log.missing.push(S.board + ':' + m); });
        }

        var cb = constituencyBoxes(deck, parts, values);
        if (cb.moved) log.constituencyBoxesMoved = cb.moved;
        if (cb.removed) log.constituencyBoxesRemoved = cb.removed;
        cb.missing.forEach(function (m) { log.missing.push(m); });

        var gl = giftLevelLegend(deck, parts, values);
        if (gl.removed) log.legendRowsRemoved = gl.removed;
        gl.missing.forEach(function (m) { log.missing.push(m); });

        fiveYearRow(deck, parts, values).forEach(function (m) { log.missing.push(m); });

        tableOps(values).forEach(function (o) {
            var part = partFor(o.slide);
            if (!part || pending(o.slide)) return;
            if (o.drop && o.drop.length) {
                if (dropTableColumns(deck, part, o.shape, o.drop)) log.tableColumnsDropped = o.drop.length;
                else log.missing.push(o.slide + ':' + o.shape + ' (columns)');
            }
            if (deck.setTableText(part, o.shape, o.rows)) log.tables = (log.tables || 0) + 1;
            else log.missing.push(o.slide + ':' + o.shape + ' (table)');
        });

        var hidden = {};
        hiddenShapes(values).forEach(function (h) {
            if (pending(h.slide)) return;
            var part = partFor(h.slide);
            hidden[h.slide + ':' + h.shape] = true;
            if (part && deck.hideShape(part, h.shape)) log.hidden = (log.hidden || 0) + 1;
        });
        log.moved = reflow(deck, partFor(S.avgMedianGift), partFor(S.retention), hidden);

        if (opts.images !== false) {
            var img = imageOps(deck, parts, opts);
            log.images += img.images;
            if (img.logoRemoved) log.logoRemoved = true;
            if (img.mapsRemoved) log.mapsRemoved = img.mapsRemoved;
        }

        PENDING_SHAPES.forEach(function (s) {
            if (pending(s.slide)) return;      // the whole slide is going anyway
            var part = partFor(s.slide);
            if (part && deck.removeShape(part, s.shape)) log.pendingRemoved = (log.pendingRemoved || 0) + 1;
        });

        if (!pending(S.takeaways)) {
            var btt = beyondTheTotals(deck, partFor(S.takeaways), values);
            if (btt.written) log.beyondTheTotals = btt.written;
            if (btt.removed) log.beyondTheTotalsRemoved = btt.removed;
            if (btt.missing.length) log.missing = log.missing.concat(btt.missing);
        }

        var cmp = comparisonOps(deck, partFor(S.comparison), values);
        if (cmp.written) log.comparison = cmp.written;
        if (cmp.removed) log.comparisonRowsRemoved = cmp.removed;
        cmp.missing.forEach(function (m) { log.missing.push(S.comparison + ':' + m); });

        log.deleted = deck.deleteSlides(slidesToDelete(values, opts));
        // Last, once nothing else will change a chart: each chart's embedded
        // workbook is written from the chart itself, so Edit Data in
        // PowerPoint finds the figures the slide shows, where the chart looks.
        if (opts.XLSX) {
            var wbk = deck.syncChartWorkbooks(opts.XLSX);
            log.workbooks = wbk.charts;
            if (wbk.conflicts.length) log.workbookConflicts = wbk.conflicts;
        }
        return log;
    }

    return { fill: fill, textOps: textOps, chartOps: chartOps, hiddenShapes: hiddenShapes,
             slidesToDelete: slidesToDelete, slideGates: slideGates, imageOps: imageOps,
             tableOps: tableOps, requiredShapes: requiredShapes,
             comparisonRows: comparisonRows, comparisonOps: comparisonOps,
             slides: S, pending: PENDING, constituencyOrder: CONSTITUENCY_ORDER,
             journeyOps: journeyOps, journeySentence: journeySentence, emphasise: emphasise, boardOps: boardOps,
             beyondTheTotals: beyondTheTotals, beyondTheTotalsMetrics: BEYOND_THE_TOTALS, bttFrame: BTT_FRAME,
             _format: { n0: n0, money0: money0, cur: cur, pct: pct, fy: fy, round: round } };
}));
