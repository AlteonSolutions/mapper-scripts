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
        return { name: tx ? tx[1] : '?', values, labels, defaultNamed };
    });
}

function check(file) {
    const zip = fflate.unzipSync(new Uint8Array(fs.readFileSync(file)));
    const problems = [];
    let charts = 0;

    // which graphic frame each chart part hangs off, for naming in the report
    const frameOf = {};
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
