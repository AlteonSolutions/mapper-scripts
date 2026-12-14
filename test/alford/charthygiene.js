/*
 * charthygiene.js — the chart faults that only PowerPoint shows.
 *
 *   node test/alford/charthygiene.js <deck.pptx> [...]
 *
 * packagecheck.js asks whether Office will open the file. This asks whether
 * what it then draws is what we meant. Every rule here is one a delivered deck
 * broke while LibreOffice rendered it perfectly, so none of it can be caught by
 * looking at a PDF.
 *
 *   1. no hidden series. PowerPoint's chart filter does not delete a series,
 *      it moves it into an extension list with its cached numbers intact. The
 *      designed deck built slides 8 and 9 that way - from slide 7's chart,
 *      filtering out the other half of the constituent types - so both charts
 *      carried the SAMPLE figures for four and three series respectively.
 *      PowerPoint drew one of them back: an Individual bar reading $1,441,020
 *      in white and the sample Corporation's $339,192 in black lower down.
 *
 *   2. no point labelled twice. Two <c:dLbl> for one index is two definitions
 *      of one label, with nothing to say which wins.
 *
 *   3. a series name only on a label that was moved. A label sitting over its
 *      own bar does not need to say which series it belongs to; one lifted out
 *      into the white does. The template had it the other way round for
 *      whichever points were small in the designer's sample data.
 *
 *   4. nothing labelled "$0" on the event and spotlight charts, where a year
 *      before the event existed is a bar of no height.
 *
 * Run it on anything, including a deck the old pipeline delivered.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const fflate = require('fflate');

const dec = new TextDecoder('utf-8');

// The charts where a year with nothing in it is expected, and a "$0" on the
// axis is therefore a label we should have removed rather than real news.
const ZERO_FREE = /^(S1[89]|S2[01])_Chart$/;

function seriesOf(xml) {
    return (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(ser => {
        const tx = /<c:tx>[\s\S]*?<c:strCache>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(ser);
        const val = /<c:val>[\s\S]*?<\/c:val>/.exec(ser);
        const values = {};
        if (val) {
            const pt = /<c:pt idx="(\d+)"[^>]*><c:v>([^<]*)<\/c:v>/g;
            let m;
            while ((m = pt.exec(val[0]))) values[m[1]] = parseFloat(m[2]);
        }
        const labels = (ser.match(/<c:dLbl><c:idx val="\d+"\/>[\s\S]*?<\/c:dLbl>/g) || []).map(d => ({
            idx: /<c:idx val="(\d+)"\/>/.exec(d)[1],
            named: /<c:showSerName val="1"\/>/.test(d),
            moved: /manualLayout/.test(d),
            deleted: /<c:delete val="1"\/>/.test(d),
        }));
        // the series' own default, which is whatever follows the last dLbl
        const block = /<c:dLbls>[\s\S]*?<\/c:dLbls>/.exec(ser);
        let defaultNamed = false;
        if (block) {
            const at = block[0].lastIndexOf('</c:dLbl>');
            defaultNamed = /<c:showSerName val="1"\/>/.test(at < 0 ? block[0] : block[0].slice(at));
        }
        // What the data labels are set in, and the format they are written in:
        // both live on the series' own <c:dLbls>, not on the cached numbers.
        let labelPt = 0, labelFormat = '';
        if (block) {
            const szs = [...block[0].matchAll(/\bsz="(\d+)"/g)].map(m => Number(m[1]) / 100);
            labelPt = szs.length ? Math.max(...szs) : 0;
            const nf = /<c:numFmt formatCode="([^"]*)"/.exec(block[0]);
            labelFormat = nf ? nf[1].replace(/&quot;/g, '"') : '';
        }
        return { name: tx ? tx[1] : '?', values, labels, defaultNamed, labelPt, labelFormat };
    });
}

// The longest label a series will draw, as the number format writes it.
function widest(values, format) {
    const thousands = /,"K"/.test(format);
    const millions = /,,"M"/.test(format);
    let longest = '';
    for (const k of Object.keys(values)) {
        const v = Math.abs(values[k]);
        if (!(v > 0)) continue;                      // a zero prints as nothing
        const text = millions ? '$' + (v / 1e6).toFixed(1) + 'M'
                   : thousands ? '$' + Math.round(v / 1e3).toLocaleString('en-US') + 'K'
                   : '$' + Math.round(v).toLocaleString('en-US');
        if (text.length > longest.length) longest = text;
    }
    return longest;
}

function check(file) {
    const zip = fflate.unzipSync(new Uint8Array(fs.readFileSync(file)));
    const problems = [];
    let charts = 0;

    // which graphic frame each chart part hangs off, for naming in the report
    const frameOf = {}, frameW = {};
    for (const p of Object.keys(zip)) {
        const m = /^ppt\/slides\/_rels\/(slide\d+\.xml)\.rels$/.exec(p);
        if (!m) continue;
        const rels = dec.decode(zip[p]);
        const slide = dec.decode(zip['ppt/slides/' + m[1]] || new Uint8Array());
        for (const r of rels.match(/<Relationship\b[^>]*\/>/g) || []) {
            const t = /Target="[^"]*charts\/([^"]+)"/.exec(r);
            if (!t) continue;
            const id = /Id="([^"]+)"/.exec(r)[1];
            const frame = new RegExp('<p:graphicFrame>[\\s\\S]*?r:id="' + id + '"').exec(slide);
            const nm = frame && /name="([^"]*)"/.exec(frame[0]);
            frameOf['ppt/charts/' + t[1]] = nm ? nm[1] : t[1];
            // ...and how wide it is drawn, which is what decides whether a
            // label fits inside a bar.
            const ext = frame && /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(frame[0]);
            if (ext) frameW['ppt/charts/' + t[1]] = Number(ext[1]);
        }
    }

    for (const p of Object.keys(zip)) {
        if (!/^ppt\/charts\/chart\d+\.xml$/.test(p)) continue;
        charts++;
        const xml = dec.decode(zip[p]);
        const where = (frameOf[p] || p) + ' (' + p.split('/').pop() + ')';

        const hidden = (xml.match(/<c15:ser>/g) || []).length;
        if (hidden) {
            const names = (xml.match(/<c15:ser>[\s\S]*?<\/c15:ser>/g) || []).map(s => {
                const m = /<c:tx>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(s);
                return m ? m[1] : '?';
            });
            problems.push(where + ': ' + hidden + ' hidden series still in the file ('
                + names.join(', ') + ')');
        }

        // A label wider than the bar it sits in. Ten years of a spotlight
        // leaves each bar a third of the width five years gives it, and
        // "$1,374,567" is ten characters however small it is set - the
        // figures ran into each other right across the chart. The arithmetic
        // here is deliberately its own, from the frame on the slide rather
        // than from anything the fitter recorded.
        const bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
        if (bar && /<c:barDir val="col"\/>/.test(bar[0]) && frameW[p]) {
            const lay = /<c:plotArea><c:layout>[\s\S]*?<\/c:layout>/.exec(xml);
            const wm = lay && /<c:w val="([^"]+)"\/>/.exec(lay[0]);
            const gap = Number((/<c:gapWidth val="(\d+)"/.exec(bar[0]) || [, '150'])[1]);
            // From the categories, not the first ptCount in the chart: that
            // one belongs to the series name's cache and is always 1, which
            // made every bar look a whole plot wide.
            const catBlock = /<c:cat>[\s\S]*?<\/c:cat>/.exec(bar[0]);
            const cats = catBlock
                ? Number((/<c:ptCount val="(\d+)"\/>/.exec(catBlock[0]) || [, '0'])[1]) : 0;
            const plotPt = frameW[p] / 12700 * (wm ? Number(wm[1]) : 0.95);
            const usable = cats ? (plotPt / cats) * (100 / (100 + gap)) * 0.95 : 0;
            for (const s of seriesOf(xml)) {
                if (!usable || !s.labelPt) continue;
                const text = widest(s.values, s.labelFormat);
                if (text.length * s.labelPt * 0.6 > usable + 0.5) {
                    problems.push(where + ': "' + s.name + '" labels do not fit their bars - "'
                        + text + '" at ' + s.labelPt + 'pt needs '
                        + (text.length * s.labelPt * 0.6).toFixed(0) + 'pt of a '
                        + usable.toFixed(0) + 'pt bar');
                }
            }
        }

        for (const s of seriesOf(xml)) {
            const seen = Object.create(null);
            for (const l of s.labels) {
                if (seen[l.idx]) problems.push(where + ': "' + s.name + '" point ' + l.idx + ' labelled twice');
                seen[l.idx] = true;
                if (l.named && !l.moved) {
                    problems.push(where + ': "' + s.name + '" point ' + l.idx
                        + ' shows the series name on a label that was not moved');
                }
            }
            if (s.defaultNamed) {
                problems.push(where + ': "' + s.name + '" names the series on every label by default');
            }
            if (ZERO_FREE.test(frameOf[p] || '')) {
                for (const idx of Object.keys(s.values)) {
                    if (s.values[idx] !== 0) continue;
                    const l = s.labels.find(x => x.idx === idx);
                    if (!l || !l.deleted) {
                        problems.push(where + ': "' + s.name + '" point ' + idx + ' is zero and still labelled');
                    }
                }
            }
        }
    }
    return { file, charts, problems };
}

if (process.argv.length < 3) {
    console.error('usage: node test/alford/charthygiene.js <deck.pptx> [...]');
    process.exit(2);
}
let bad = 0;
for (const f of process.argv.slice(2)) {
    const r = check(f);
    console.log('%s  (%d charts)', path.basename(r.file), r.charts);
    if (!r.problems.length) console.log('   charts are clean');
    else { bad += r.problems.length; r.problems.forEach(p => console.log('   ' + p)); }
}
process.exit(bad ? 1 : 0);
