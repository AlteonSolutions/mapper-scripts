/*
 * hf_deck_fill.js — the Hey Fundraiser! 360° Analytics deck's fill map.
 *
 * Ported from alford_deck_fill.js. The two decks ask the same questions of the
 * same figures - alford_ppt_compute works them out for both - and most of
 * HF's slides are Alford's re-skinned, so most of what follows is Alford's
 * map with HF's slide numbers. What is HF's own:
 *
 *   - no "all constituencies" stack and no Average & Median Gift slide
 *   - the constituency table lists its types in a different order
 *   - "More Takeaways" holds two optional figures where Alford's "Beyond the
 *     Totals" holds five
 *   - every gift-level slide draws its own chart and legend
 *   - the donor journey's base slide leads with the cohort as a big number,
 *     its first follow-up slide carries a Came back row, and the palette is
 *     HF's
 *   - Board Giving is four lines of findings and one bar chart
 *   - retention by gift level plots its years newest first
 *   - "How [client] compares" is built by the template build, in HF's look
 *   - the title slide has no date or contact, and its "Confidentially
 *     Provided For:" label goes with the client's logo
 *
 * The template is built from the designed deck by tools/build_hf_deck.js,
 * which is where every name below comes from. test/alford/shapenames.js
 * checks each of them against the template.
 *
 * As with Alford's, the slide numbers are the template's all the way through:
 * slides are deleted last, in one pass.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.HFDeckFill = factory();
}(typeof self !== 'undefined' ? self : this, function () {

    var GREEN = '006E63', RED = 'C00000';

    // Alford's ceiling for a bar's data label, for the same reason: eleven
    // matches the legend and axis text.
    var MAX_LABEL_SIZE = 11;

    // ---- where each thing lives in the template -----------------------------
    var S = {
        title:            1,
        about:            3,
        takeaways:        4,
        landscape:        5,
        nationalLandscape: 6,
        constituencyIndFF:   7,
        constituencyInst:    8,
        constituencyTable:   9,
        revenueByFY:     10,
        transactions:    11,
        giftLevelAll:    12,
        giftLevelMajor:  13,
        giftLevelBelow:  14,
        journey:        [15, 16, 17, 18, 19, 20],
        retention:       21,
        retentionByLevel: 22,
        comparison:      23,            // added by the template build
        analysisOfDonors: 24,
        board:           25,
        events:         [26, 27, 28],   // 28 is cloned in by the template build
        spotlights:      29,
        maps: { all: 30, major: 31, regional: 32, local: 33 }
    };

    // HF's order, top to bottom on the table and through each stack: the
    // first three are slide 7's individual giving, the last four slide 8's
    // institutions. Not Alford's order - Estate sits second here - so the
    // table is written from this list and never by position from Alford's.
    var CONSTITUENCY_ORDER = ['Individual', 'Estate', 'Family Foundation',
                              'Foundation', 'Organization', 'Government', 'Corporation'];

    // Nothing pending: every slide the design carries is filled. Kept, as in
    // Alford's map, for the next revision of the deck.
    var PENDING = [];
    function pending(slide) { return PENDING.indexOf(slide) >= 0; }

    // "More Takeaways", slide 4's third column: one figure every client has
    // (small gifts), five-year donors, which takes five years of data, and two
    // that rest on the pilot's inputs. A metric this client cannot supply
    // goes, group and all - icon, figure and label - and the rows under it
    // step up. A client with the years and no such donors is told 0.
    var BEYOND_THE_TOTALS = [
        { shape: '5 Year Donors', group: 'Google Shape;174;p4', icon: 'Graphic 15', key: 'Donors5Years',
          text: function (x, v) {
              return num(v.EndYear) - num(v.StartYear) < 4 ? '' : (n0(x) || '0') + ' Donors';
          } },
        { shape: 'BTT_CostToRaiseDollar',   group: 'BTT_CostToRaiseDollar_Metric',   icon: 'BTT_CostToRaiseDollar_Icon',   key: 'BTTCostToRaiseDollar',
          text: function (x) { return money2(x); } },
        { shape: 'BTT_MedianLifetimeValue', group: 'BTT_MedianLifetimeValue_Metric', icon: 'BTT_MedianLifetimeValue_Icon', key: 'BTTMedianLifetimeValue',
          text: function (x) { return cur(x); } }
    ];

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
        var r = Math.round(Math.abs(x) + 1e-9) * (x < 0 ? -1 : 1);
        return r / f;
    }
    function group(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

    // Format(n, "#,###") - zero prints as nothing at all.
    function n0(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0);
        if (r === 0) return '';
        return (r < 0 ? '-' : '') + group(String(Math.abs(r)));
    }
    // Format(n, "$#,###") - zero blank.
    function money0(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0);
        if (r === 0) return '';
        return (r < 0 ? '-$' : '$') + group(String(Math.abs(r)));
    }
    // FormatCurrency(n, 0) - zero prints as $0, negatives parenthesised.
    function cur(v) {
        var n = num(v);
        if (n === null) return '';
        var r = round(n, 0), s = '$' + group(String(Math.abs(r)));
        return r < 0 ? '(' + s + ')' : s;
    }
    // Format(n, "$#,##0.00")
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
    // A year's label. A client whose fiscal year starts in January keeps its
    // books by the calendar year, so the deck says 2025 rather than FY25
    // (Mary, December 2026); every other client reads FY25. fill() sets the
    // mode from the client's values before it writes anything.
    var FULL_YEARS = false;
    function fy(y) { return FULL_YEARS ? String(y) : 'FY' + String(y).slice(-2); }

    // The shared compute labels its years FY25 whatever the client. For a
    // calendar-year client every such label in the values becomes the full
    // year, the century taken from the run's last year. A copy: the caller's
    // values are not touched.
    function calendarYears(values) {
        var end = num(values.EndYear) || new Date().getFullYear();
        var century = end - end % 100;
        function full(yy) { var y = century + yy; return y > end + 1 ? y - 100 : y; }
        return (function walk(o) {
            if (typeof o === 'string') {
                var m = /^FY(\d{2})$/.exec(o);
                return m ? String(full(+m[1])) : o;
            }
            if (Array.isArray(o)) return o.map(walk);
            if (o && typeof o === 'object' && !(o instanceof Date)) {
                var out = {};
                for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = walk(o[k]);
                return out;
            }
            return o;
        })(values);
    }

    // How many years of a window of `len` ending at EndYear fall before the
    // client's first year. Those years have no data at all, so HF's charts
    // and table start at the client's first year instead of showing them
    // blank (Mary, December 2026). A year inside the client's history that
    // happens to be empty - an event that did not run - is not trimmed.
    function leadYears(v, len) {
        var end = num(v.EndYear), start = num(v.StartYear);
        if (end === null || start === null || !len) return 0;
        return Math.max(0, Math.min(len - 1, start - (end - len + 1)));
    }

    // The same rule where each year is a series rather than a bar: the last
    // three years side by side. True when the client's data starts later than
    // that, so there is nothing to draw for the year and nothing to name.
    function beforeFirst(v, year) {
        var start = num(v.StartYear);
        return start !== null && num(year) !== null && num(year) < start;
    }

    // ---- constituency revenue, shared by slides 7 to 9 ----------------------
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
    //   slide  template slide number
    //   shape  the <p:cNvPr name> on that slide
    //   token  replace this placeholder inside the shape instead of the whole text
    //   text   (values, opts) -> the string to write, or null to skip the write
    //   color  (values) -> "RRGGBB" to recolour the shape's runs
    function textOps() {
        var ops = [];
        function op(slide, shape, text, token, color) {
            ops.push({ slide: slide, shape: shape, text: text, token: token || null, color: color || null });
        }

        // About your analytics
        op(S.about, 'Fiscal Years Title', function (v) { return v.FYAnalyzed + ' Years'; });
        op(S.about, 'Constituents Title', function (v) { return n0(v.TotalUniqueDonors); });
        op(S.about, 'Fiscal Months Title', function (v) { return v.FYMonthRange; });

        // Takeaways. "More Takeaways"' two optional figures are written by
        // beyondTheTotals, which also takes them off when they are empty.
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
        op(S.takeaways, 'Net Donor Gain', function (v) { return n0(v.DonorsIncreased); }, 'AAA');
        op(S.takeaways, 'Donor Increase Giving', function (v) { return cur(v.IncreasedGiving); });
        op(S.takeaways, 'Net Donor Loss', function (v) { return n0(v.DonorsDecreased); }, 'AAA');
        op(S.takeaways, 'Donor Decrease Giving', function (v) { return cur(v.DecreasedGiving); });

        // Constituency totals above the bars, each change coloured by its
        // sign. Each slide totals only the types it charts, summed from the
        // rows - which is also how slide 9's totals row is built, so the
        // three agree.
        [[S.constituencyIndFF, CONSTITUENCY_ORDER.slice(0, 3)],
         [S.constituencyInst, CONSTITUENCY_ORDER.slice(3)]].forEach(function (p) {
            var slide = p[0], types = p[1];
            // Box i shows the i-th year the chart plots, which starts at the
            // client's first year; boxes past the last year are taken off,
            // and the rest moved under their bars, by constituencyBoxes.
            for (var i = 1; i <= 5; i++) {
                (function (i) {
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
                        // Nothing raised the year before: no change to report.
                        // Written blank, so the template's sample figure goes.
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

        // Giving landscape. The national figures are typed into the template
        // once a year; only the client's own fiscal year moves.
        op(S.landscape, 'Title', function (v) {
            return fy(v.LastFY) + ' Giving Compared to ' + fy(v.LandscapeFY || v.LastFY) + ' National Landscape';
        });
        op(S.nationalLandscape, 'Landscape Title', function (v) {
            return fy(v.LandscapeFY || v.LastFY) + ' National Landscape';
        });
        op(S.landscape, 'Client Name', function (v) { return v.ClientName; });
        op(S.landscape, 'Client Total Giving', function (v) {
            return money2((num(v.LYTotalRaised) || 0) / 1000000) + ' Million by source of contributions';
        });

        // The three years in each gift-level legend. HF draws a legend on all
        // three slides, so all three are written - and as fiscal years, the
        // way the rest of the deck labels a year and the design shows it.
        [S.giftLevelAll, S.giftLevelMajor, S.giftLevelBelow].forEach(function (slide) {
            [1, 2, 3].forEach(function (k) {
                op(slide, 'Year' + k, function (v) {
                    var y = v['DistributionByLevelYear' + k];
                    return beforeFirst(v, y) ? null : fy(y);     // giftLevelLegend takes the row off
                });
            });
        });

        // Retention, overall and by constituent type
        // The average gift panel beside New, Retained and Recovered: what a
        // donor in each group gave in the last full year, per donor rather
        // than per gift, since the slide is about donors (Duke, December
        // 2026). A group nobody is in - Recovered, at two years - shows a
        // dash, never "$0". The template's own figures are samples.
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
    function chartOps(v) {
        var c = v.charts, out = [];
        function chart(slide, shape, data) { out.push({ slide: slide, shape: shape, data: data }); }

        chart(S.revenueByFY, 'TotalRevenueandDonorChart', {
            categories: c.slide4.categories,
            series: [{ values: c.slide4.rest }, { values: c.slide4.large }, { values: c.slide4.donors }],
            fitLabels: true,
            lineLabelContrast: true
        });
        chart(S.transactions, 'TransactionsPerMonth', {
            categories: c.slide5.categories,
            series: c.slide5.series.map(function (s, i) {
                if (beforeFirst(v, c.slide5.years[i])) return null;
                return { name: fy(c.slide5.years[i]), values: s };
            })
        });
        // The two stacks, series matched by name: each orders its types its
        // own way and a series carries its own colour. A type that gave
        // nothing in five years is left out rather than plotted as zeros.
        [[S.constituencyIndFF, CONSTITUENCY_ORDER.slice(0, 3)],
         [S.constituencyInst, CONSTITUENCY_ORDER.slice(3)]].forEach(function (p) {
            var lead = leadYears(v, c.slide6.categories.length);
            chart(p[0], 'RevenuebyConstituency', {
                categories: c.slide6.categories.slice(lead),
                byName: true,
                fitLabels: true,
                liftLabels: true,
                series: c.slide6.rows.filter(function (r) {
                    if (p[1].indexOf(r.type) < 0) return false;
                    return r.values.some(function (x) { return x !== '' && x !== null; });
                }).map(function (r) { return { name: r.type, values: r.values.slice(lead) }; })
            });
        });
        chart(S.landscape, 'GivingbyConstituentcy', {
            categories: c.slide7.categories, series: [{ values: c.slide7.values }],
            pieLabels: 1.3
        });

        // Every level, then the levels from the major gift threshold up, then
        // the levels below it - one chart on each of the three slides.
        var all = c.slide8.levels, cut = c.slide8.thresholdIndex;
        [[S.giftLevelAll, all], [S.giftLevelMajor, all.slice(cut)], [S.giftLevelBelow, all.slice(0, cut)]].forEach(function (p) {
            if (!p[1].length) return;
            chart(p[0], 'Distribution by Gift Level', giftLevelBlock(p[1], c.slide8.years, v));
        });

        // One series, written by name (Alford's lesson: the 2.0 rebuild left
        // only the line, and positional writing dropped it).
        chart(S.retention, 'RetentionRateTrend', {
            categories: c.slide14.categories,
            byName: true,
            series: [{ name: 'Line', values: c.slide14.values }]
        });
        [['IndividualsChart', 'Individual'], ['FamilyFoundationsChart', 'FamilyFoundation'],
         ['FoundationsChart', 'Foundation'], ['CorporationsChart', 'Corporation'],
         ['OrganizationsChart', 'Organization']].forEach(function (d) {
            var r = num(v[d[1] + 'Retention']);
            if (r === null) return;
            // Drawn from the rounded figure, so the ring agrees with the label.
            r = round(r * 100, 0) / 100;
            chart(S.retention, d[0], { series: [{ values: [r, 1 - r] }] });
        });

        // Retention by gift level: bands as categories, a year per series.
        //
        // HF's chart lists its series newest first - FY25, FY24, FY23 - each
        // in its own colour. Written by position, newest into the first, so
        // the colours stay with the places the design gave them. Not by name:
        // the names are the sample's years, and a client whose last year is
        // FY24 would match none of them. The cell references stay with their
        // series, newest in column D, so the workbook is the same oldest-to-
        // newest grid Alford's is.
        //
        // A rate needs the year before as well, so the client's own first year
        // has none to draw and is left out along with any before it - the
        // historical retention line starts a year in for the same reason.
        (function () {
            var years = c.slide15.categories, rows = c.slide15.rows;
            var aoa = [[''].concat(years)];
            rows.forEach(function (r) { aoa.push([r.label].concat(r.values)); });
            var newestFirst = years.map(function (label, i) { return { label: label, i: i }; }).reverse();
            chart(S.retentionByLevel, 'RetentionByAmount', {
                categories: rows.map(function (r) { return r.label; }),
                series: newestFirst.map(function (y) {
                    if (beforeFirst(v, num(v.EndYear) - years.length + y.i)) return null;
                    return { name: y.label, values: rows.map(function (r) { return r.values[y.i]; }) };
                }),
                aoa: aoa
            });
        })();

        // Recovering takes three years - give, lapse, come back - so a client
        // with two has no recovered line, rather than one at zero.
        var canRecover = num(v.EndYear) - num(v.StartYear) >= 2;
        chart(S.analysisOfDonors, 'AnalysisofDonors', {
            categories: c.slide16.categories,
            series: [{ values: c.slide16.newDonors }, { values: c.slide16.retained },
                     canRecover ? { values: c.slide16.recovered } : null, { values: c.slide16.total }]
        });

        // Board giving: three years of the board's total, one bar a year.
        if (c.slide17) {
            var boardLead = leadYears(v, c.slide17.categories.length);
            chart(S.board, 'chtBoardTotal', {
                categories: c.slide17.categories.slice(boardLead),
                series: [{ values: c.slide17.total.slice(boardLead) }]
            });
        }

        // Each event's five years, stacked into gift revenue and sponsorship,
        // matched by name - see Alford's map for why each option is set.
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
                liftLabels: true,
                liftedSize: 9,
                hideZeroLabels: true
            });
        });
        (function () {
            var b = c.slide21, from = firstFilled(b.series[0].values);
            if (from < 0) return;
            chart(S.spotlights, 'S21_Chart', {
                // the compute gives plain years; HF labels them like the rest
                categories: b.categories.slice(from).map(function (y) { return typeof y === 'number' ? fy(y) : y; }),
                series: b.series.map(function (s) { return { values: s.values.slice(from) }; }),
                fitLabels: true,
                hideZeroLabels: true
            });
        })();

        return out;
    }

    // The gift-level chart's staggered layout, unchanged from Alford's: each
    // level takes four rows and each year's bar sits on a different one.
    // Each gift level takes four rows of the chart: a gap and one row per year.
    // HF's designer stacked the years the other way up from Alford's - the
    // oldest year on the top row of each level, the newest at the bottom, the
    // legend reading the same way - and wired each year's label fields to its
    // own rows. Write a year to any other row and its bars lose their labels.
    function giftLevelBlock(levels, years, v) {
        var n = levels.length, rows = 4 * n + 1;
        var row = function (k, y) { return 4 * k + 3 - y; };
        var blank = function () { var a = new Array(rows); for (var i = 0; i < rows; i++) a[i] = ''; return a; };
        var cats = blank(), col = [blank(), blank(), blank()], lbl = [blank(), blank(), blank()];
        for (var k = 0; k < n; k++) {
            cats[4 * k + 2] = levels[k].label;
            for (var y = 0; y < 3; y++) {
                col[y][row(k, y)] = levels[k].years[y].count;
                lbl[y][row(k, y)] = levels[k].years[y].label;
            }
        }
        col[0][0] = 0;
        col[0][rows - 1] = 0;

        var series = [];
        for (var y = 0; y < 3; y++) {
            // the year's bars and its labels, dropped as a pair
            if (beforeFirst(v, years[y])) { series.push(null, null); continue; }
            series.push({ name: String(years[y]), values: col[y] });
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
    // A retention dial for a constituent type this client has none of.
    function hiddenShapes(v) {
        var out = [];
        [['Individual', 'Individuals'], ['FamilyFoundation', 'Family Foundations'],
         ['Foundation', 'Foundations'], ['Corporation', 'Corporations'],
         ['Organization', 'Organizations']].forEach(function (t) {
            if (v[t[0] + 'Retention'] === '') out.push({ slide: S.retention, shape: t[1] });
        });
        return out;
    }

    // The surviving dials spread evenly across the frame behind them, as the
    // macro spaced them on Alford's slide - which HF's is, re-skinned.
    var RETENTION_SHAPES = ['Individuals', 'Family Foundations', 'Foundations',
                            'Corporations', 'Organizations'];
    function reflow(deck, retentionPart, hidden) {
        var moved = 0;
        if (!retentionPart) return moved;
        var frame = deck.shapeBox(retentionPart, 'ChartFrame');
        var first = deck.shapeBox(retentionPart, RETENTION_SHAPES[0]);
        var visible = RETENTION_SHAPES.filter(function (n) { return !hidden[S.retention + ':' + n]; });
        if (frame && first && visible.length && visible.length < RETENTION_SHAPES.length) {
            var spacing = frame.cx / visible.length;
            var adj = -(first.cx / 2) - (spacing / 2);
            visible.forEach(function (n, i) {
                if (deck.moveShape(retentionPart, n, frame.x + spacing * (i + 1) + adj, null)) moved++;
            });
        }
        return moved;
    }

    // ---- which slides come out ---------------------------------------------
    // The same rules as Alford's: a slide goes because this client has
    // nothing to put on it.
    function slideGates(v, opts) {
        var out = [];
        if (!v.S21_Spotlight1Name || !v.S21_Spotlight2Name) out.push(S.spotlights);
        if (!v.S20_EventName) out.push(S.events[2]);
        if (!v.S19_EventName) out.push(S.events[1]);
        if (!v.S18_EventName) out.push(S.events[0]);
        if (v.BoDCheck === 'Skip') out.push(S.board);
        if (comparisonRows(v).length < COMPARE_MIN_ROWS) out.push(S.comparison);
        var years = Math.min(num(v.DataYears) || 0, S.journey.length);
        out.push.apply(out, S.journey.slice(years < 2 ? 0 : years));
        if (opts && opts.maps === false) out.push(S.maps.all, S.maps.major, S.maps.regional, S.maps.local);
        return out;
    }
    function slidesToDelete(v, opts) {
        var out = slideGates(v, opts);
        PENDING.forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); });
        return out;
    }

    // ---- the donor journey --------------------------------------------------
    // Alford's journey, in HF's colours, read off the designed slides:
    // tan for gave more, plum for the same, navy for less, magenta for came
    // back, and an outline for lapsed. Every figure carries the same name on
    // every slide, so Morph recolours them in place.
    var JOURNEY = [
        { name: 'Gave more',     fill: 'BBA16F' },
        { name: 'Gave the same', fill: '56153C' },
        { name: 'Gave less',     fill: '272D40' },
        { name: 'Came back',     fill: 'BA2785' },
        { name: 'Lapsed',        fill: null, line: { color: '272D40', widthPt: 0.75 } }
    ];
    var JOURNEY_BASE_FILL = '56153C';

    function words(n) {
        return ['', '', 'two', 'three', 'four', 'five', 'six', 'seven',
                'eight', 'nine', 'ten'][n] || String(n);
    }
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

    // Alford's rules, first match wins. Only the base year's sentence is
    // HF's: the cohort is the big number right above it, so it says "these
    // donors" rather than restating the count.
    function journeySentence(j, t) {
        var n = j.counts.length - 1;
        var still = function (k) { var c = j.counts[k]; return c ? c[0] + c[1] + c[2] + c[3] : 100; };
        var S_ = still(t);

        if (t === 0) {
            // Nobody can come back from a lapse inside a single year.
            if (n === 1) {
                return 'Each figure stands for 1 of every 100 of these donors. Over the next year,'
                     + ' watch who stays and who gives more.';
            }
            return 'Each figure stands for 1 of every 100 of these donors. Over the next ' + words(n)
                 + ' years, watch who stays, who gives more, and who comes back.';
        }
        var P = still(t - 1), c = j.counts[t], med = j.medians[t];
        if (t === 1) {
            var b = j.benchmark;
            if (S_ - b >= 3) return S_ + ' of every 100 came back for a second year, above the national average of about ' + b + '.';
            if (S_ - b <= -3) return 'Only ' + S_ + ' of every 100 came back for a second year, below the national average of about ' + b + '.';
            return S_ + ' of every 100 came back for a second year, in line with the national average of about ' + b + '.';
        }
        if (t === n) {
            var lead = 'After ' + words(n) + ' years, ' + fraction(S_) + ' of the original donors are still giving';
            var first = j.medians[1] && j.medians[1][0];
            if (c[0] > 0 && med[0] !== null && first !== null && first !== undefined && med[0] >= 1.5 * first) {
                return lead + (S_ >= 50 ? ', and ' : ', but ') + 'those who stepped up now give a '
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
                 + (S_ >= P ? 'helping the group grow this year.' : 'though the group still shrank overall.');
        }
        if (S_ - P >= -2) return 'Retention is leveling off, with ' + S_ + ' of every 100 still giving.';
        if (P - S_ === maxDrop) return 'The steepest drop since the first year: the group fell from ' + P + ' to ' + S_ + ' of every 100.';
        if (c[2] - c[0] >= 3) return 'More donors scaled back (' + c[2] + ') than stepped up (' + c[0] + '), and ' + S_ + ' of every 100 are still giving.';
        if (c[0] - c[2] >= 3) return 'More donors stepped up (' + c[0] + ') than scaled back (' + c[2] + '), with ' + S_ + ' of every 100 still giving.';
        return 'Another ' + (P - S_) + ' of every 100 stopped giving this year.';
    }

    // Figures in a built sentence are bolded; "1 of every 100" is the unit,
    // not a finding, and is left plain. As Alford's.
    var FIGURE = /(\$[\d,]+(?:\.\d+)?|FY\d{2,4}|\b\d[\d,]*(?:\.\d+)?%?)/g;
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
            // The status or stat name stays; only the line under it is ours.
            if (deck.setParagraphs(part, name, [null, text])) log.text++;
            else log.missing.push(name);
        }

        for (var t = 0; t <= n; t++) {
            var part = partFor(t);
            if (!part) continue;

            write(part, '!!Title', 'Donor Journey ' + j.years[0] + ' through ' + j.years[n]);
            // The timeline line runs from the first year's dot to the sixth's.
            // A shorter journey spreads the years it has along the whole of
            // it, rather than stopping part way with the line running on into
            // years the client does not have. Measured before anything moves.
            var last = S.journey.length - 1;
            var from = deck.shapeBox(part, '!!YearDot0'), to = deck.shapeBox(part, '!!YearDot' + last);
            for (var i = 0; i < S.journey.length; i++) {
                if (i <= n) write(part, '!!YearLbl' + i, j.years[i]);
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
                // the gold ring round this slide's year goes with its dot
                var mk = deck.shapeBox(part, '!!YearMarker');
                if (t > 0) {
                    if (mk && deck.moveShape(part, '!!YearMarker', Math.round(c0 + t * step - mk.cx / 2), null)) log.spaced = (log.spaced || 0) + 1;
                    else log.missing.push('!!YearMarker');
                }
            }
            if (deck.setRuns(part, '!!Commentary', emphasise(journeySentence(j, t)))) log.text++;
            else log.missing.push('!!Commentary');

            if (t === 0) {
                // HF's base slide: the cohort as the big number, then three
                // rows - total giving, median gift, major gift donors.
                write(part, '!!BigNum', n0(j.cohort));
                write(part, '!!BigLbl', 'donors gave in ' + j.years[0]);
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
                // All five rows on every follow-up slide. On the first, Came
                // back is always none - nobody can return from a lapse that
                // has not happened yet - and HF's slide says so.
                for (var s = 0; s < JOURNEY.length; s++) {
                    write(part, '!!Cnt' + s, String(c[s]));
                    detail(part, '!!Lbl' + s, s === 4 ? 'No gift this year'
                        : (c[s] === 0 || med[s] === null ? 'None this year' : cur(med[s]) + ' median gift'));
                }
            }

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
    // A fiscal-year heading over four findings - share of total giving,
    // participation, total, median gift - beside a chart of three years.
    //
    // Participation needs the board's size, which is typed in rather than
    // derived. Without it there is no denominator, so that line comes out
    // instead of claiming a figure the run cannot know.
    var BOARD_LINES = 4;
    function boardOps(deck, parts, values) {
        var log = { text: 0, removed: 0, missing: [] };
        var part = parts[S.board - 1];
        var c = values.charts || {};
        var b = c.board, s17 = c.slide17;
        if (!part || !b || !s17) return log;

        var last = s17.categories.length - 1;
        if (deck.setText(part, 'BoardFY', fy(values.LastFY))) log.text++;
        else log.missing.push('BoardFY');

        var lines = [
            pct(s17.share[last], 1) + ' of Total Giving',
            b.participation === '' ? null : pct(b.participation, 0) + ' Board Participation',
            cur(s17.total[last]) + ' Total Board Giving',
            cur(b.median[b.median.length - 1]) + ' Median Board Gift'
        ];
        if (deck.setParagraphs(part, 'BoardFindings', lines)) log.text++;
        else log.missing.push('BoardFindings');
        // Taken out from the bottom up, so each index still names the line
        // it did when the list was built.
        for (var i = BOARD_LINES - 1; i >= 0; i--) {
            if (lines[i] !== null) continue;
            if (deck.removeParagraph(part, 'BoardFindings', i)) log.removed++;
            else log.missing.push('BoardFindings paragraph ' + i);
        }
        return log;
    }

    // ---- More Takeaways -----------------------------------------------------
    // Write what this client can support; take the rest off, group and all.
    // The column reads top down, so a figure that comes off leaves no hole:
    // each one still shown steps up into the highest free slot, keeping the
    // spacing the designer gave the column. Its white glyph is a picture of
    // its own on top of the group, and goes or moves with it.
    function beyondTheTotals(deck, part, values) {
        var log = { written: 0, removed: 0, missing: [] };
        if (!part) return log;
        var free = [];
        BEYOND_THE_TOTALS.forEach(function (m) {
            var box = deck.shapeBox(part, m.group);
            var text = m.text(values[m.key], values);
            if (text === '') {
                if (deck.removeShape(part, m.group)) {
                    log.removed++;
                    if (!deck.removeShape(part, m.icon)) log.missing.push(m.icon);
                    if (box) free.push(box.y);
                } else log.missing.push(m.group);
                return;
            }
            if (deck.setText(part, m.shape, text)) log.written++;
            else log.missing.push(m.shape);
            if (box && free.length && free[0] < box.y) {
                var to = free.shift(), icon = deck.shapeBox(part, m.icon);
                deck.moveShape(part, m.group, null, to);
                if (!icon || !deck.moveShape(part, m.icon, null, icon.y + to - box.y)) log.missing.push(m.icon);
                free.push(box.y);
                free.sort(function (a, b) { return a - b; });
            }
        });
        return log;
    }

    // ---- how the client compares --------------------------------------------
    // values.benchmark is the client's peer group, chosen by alford_pipeline.js
    // from what the run monitor publishes, or null (OPEN_ITEMS.md, "The
    // comparison slide"). One year, the group's own: there is no window of
    // years here for leadYears to trim. A row needs the figure from the group
    // and from the client; with fewer than three the slide comes out.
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
        var b = v.benchmark;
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
    function comparisonSubtitle(b) {
        // A January client's years are plain, as everywhere in its deck.
        return (FULL_YEARS ? '' : 'FY') + b.fy + ', among ' + b.orgs + ' ' + peerWords(b)
            + ' that Hey Fundraiser! has worked with';
    }
    function comparisonFooter(b) {
        var same = { sector_size_region: ' in the same sector, size and region',
                     sector_size: ' in the same sector and size', sector: ' in the same sector' }[b.level] || '';
        return 'Peers are other organizations Hey Fundraiser! has worked with' + same
            + '. None is named or identifiable; a group is shown only with 10 or more.';
    }
    // The rows kept share the space the six were drawn in, no further apart
    // than half as much again.
    var COMPARE_SPREAD = 1.5;
    // A long client name takes a smaller size rather than a second line, which
    // would run into the subtitle: [longest title in characters, size].
    var COMPARE_TITLE_SIZES = [[50, 0], [64, 1400], [Infinity, 1100]];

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
            deck.setXml(part, xml.slice(0, sh.start) + sh.xml.replace(/<a:rPr\b/, '<a:rPr sz="' + size + '"') + xml.slice(sh.end));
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
                deck.setShapeBox(part, n + name, { x: x, y: box.y, cx: cx === undefined ? box.cx : cx, cy: box.cy });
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
            deck.moveShape(part, n + 'Row', null, first.y + pitch * place + (pitch - drawn) / 2);
        });
        COMPARE_ROWS.forEach(function (r, i) {
            if (kept[i + 1]) return;
            if (deck.removeShape(part, 'Compare' + (i + 1) + '_Row')) log.removed++;
            else log.missing.push('Compare' + (i + 1) + '_Row');
        });
        return log;
    }

    // ---- tables -------------------------------------------------------------
    // Slide 9: a header of fiscal years, one row per type in HF's order, and
    // a totals row. The first column is the template's and is left alone.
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

        return [{ slide: S.constituencyTable, shape: 'ConstituencyTable', rows: rows,
                  drop: lead ? Array.apply(null, Array(lead)).map(function (_, k) { return k + 1; }) : [] }];
    }

    // Take whole columns out of a table: the grid's column and that cell from
    // every row. The width they held goes to the columns after the first, so
    // the table keeps its size on the slide. HF's constituency table has no
    // merged cells; one that had them would need more than this.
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

    // The total and change boxes under each constituency stack sit under the
    // template's five bars. With fewer years the chart spreads its bars over
    // the same width, so each box still in use moves under its bar and the
    // rest come off. The plot's span is read from the five boxes themselves:
    // their centres are a bar's width apart, half a bar in from each end.
    function constituencyBoxes(deck, parts, values) {
        var log = { moved: 0, removed: 0, missing: [] };
        var lead = leadYears(values, 5);
        if (!lead) return log;
        var n = 5 - lead;
        [S.constituencyIndFF, S.constituencyInst].forEach(function (slide) {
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

    // The drawn legend beside each gift-level chart: a group per year, oldest
    // on top. A year before the client's first goes, swatch and label, and the
    // years after it step up into the places above.
    var LEGEND_ROWS = {};
    LEGEND_ROWS[S.giftLevelAll]   = ['Google Shape;352;p13', 'Google Shape;349;p13', 'Google Shape;346;p13'];
    LEGEND_ROWS[S.giftLevelMajor] = ['Google Shape;371;p14', 'Google Shape;368;p14', 'Google Shape;365;p14'];
    LEGEND_ROWS[S.giftLevelBelow] = ['Google Shape;390;p15', 'Google Shape;387;p15', 'Google Shape;384;p15'];
    function giftLevelLegend(deck, parts, values) {
        var log = { removed: 0, missing: [] };
        Object.keys(LEGEND_ROWS).forEach(function (slide) {
            var part = parts[slide - 1], rows = LEGEND_ROWS[slide];
            if (!part || pending(Number(slide))) return;
            var gone = rows.filter(function (_, i) { return beforeFirst(values, values['DistributionByLevelYear' + (i + 1)]); }).length;
            if (!gone) return;
            var tops = rows.map(function (nm) { var b = deck.shapeBox(part, nm); return b ? b.y : null; });
            rows.forEach(function (nm, i) {
                var ok = i < gone ? deck.removeShape(part, nm)
                    : tops[i - gone] !== null && deck.moveShape(part, nm, null, tops[i - gone]);
                if (!ok) log.missing.push(slide + ':' + nm);
                else if (i < gone) log.removed++;
            });
        });
        return log;
    }

    // ---- the pictures -------------------------------------------------------
    // Both arms of ReplaceImage, as in Alford's: a file swaps the picture in,
    // no file deletes it. On HF's title slide the "Confidentially Provided
    // For:" label over the logo goes with it - a heading over a blank reads
    // as a logo that failed to load.
    function imageOps(deck, parts, opts) {
        opts = opts || {};
        var out = { images: 0, logoRemoved: false, mapsRemoved: 0 };
        function partFor(n) { return parts[n - 1] || null; }

        var title = partFor(S.title);
        if (title) {
            if (opts.logo && opts.logo.bytes) {
                if (deck.replaceImage(title, 'ClientLogo', opts.logo.bytes, opts.logo.ext)) out.images++;
            } else if (deck.removeShape(title, 'ClientLogo')) {
                deck.removeShape(title, 'ClientLogoLabel');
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
    // Where a line runs across columns - donors over revenue on slide 10 - its
    // labels sit just above each point, and a point inside a column puts its
    // label on the column: dark grey on navy, which cannot be read. Each label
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

    // ---- putting it together ------------------------------------------------
    // deck     an alford_deck Deck over the HF template
    // values   alford_ppt_compute output
    // opts     { XLSX, now, logo: {bytes, ext}, maps: {all,major,regional,local},
    //            images: false to skip every image }
    function fill(deck, values, opts) {
        opts = opts || {};
        FULL_YEARS = num(values.FYStartMonthNumber) === 1;
        if (FULL_YEARS) values = calendarYears(values);
        try { return fillWith(deck, values, opts); }
        finally { FULL_YEARS = false; }
    }
    function fillWith(deck, values, opts) {
        var parts = deck.slideParts();
        var log = { text: 0, skipped: 0, charts: 0, images: 0, missing: [] };
        function partFor(n) { return parts[n - 1] || null; }

        textOps().forEach(function (o) {
            var part = partFor(o.slide);
            if (!part || pending(o.slide)) return;
            var s = o.text(values, opts);
            if (s === null || s === undefined) { log.skipped++; return; }
            var ok = o.token ? deck.replaceToken(part, o.shape, o.token, s)
                             : deck.setText(part, o.shape, s);
            if (!ok) { log.missing.push(o.slide + ':' + o.shape + (o.token ? '/' + o.token : '')); return; }
            log.text++;
            if (o.color) {
                var rgb = o.color(values);
                if (rgb) deck.setColor(part, o.shape, rgb);
            }
        });

        chartOps(values).forEach(function (o) {
            var part = partFor(o.slide);
            if (!part || pending(o.slide)) return;
            var cp = deck.chartPartFor(part, o.shape);
            if (!cp) { log.missing.push(o.slide + ':' + o.shape + ' (chart)'); return; }
            if (deck.setChartData(cp, o.data)) log.charts++;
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
                var up = deck.liftSmallBarLabels(cp, deck.shapeBox(part, o.shape),
                    { fontSize: sized || undefined, liftedSize: o.data.liftedSize });
                if (up) log.lifted = (log.lifted || 0) + up;
            }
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
            if (bl.removed) log.boardLinesRemoved = bl.removed;
            bl.missing.forEach(function (m) { log.missing.push(S.board + ':' + m); });
        }

        var cb = constituencyBoxes(deck, parts, values);
        if (cb.moved) log.constituencyBoxesMoved = cb.moved;
        if (cb.removed) log.constituencyBoxesRemoved = cb.removed;
        cb.missing.forEach(function (m) { log.missing.push(m); });

        var gl = giftLevelLegend(deck, parts, values);
        if (gl.removed) log.legendRowsRemoved = gl.removed;
        gl.missing.forEach(function (m) { log.missing.push(m); });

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
        log.moved = reflow(deck, partFor(S.retention), hidden);

        if (opts.images !== false) {
            var img = imageOps(deck, parts, opts);
            log.images += img.images;
            if (img.logoRemoved) log.logoRemoved = true;
            if (img.mapsRemoved) log.mapsRemoved = img.mapsRemoved;
        }

        if (!pending(S.takeaways)) {
            var btt = beyondTheTotals(deck, partFor(S.takeaways), values);
            if (btt.written) log.beyondTheTotals = btt.written;
            if (btt.removed) log.beyondTheTotalsRemoved = btt.removed;
            btt.missing.forEach(function (m) { log.missing.push(S.takeaways + ':' + m); });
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

    // Every name the routines above write to outside textOps, chartOps and
    // tableOps - the journey, the board, More Takeaways, the gift-level legends,
    // the average gift panel and the pictures -
    // so test/alford/shapenames.js can check the template for all of them
    // without a client.
    function requiredShapes() {
        var out = [];
        function need(slide, shape, kind) { out.push({ slide: slide, shape: shape, kind: kind }); }
        S.journey.forEach(function (slide, t) {
            need(slide, '!!Title', 'text');
            need(slide, '!!Commentary', 'text');
            need(slide, '!!BigNum', 'text');
            need(slide, '!!BigLbl', 'text');
            for (var i = 0; i < S.journey.length; i++) {
                need(slide, '!!YearLbl' + i, 'text');
                need(slide, '!!YearDot' + i, 'geometry');
            }
            need(slide, '!!YearMarker', 'geometry');
            if (t === 0) {
                [1, 2, 3].forEach(function (k) {
                    need(slide, '!!StatVal' + k, 'text');
                    need(slide, '!!StatLbl' + k, 'text');
                });
            } else {
                need(slide, '!!Footnote', 'text');
                for (var k = 0; k < JOURNEY.length; k++) {
                    need(slide, '!!Cnt' + k, 'text');
                    need(slide, '!!Lbl' + k, 'text');
                }
            }
            for (var f = 1; f <= 100; f++) {
                var nm = '!!Fig' + (f < 10 ? '00' : f < 100 ? '0' : '') + f;
                need(slide, nm + 'h', 'fill');
                need(slide, nm + 'b', 'fill');
            }
        });
        need(S.board, 'BoardFY', 'text');
        need(S.board, 'BoardFindings', 'text');
        BEYOND_THE_TOTALS.forEach(function (m) {
            need(S.takeaways, m.shape, 'text');
            need(S.takeaways, m.group, 'hidden');
            need(S.takeaways, m.icon, 'hidden');
        });
        Object.keys(LEGEND_ROWS).forEach(function (slide) {
            LEGEND_ROWS[slide].forEach(function (nm) { need(Number(slide), nm, 'geometry'); });
        });
        need(S.title, 'ClientLogo', 'image');
        need(S.title, 'ClientLogoLabel', 'hidden');
        [[S.maps.all, 'AllDonors'], [S.maps.major, 'MajorDonors'],
         [S.maps.regional, 'RegionalDonors'], [S.maps.local, 'LocalDonors']]
            .forEach(function (m) { need(m[0], m[1], 'image'); });
        ['CompareTitle', 'CompareSubtitle', 'CompareFooter'].forEach(function (n) { need(S.comparison, n, 'text'); });
        COMPARE_ROWS.forEach(function (r, i) {
            var n = 'Compare' + (i + 1) + '_';
            ['Row', 'Track', 'Wide', 'Middle', 'Median', 'Dot'].forEach(function (x) { need(S.comparison, n + x, 'geometry'); });
            ['Label', 'DotValue', 'MedianValue', 'Value', 'Verdict'].forEach(function (x) { need(S.comparison, n + x, 'text'); });
        });
        need(S.retention, 'ChartFrame', 'geometry');
        RETENTION_SHAPES.forEach(function (n) { need(S.retention, n, 'geometry'); });
        return out;
    }

    return { fill: fill, textOps: textOps, requiredShapes: requiredShapes, chartOps: chartOps, hiddenShapes: hiddenShapes,
             slidesToDelete: slidesToDelete, slideGates: slideGates, imageOps: imageOps,
             tableOps: tableOps, boardOps: boardOps, journeyOps: journeyOps,
             journeySentence: journeySentence, emphasise: emphasise,
             comparisonRows: comparisonRows, comparisonOps: comparisonOps,
             beyondTheTotals: beyondTheTotals, beyondTheTotalsMetrics: BEYOND_THE_TOTALS,
             slides: S, pending: PENDING, constituencyOrder: CONSTITUENCY_ORDER,
             _format: { n0: n0, money0: money0, cur: cur, pct: pct, fy: fy, round: round } };
}));
