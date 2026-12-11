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

        // Slide 1 - title
        op(1, 'Month & Year', function (v, o) {
            var d = o.now || new Date();
            return MONTHS[d.getMonth()] + ' ' + d.getFullYear();
        });
        op(1, 'ContactInfo', function (v) { return v.ReturnContact; }, 'xxx');
        op(1, 'ContactInfo', function (v) { return v.ReturnEmail; }, 'yyy');

        // Slide 2 - about your analytics
        op(2, 'Fiscal Years Title', function (v) { return v.FYAnalyzed + ' Years'; });
        op(2, 'Constituents Title', function (v) { return n0(v.TotalUniqueDonors); });
        op(2, 'Fiscal Months Title', function (v) { return v.FYMonthRange; });

        // Slide 3 - takeaways
        op(3, 'Client Name', function (v) { return v.ClientName; });
        op(3, 'Takeaways Title', function (v) { return 'Takeaways from ' + fy(v.LastFY); });
        op(3, 'Retained Donors Title', function (v) {
            return 'Comparison of Retained Donors ' + fy(v.LastFY - 1) + ' to ' + fy(v.LastFY);
        });
        op(3, 'Unique Donors', function (v) { return n0(v.LYUniqueDonors); });
        op(3, 'Total Raised', function (v) { return cur(v.LYTotalRaised); });
        op(3, 'Retention Rate', function (v) { return pct(v.LYRetentionRate, 0); });
        op(3, 'Top 1% Donor Revenue', function (v) { return cur(v.LYTop1PercentDonorRevenue) + ' in Revenue'; });
        op(3, 'Small Gift Percentage', function (v) { return pct(v.LYSmallGiftPercentage, 0); });
        op(3, '5 Year Donors', function (v) { return n0(v.Donors5Years) + ' Donors'; });
        op(3, 'Net Donor Gain', function (v) { return n0(v.DonorsIncreased); }, 'AAA');
        op(3, 'Donor Increase Giving', function (v) { return cur(v.IncreasedGiving); });
        op(3, 'Net Donor Loss', function (v) { return n0(v.DonorsDecreased); }, 'AAA');
        op(3, 'Donor Decrease Giving', function (v) { return cur(v.DecreasedGiving); });
        op(3, 'Total Median Gift', function (v) { return cur(v.TotalMedianGift); });

        // Slide 6 - totals above the bars, each change coloured by its sign
        for (var i = 1; i <= 5; i++) {
            (function (i) {
                op(6, 'TPRYear' + i + 'Total', function (v) { return cur(v['TPRYear' + i + 'Total']); });
                if (i === 1) return;
                op(6, 'TPRYear' + i + 'Change', function (v) {
                    var s = pct(v['TPRYear' + i + 'Change'], 1);
                    // No change to report - the year before it raised nothing,
                    // so the sheet's (this-last)/last is #DIV/0!. Leave the
                    // shape as the template has it rather than write a lone
                    // "+". The macro got a VBA type mismatch off the error cell
                    // and produced no deck at all, so there is nothing to match.
                    if (s === '') return null;
                    return s.charAt(0) === '-' ? s : '+' + s;
                }, null, function (v) {
                    var s = pct(v['TPRYear' + i + 'Change'], 1);
                    return s === '' ? null : (s.charAt(0) === '-' ? RED : GREEN);
                });
            })(i);
        }

        // Slide 7 - giving landscape
        op(7, 'Title', function (v) { return fy(v.LastFY) + ' Giving Compared to 2024 National Landscape'; });
        op(7, 'Client Name', function (v) { return v.ClientName; });
        op(7, 'Client Total Giving', function (v) {
            return money2((num(v.LYTotalRaised) || 0) / 1000000) + ' Million by source of contributions';
        });

        // Slide 8 - the three years in the shared legend
        op(8, 'Year1', function (v) { return String(v.DistributionByLevelYear1); });
        op(8, 'Year2', function (v) { return String(v.DistributionByLevelYear2); });
        op(8, 'Year3', function (v) { return String(v.DistributionByLevelYear3); });

        // Slides 11-13 - donor journey. Only reached when there are six years.
        op(11, 'Donor Journey Title', function (v) {
            return 'Donor Journey ' + v.DonorJourneyYear0 + ' through ' + v.DonorJourneyYear5;
        });
        [[11, [0, 1]], [12, [2, 3]], [13, [4, 5]]].forEach(function (pair) {
            var slide = pair[0];
            pair[1].forEach(function (y) {
                op(slide, 'Year' + y, function (v) { return String(v['DonorJourneyYear' + y]); });
                op(slide, 'Year' + y + 'Totals', function (v) {
                    return n0(v['DJYear' + y + 'Donors']) + ' Donors  |  '
                         + cur(v['DJYear' + y + 'Median']) + ' Median Gift  |  '
                         + n0(v['DJYear' + y + 'MG']) + ' Major Gift Donors';
                });
                if (y === 0) return;
                // Year 1 has no Recovered bucket, so its tokens run one letter
                // short of the years after it.
                var map = y === 1
                    ? [['AAA', 'Retained', pct], ['BBB', 'Increased', pct], ['CCC', 'StayedSame', pct],
                       ['DDD', 'Decreased', pct], ['EEE', 'Lost', pct],
                       ['FFF', 'IncreasedMedian', cur], ['GGG', 'StayedSameMedian', cur],
                       ['HHH', 'DecreasedMedian', cur],
                       ['III', 'IncreasedTotal', cur], ['JJJ', 'DecreasedTotal', 'neg'],
                       ['KKK', 'LostTotal', 'neg']]
                    : [['AAA', 'Retained', pct], ['BBB', 'Increased', pct], ['CCC', 'StayedSame', pct],
                       ['DDD', 'Decreased', pct], ['EEE', 'Recovered', pct], ['FFF', 'Lost', pct],
                       ['GGG', 'IncreasedMedian', cur], ['HHH', 'StayedSameMedian', cur],
                       ['III', 'DecreasedMedian', cur], ['JJJ', 'RecoveredMedian', cur],
                       ['KKK', 'IncreasedTotal', cur], ['LLL', 'DecreasedTotal', 'neg'],
                       ['MMM', 'RecoveredTotal', cur], ['NNN', 'LostTotal', 'neg']];
                map.forEach(function (m) {
                    op(slide, 'Year' + y + 'Details', function (v) {
                        var key = 'DJYear' + y + m[1], raw = v[key];
                        if (m[2] === 'neg') {
                            var amount = cur(-(num(raw) || 0));
                            // The decreased-giving total is written in brackets
                            // on Years 4 and 5 and with a minus sign on Years 1
                            // to 3 - the same quantity, formatted two ways,
                            // because the cells it came from on the two slides
                            // carry different number formats. Reproduced so the
                            // deck matches; it is the sheet that is of two minds
                            // here, not this. Normalising it is one line, and a
                            // decision rather than a fix.
                            return (m[1] === 'DecreasedTotal' && y >= 4)
                                ? '(' + amount + ')'
                                : '-' + amount;
                        }
                        return m[2] === pct ? pct(raw, 0) : cur(raw);
                    }, m[0]);
                });
            });
        });

        // Slide 14 - retention, overall and by constituent type
        op(14, 'FYBox', function (v) { return fy(v.LastFY); });
        [['Individual', 'Individuals', 'IndividualsChange'],
         ['FamilyFoundation', 'FamilyFoundations', 'FamilyFoundationChange'],
         ['Foundation', 'Foundations', 'FoundationsChange'],
         ['Corporation', 'Corporations', 'CorporationsChange'],
         ['Organization', 'Organizations', 'OrganizationsChange']].forEach(function (t) {
            var key = t[0], base = t[1], changeShape = t[2];
            op(14, base + 'Label', function (v) {
                return v[key + 'Retention'] === '' ? null : pct(v[key + 'Retention'], 0);
            });
            op(14, changeShape, function (v) {
                if (v[key + 'Retention'] === '') return null;
                var s = pct(v[key + 'RetentionChange'], 0);
                return s.charAt(0) === '-' ? s : '+' + s;
            });
        });

        // Slide 17 - board giving. Four lines in one shape, each its own paragraph
        // with its own emphasis, so they are written paragraph by paragraph.
        op(17, 'FYBox', function (v) { return fy(v.LastFY); });
        ops.push({
            slide: 17, shape: 'Board Giving', token: null, color: null,
            paragraphs: function (v) {
                if (!(num(v.CurrentBoardMembers) > 0)) return null;
                return [pct(v.ThisFYBoardPercentageofTotalGiving, 1) + ' of Total Giving',
                        pct(v.ThisFYBoardParticipation, 0) + ' Board Participation',
                        cur(v.ThisFYBoardGiving) + ' Total Board Giving',
                        cur(v.ThisFYBoardMedianGift) + ' Median Board Gift'];
            }
        });

        // Slides 18-20 - event spotlights
        [18, 19, 20].forEach(function (s) {
            var S = 'S' + s + '_';
            op(s, S + 'EventName', function (v) {
                return v[S + 'EventName'] ? 'Event Spotlight | ' + v[S + 'EventName'] : null;
            });
            op(s, S + 'FYBox', function (v) { return fy(v.EndYear) + ' Findings'; });
            op(s, S + 'AverageGift', function (v) { return cur(v[S + 'AverageGift']); });
            op(s, S + 'RetentionRate', function (v) { return pct(v[S + 'RetentionRate'], 0); });
            op(s, S + 'GivingOutsideEvent', function (v) { return pct(v[S + 'GivingOutsideEvent'], 0); });
            op(s, S + 'PercentTotalGiving', function (v) { return pct(v[S + 'PercentTotalGiving'], 0); });
        });

        // Slide 21 - two donor spotlights in one findings box
        op(21, 'S21_FYBox', function (v) { return fy(v.EndYear) + ' Findings'; });
        [[1, ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']], [2, ['FFF', 'GGG', 'HHH', 'III', 'JJJ']]]
            .forEach(function (pair) {
                var n = pair[0], t = pair[1];
                op(21, 'S21_FindingsBox', function (v) { return money0(v['S21_AverageGift' + n]); }, t[0]);
                op(21, 'S21_FindingsBox', function (v) { return pct(v['S21_Retention' + n], 0); }, t[1]);
                op(21, 'S21_FindingsBox', function (v) { return pct(v['S21_MultipleGifts' + n], 0); }, t[2]);
                op(21, 'S21_FindingsBox', function (v) { return fy(v.EndYear) + ' Findings'; }, t[3]);
                op(21, 'S21_FindingsBox', function (v) { return pct(v['S21_TotalRevenue' + n], 0); }, t[4]);
            });

        // Slides 22-25 - the four donor maps
        op(22, 'Title', function (v) { return 'National Footprint of ' + fy(v.EndYear) + ' Donors'; });
        op(23, 'Title', function (v) { return 'National Footprint of ' + fy(v.EndYear) + ' Major Gift Donors'; });
        op(24, 'Title', function (v) { return 'Regional Footprint of ' + fy(v.EndYear) + ' Donors'; });
        op(25, 'Title', function (v) { return 'Local Footprint of ' + fy(v.EndYear) + ' Donors'; });

        return ops;
    }

    // ---- charts -------------------------------------------------------------
    // Each entry turns a computed block into the { categories, series } shape the
    // deck writes into both the cached values and the embedded workbook.
    function chartOps(v) {
        var c = v.charts, out = [];
        function chart(slide, shape, data) { out.push({ slide: slide, shape: shape, data: data }); }

        chart(4, 'TotalRevenueandDonorChart', {
            categories: c.slide4.categories,
            series: [{ values: c.slide4.rest }, { values: c.slide4.large }, { values: c.slide4.donors }],
            fitLabels: true
        });
        // A constituent type with no average and no median is dropped rather than
        // plotted as a zero, as the macro did by filtering the category and hiding
        // the label shape beside it.
        var keep = c.slide4b.categories.map(function (_, i) {
            return num(c.slide4b.average[i]) || num(c.slide4b.median[i]);
        });
        var pick = function (arr) { return arr.filter(function (_, i) { return keep[i]; }); };
        chart(4, 'AverageGiftChart', {
            categories: pick(c.slide4b.categories), series: [{ values: pick(c.slide4b.average) }]
        });
        chart(4, 'MedianGiftChart', {
            categories: pick(c.slide4b.categories), series: [{ values: pick(c.slide4b.median) }]
        });
        chart(5, 'TransactionsPerMonth', {
            categories: c.slide5.categories,
            series: c.slide5.series.map(function (s, i) {
                return { name: String(c.slide5.years[i]), values: s };
            })
        });
        // A constituent type that gave nothing in any of the five years is left
        // out of the stack entirely. It is dropped in place, not closed up: each
        // series carries its own colour in the template, so moving the rest along
        // would repaint every constituent type below it.
        chart(6, 'RevenuebyConstituency', {
            categories: c.slide6.categories,
            fitLabels: true,
            // The small constituencies are slivers of bar; their labels come out
            // and sit above the stack rather than across their neighbours.
            liftLabels: true,
            series: c.slide6.rows.map(function (r) {
                var any = r.values.some(function (x) { return x !== '' && x !== null; });
                return any ? { name: r.type, values: r.values } : null;
            })
        });
        chart(7, 'GivingbyConstituentcy', {
            categories: c.slide7.categories, series: [{ values: c.slide7.values }],
            // the ring is thin and the labels do not fit inside it
            pieLabels: 1.3
        });

        // Slides 8-10 share one chart: every level, then the levels from the major
        // gift threshold up, then the levels below it.
        var all = c.slide8.levels, cut = c.slide8.thresholdIndex;
        [[8, all], [9, all.slice(cut)], [10, all.slice(0, cut)]].forEach(function (p) {
            if (!p[1].length) return;
            chart(p[0], 'Distribution by Gift Level', giftLevelBlock(p[1], c.slide8.years));
        });

        // The trend chart's template carries two series over the same numbers, a
        // filled area and a line. SetSourceData narrowed the chart to the line
        // alone, so the area series is dropped here rather than left showing the
        // template's placeholder values behind the real ones.
        chart(14, 'RetentionRateTrend', {
            categories: c.slide14.categories,
            series: [null, { values: c.slide14.values }]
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
            chart(14, d[0], { series: [{ values: [r, 1 - r] }] });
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
            chart(15, 'RetentionByAmount', {
                categories: rows.map(function (r) { return r.label; }),
                series: years.map(function (label, i) {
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
        // No series names: the macro fills from column B rightwards and leaves
        // column A alone, so the legend keeps the wording the template carries.
        // The donor journey doughnuts. Year 1 is alone on slide 11; slide 12
        // carries Years 2 and 3, slide 13 Years 4 and 5. Each segment is its own
        // single-value series, in the template's order, and the whole chart was
        // going out untouched - every segment still showing the template's even
        // quarters and fifths.
        if (c.journey) {
            [[11, 1], [12, 2], [12, 3], [13, 4], [13, 5]].forEach(function (pair) {
                var seg = c.journey[pair[1] - 1];
                if (!seg) return;
                chart(pair[0], 'Year' + pair[1] + 'Chart', {
                    series: seg.map(function (value) { return { values: [value] }; })
                });
            });
        }
        chart(16, 'AnalysisofDonors', {
            categories: c.slide16.categories,
            series: [{ values: c.slide16.newDonors }, { values: c.slide16.retained },
                     { values: c.slide16.recovered }, { values: c.slide16.total }]
        });
        // One series, called Revenue, holding board giving in dollars - the
        // template seeds it with 10000/25000/50000. Three were being handed
        // over, share first, so the only one written was the share: a chart
        // scaled in hundreds of thousands got 0.08, 0.11, 0.14 and drew three
        // bars of nothing. The share and the participation rate are reported on
        // this slide as text, from their own named values, not from here.
        chart(17, 'BoardGivingChart', {
            categories: c.slide17.categories,
            series: [{ values: c.slide17.total }]
        });

        // The event charts start at the first year with data, not at the first
        // column, so an event that began midway does not drag a flat line behind it.
        [18, 19, 20].forEach(function (s) {
            var b = c['slide' + s], from = firstFilled(b.values);
            if (from < 0) return;
            chart(s, 'S' + s + '_Chart', {
                categories: b.categories.slice(from), series: [{ values: b.values.slice(from) }],
                fitLabels: true
            });
        });
        (function () {
            var b = c.slide21, from = firstFilled(b.series[0].values);
            if (from < 0) return;
            chart(21, 'S21_Chart', {
                categories: b.categories.slice(from),
                series: b.series.map(function (s) { return { values: s.values.slice(from) }; }),
                fitLabels: true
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
    function giftLevelBlock(levels, years) {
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
        c.slide4b.categories.forEach(function (_, i) {
            if (!(num(c.slide4b.average[i]) || num(c.slide4b.median[i]))) {
                out.push({ slide: 4, shape: 'GiftType' + (i + 1) });
            }
        });
        [['Individual', 'Individuals'], ['FamilyFoundation', 'Family Foundations'],
         ['Foundation', 'Foundations'], ['Corporation', 'Corporations'],
         ['Organization', 'Organizations']].forEach(function (t) {
            if (v[t[0] + 'Retention'] === '') out.push({ slide: 14, shape: t[1] });
        });
        return out;
    }

    // ---- closing the gaps a hidden shape leaves ----------------------------
    // Both of these shapes sit beside a chart rather than inside it, so hiding
    // one leaves the rest lined up against bars and dials that have moved. The
    // macro re-placed them from the rendered chart; here the same positions come
    // out of the template's own geometry, which needs no PowerPoint to read.
    var GIFT_TYPE_SHAPES = ['GiftType1', 'GiftType2', 'GiftType3', 'GiftType4',
                            'GiftType5', 'GiftType6', 'GiftType7'];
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
                var shown = GIFT_TYPE_SHAPES.filter(function (n) { return !hidden['4:' + n]; });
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
            var visible = RETENTION_SHAPES.filter(function (n) { return !hidden['14:' + n]; });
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
    function slidesToDelete(v, opts) {
        var out = [];
        if (!v.S21_Spotlight1Name || !v.S21_Spotlight2Name) out.push(21);
        if (!v.S20_EventName) out.push(20);
        if (!v.S19_EventName) out.push(19);
        if (!v.S18_EventName) out.push(18);
        if (v.BoDCheck === 'Skip') out.push(17);
        // The Donor Journey needs six fiscal years. With fewer, its formulas go to
        // #REF! in the workbook, which is why these three go together.
        if ((num(v.DataYears) || 0) < 6) out.push(13, 12, 11);
        if (opts && opts.maps === false) out.push(25, 24, 23, 22);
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
    function imageOps(deck, parts, opts) {
        opts = opts || {};
        var out = { images: 0, logoRemoved: false, mapsRemoved: 0 };
        function partFor(n) { return parts[n - 1] || null; }

        if (partFor(1)) {
            if (opts.logo && opts.logo.bytes) {
                if (deck.replaceImage(partFor(1), 'ClientLogo', opts.logo.bytes, opts.logo.ext)) out.images++;
            } else if (deck.removeShape(partFor(1), 'ClientLogo')) {
                out.logoRemoved = true;
            }
        }

        var maps = opts.maps || {};
        [[22, 'AllDonors', maps.all], [23, 'MajorDonors', maps.major],
         [24, 'RegionalDonors', maps.regional], [25, 'LocalDonors', maps.local]]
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
            if (!part) return;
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

        // Slides 9 and 10 carry nothing but a title: the gift-level chart and its
        // legend are copied over from slide 8, as the macro did with a clipboard
        // paste, before each copy is given its own slice of the data.
        ['Distribution by Gift Level', 'Legend'].forEach(function (name) {
            [9, 10].forEach(function (n) {
                if (!partFor(n)) return;
                if (deck.copyShape(partFor(8), partFor(n), name)) log.copied = (log.copied || 0) + 1;
                else log.missing.push(n + ':' + name + ' (copy)');
            });
        });

        chartOps(values).forEach(function (o) {
            var part = partFor(o.slide);
            if (!part) return;
            var cp = deck.chartPartFor(part, o.shape);
            if (!cp) { log.missing.push(o.slide + ':' + o.shape + ' (chart)'); return; }
            if (deck.setChartData(cp, o.data)) log.charts++;
            if (opts.XLSX) deck.setChartWorkbook(cp, o.data, opts.XLSX);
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
                var up = deck.liftSmallBarLabels(cp, deck.shapeBox(part, o.shape),
                    live.map(function (s) { return s.values; }),
                    { fontSize: sized || undefined });
                if (up) log.lifted = (log.lifted || 0) + up;
            }
            if (o.data.pieLabels) {
                deck.setPieLabelOffsets(cp, deck.shapeBox(part, o.shape),
                                        o.data.series[0].values, o.data.pieLabels);
            }
        });

        var hidden = {};
        hiddenShapes(values).forEach(function (h) {
            var part = partFor(h.slide);
            hidden[h.slide + ':' + h.shape] = true;
            if (part && deck.hideShape(part, h.shape)) log.hidden = (log.hidden || 0) + 1;
        });
        log.moved = reflow(deck, partFor(4), partFor(14), hidden);

        if (opts.images !== false) {
            var img = imageOps(deck, parts, opts);
            log.images += img.images;
            if (img.logoRemoved) log.logoRemoved = true;
            if (img.mapsRemoved) log.mapsRemoved = img.mapsRemoved;
        }

        log.deleted = deck.deleteSlides(slidesToDelete(values, opts));
        return log;
    }

    return { fill: fill, textOps: textOps, chartOps: chartOps, hiddenShapes: hiddenShapes,
             slidesToDelete: slidesToDelete, imageOps: imageOps,
             _format: { n0: n0, money0: money0, cur: cur, pct: pct, fy: fy, round: round } };
}));
