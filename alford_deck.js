/*
 * alford_deck.js — fills the Alford template deck without PowerPoint.
 *
 * GeneratePPT currently opens the template in PowerPoint via Excel VBA and sets
 * named shapes, chart data and images one COM call at a time. A .pptx is a zip of
 * XML, so the same edits can be made to the file directly: find the shape by the
 * name the designer gave it, change its text, rewrite a chart's numbers, swap an
 * image, drop the slides that have no data.
 *
 * Design is left entirely in PowerPoint. This only injects values, which is the
 * point - changing how a slide looks stays a design job rather than a code change.
 *
 * Text lives in <a:t> runs inside a shape, and a shape is identified by the name
 * on its <p:cNvPr>. A run is often split mid-sentence by formatting, so setting a
 * shape's text means writing the whole string into the first run of a paragraph
 * and clearing the rest - otherwise half the old placeholder survives.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('fflate'));
    else root.AlfordDeck = factory(root.fflate);
}(typeof self !== 'undefined' ? self : this, function (fflate) {

    var dec = new TextDecoder('utf-8');
    var enc = new TextEncoder();

    function Deck(bytes) {
        this.files = fflate.unzipSync(bytes);
        this._text = {};
    }

    // Parts are kept as bytes and only decoded when touched, so images and the
    // embedded chart workbooks pass through untouched.
    Deck.prototype.xml = function (part) {
        if (this._text[part] === undefined) {
            if (!this.files[part]) return null;
            this._text[part] = dec.decode(this.files[part]);
        }
        return this._text[part];
    };
    Deck.prototype.setXml = function (part, s) { this._text[part] = s; };
    // A part that has been read lives in two places - the raw zip entry and the
    // decoded cache that save() writes over it. Dropping only the first leaves
    // the part in the saved file, which is how deleted slides kept their
    // relationships and PowerPoint started offering to repair the deck.
    Deck.prototype.removePart = function (part) {
        delete this.files[part];
        delete this._text[part];
    };
    // Every part in the package, from both stores. A part read or written
    // since the deck was opened lives in the decoded cache, and one created
    // here - a cloned slide, say - lives only there, so neither store alone is
    // the package. save() already unions them; anything asking "what is in
    // this deck" has to do the same.
    Deck.prototype._partNames = function () {
        var seen = {}, out = [], k;
        for (k in this.files) if (!seen[k]) { seen[k] = 1; out.push(k); }
        for (k in this._text) if (!seen[k]) { seen[k] = 1; out.push(k); }
        return out;
    };
    Deck.prototype._has = function (part) {
        return this.files[part] !== undefined || this._text[part] !== undefined;
    };

    // The slides in the order PowerPoint shows them.
    //
    // That order lives in the presentation's <p:sldIdLst>, not in the part
    // names: slide1.xml is wherever its sldId entry sits. The two agree in a
    // deck authored straight through, which every template here is, but they
    // part company the moment a slide is duplicated - the copy has to take the
    // next free file number and would otherwise read as the last slide of the
    // deck however early it actually appears. Everything downstream addresses
    // slides by position, so this has to be the real position.
    //
    // Falls back to the file numbering if the list cannot be read, which is
    // what this did before and is right for a deck that is only part of a
    // package.
    Deck.prototype.slideParts = function () {
        var byName = this._partNames()
            .filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); })
            .sort(function (a, b) {
                return parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10);
            });

        var pres = this.xml('ppt/presentation.xml');
        var rels = this.xml('ppt/_rels/presentation.xml.rels')
                || this.xml('ppt/presentation.xml.rels');
        if (pres === null || rels === null) return byName;

        var target = {}, m, rx = /<Relationship\b[^>]*\/>/g;
        while ((m = rx.exec(rels))) {
            var id = /Id="([^"]+)"/.exec(m[0]), t = /Target="([^"]+)"/.exec(m[0]);
            if (!id || !t) continue;
            var abs = 'ppt/' + t[1].replace(/^\.\.\//, '').replace(/^\.\//, '').replace(/^\/?ppt\//, '');
            if (/^ppt\/slides\/slide\d+\.xml$/.test(abs)) target[id[1]] = abs;
        }

        var out = [], seen = {}, re = /<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/>/g;
        while ((m = re.exec(pres))) {
            var part = target[m[1]];
            if (part && this._has(part) && !seen[part]) {
                seen[part] = true; out.push(part);
            }
        }
        if (!out.length) return byName;
        // A slide present in the package but missing from the list would
        // otherwise vanish; keep it, at the end, rather than lose it silently.
        byName.forEach(function (p) { if (!seen[p]) out.push(p); });
        return out;
    };

    // A shape's XML, located by the name on its cNvPr. Returns [start, end) into
    // the slide's XML so edits can be spliced back in place.
    // A shape may be a group, and a group holds shapes of the same tag, so the
    // closing tag cannot be found by a non-greedy match: nesting is counted.
    var SHAPE_TAGS = ['sp', 'graphicFrame', 'pic', 'grpSp', 'cxnSp'];
    function shapeEnd(xml, tag, from) {
        var open = new RegExp('<p:' + tag + '\\b', 'g');
        var close = new RegExp('</p:' + tag + '>', 'g');
        open.lastIndex = from + 1;
        close.lastIndex = from;
        var depth = 1, c;
        while ((c = close.exec(xml))) {
            var o;
            open.lastIndex = Math.max(open.lastIndex, from + 1);
            while ((o = open.exec(xml)) && o.index < c.index) depth++;
            open.lastIndex = c.index;
            if (--depth === 0) return c.index + c[0].length;
        }
        return -1;
    }
    function findShape(xml, name) {
        var esc = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        var re = new RegExp('<p:(' + SHAPE_TAGS.join('|') + ')\\b', 'g'), m;
        while ((m = re.exec(xml))) {
            var end = shapeEnd(xml, m[1], m.index);
            if (end < 0) continue;
            var body = xml.slice(m.index, end);
            var nm = /<p:cNvPr[^>]*name="([^"]*)"/.exec(body);
            if (nm && (nm[1] === esc || nm[1] === name)) return { start: m.index, end: end, xml: body };
            re.lastIndex = m.index + 1;
        }
        return null;
    }

    // Resolve a relationship id to its part path. Attribute order inside a
    // <Relationship> is not fixed, so the element is found first and its Id and
    // Target read off separately.
    function relTarget(rels, id) {
        var re = /<Relationship\b[^>]*\/>/g, m;
        while ((m = re.exec(rels || ''))) {
            var i = /Id="([^"]+)"/.exec(m[0]);
            if (!i || i[1] !== id) continue;
            var t = /Target="([^"]+)"/.exec(m[0]);
            if (!t) return null;
            return 'ppt/' + t[1].replace(/^\.\.\//, '').replace(/^\/ppt\//, '');
        }
        return null;
    }

    function escapeText(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Replace a shape's visible text. The first run of the first paragraph takes
    // the whole string; every other run is emptied so a split placeholder cannot
    // leave a fragment behind.
    Deck.prototype.setText = function (part, shapeName, text) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var first = true;
        var body = sh.xml.replace(/<a:t>[\s\S]*?<\/a:t>/g, function () {
            if (first) { first = false; return '<a:t>' + escapeText(text) + '</a:t>'; }
            return '<a:t></a:t>';
        });
        if (first) {
            // An empty text box: the designer left it blank for the macro to fill,
            // so there is no run to overwrite. Add one, carrying the paragraph's
            // endParaRPr as the run's properties so it keeps the intended font.
            body = sh.xml.replace(/<a:p>([\s\S]*?)<\/a:p>/, function (m0, inner) {
                var rpr = /<a:endParaRPr\b[^>]*\/>/.exec(inner);
                var props = rpr ? rpr[0].replace('endParaRPr', 'rPr') : '<a:rPr lang="en-US" dirty="0"/>';
                var run = '<a:r>' + props + '<a:t>' + escapeText(text) + '</a:t></a:r>';
                // endParaRPr closes a paragraph and has to stay last, so the new
                // run goes in front of it. Appending after it is well-formed XML
                // and an invalid paragraph, which PowerPoint repairs the file for.
                return '<a:p>' + (rpr ? inner.replace(rpr[0], run + rpr[0]) : inner + run) + '</a:p>';
            });
            if (body === sh.xml) return false;   // no paragraph either
        }
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Substitute a token inside a sentence, e.g. "Net gain from AAA donors" where
    // the sentence itself is part of the design.
    //
    // Only the token's own characters are replaced, exactly as the macro did by
    // addressing them through Characters(InStr(...), 3). Everything else keeps
    // its run, so a shape whose bold lead-in sits on one paragraph and whose body
    // sits on the next comes out of this still looking like itself. A token split
    // across runs is still found, because the runs are joined for the search and
    // only then written back where they came from.
    Deck.prototype.replaceToken = function (part, shapeName, token, value) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;

        var runs = [], re = /<a:t>([\s\S]*?)<\/a:t>/g, m;
        while ((m = re.exec(sh.xml))) {
            runs.push({ start: m.index + 5, end: m.index + m[0].length - 6, text: m[1] });
        }
        var joined = runs.map(function (r) { return r.text; }).join('');
        var at = joined.indexOf(token);
        if (at < 0) return false;
        var stop = at + token.length, ins = escapeText(value);

        var body = sh.xml, pos = joined.length;
        for (var i = runs.length - 1; i >= 0; i--) {
            var r = runs[i], from = pos - r.text.length, to = pos;
            pos = from;
            if (to <= at || from >= stop) continue;              // untouched run
            var a = Math.max(at, from) - from, b = Math.min(stop, to) - from;
            var cut = r.text.slice(0, a) + (from <= at ? ins : '') + r.text.slice(b);
            body = body.slice(0, r.start) + cut + body.slice(r.end);
        }
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Set each paragraph of a shape separately, which is how the board slide is
    // filled: four lines, each with its own emphasis in the template.
    Deck.prototype.setParagraphs = function (part, shapeName, lines) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var pi = -1, wrote = 0;
        var body = sh.xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, function (para) {
            pi++;
            if (pi >= lines.length || lines[pi] === null || lines[pi] === undefined) return para;
            if (!/<a:t>/.test(para)) return para;
            var first = true;
            wrote++;
            return para.replace(/<a:t>[\s\S]*?<\/a:t>/g, function () {
                if (first) { first = false; return '<a:t>' + escapeText(lines[pi]) + '</a:t>'; }
                return '<a:t></a:t>';
            });
        });
        if (!wrote) return false;
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Take one paragraph out of a shape, by its zero-based position.
    //
    // setParagraphs can leave a line as it is or rewrite it, but not remove
    // it, and a list of findings with one finding the run cannot support - HF's
    // board participation, without a board size - should lose the line rather
    // than show an empty bullet. A shape's last paragraph is never removed:
    // <p:txBody> must keep at least one <a:p>.
    Deck.prototype.removeParagraph = function (part, shapeName, index) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var paras = sh.xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || [];
        if (index < 0 || index >= paras.length || paras.length < 2) return false;
        var pi = -1;
        var body = sh.xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, function (para) {
            pi++;
            return pi === index ? '' : para;
        });
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Write a shape's first paragraph as a run of its own per segment, so part
    // of a sentence can be emphasised while the rest is not.
    //
    // setText writes one run and empties the others, which is right where the
    // whole shape says one thing. The donor journey's commentary is a sentence
    // built at run time with figures in it, and the figures want to stand out
    // from the words around them.
    //
    // Formatting comes from the run already there - size, italic, colour,
    // typeface, whatever the designer set - so an emphasised segment is that
    // same run with bold turned on rather than a guess at what the slide
    // uses. segments is [{ text, bold }].
    Deck.prototype.setRuns = function (part, shapeName, segments) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;

        // The first paragraph that holds text; a shape may open with an empty
        // one the designer left behind.
        var paras = sh.xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || [];
        var target = null;
        for (var i = 0; i < paras.length; i++) {
            if (/<a:t>/.test(paras[i])) { target = paras[i]; break; }
        }
        if (!target) return false;

        var firstRun = /<a:r>[\s\S]*?<\/a:r>/.exec(target);
        if (!firstRun) return false;
        var rPr = /<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/.exec(firstRun[0]);
        var base = rPr ? rPr[0] : '<a:rPr lang="en-US"/>';
        // b is an attribute of rPr's opening tag, so an existing one is
        // replaced rather than a second added.
        function withBold(on) {
            var open = /^<a:rPr\b[^>]*?(\/?)>/.exec(base);
            if (!open) return base;
            var attrs = open[0].replace(/^<a:rPr/, '').replace(/\/?>$/, '').replace(/\s*\bb="[^"]*"/, '');
            return '<a:rPr' + attrs + (on ? ' b="1"' : '') + open[1] + '>'
                 + base.slice(open[0].length);
        }

        var built = segments.map(function (s) {
            return '<a:r>' + withBold(!!s.bold) + '<a:t>' + escapeText(s.text) + '</a:t></a:r>';
        }).join('');

        // Replace every run in that paragraph with the new set, leaving any
        // endParaRPr where it is - it has to stay last.
        var done = false;
        var para = target.replace(/<a:r>[\s\S]*?<\/a:r>/g, function () {
            if (done) return '';
            done = true;
            return built;
        });
        this.setXml(part, xml.slice(0, sh.start)
            + sh.xml.replace(target, para) + xml.slice(sh.end));
        return true;
    };

    // Colour every run in a shape, for the up/down figures the deck shows in
    // green or red.
    Deck.prototype.setColor = function (part, shapeName, rrggbb) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        // A run's properties take at most one fill, and it belongs after the
        // outline and before the effects. Adding one at the front of the
        // element left runs carrying two fills in the wrong order, which is
        // enough for PowerPoint to call the file damaged - so any fill already
        // there is taken out first, and the new one placed where it goes.
        //
        // Only the rPr's own children count: a:ln has a fill of its own inside
        // it, and stripping that would take the outline's colour with it.
        var fill = '<a:solidFill><a:srgbClr val="' + rrggbb + '"/></a:solidFill>';
        var body = sh.xml.replace(/<a:rPr\b([^>]*?)(\/>|>([\s\S]*?)<\/a:rPr>)/g,
            function (m0, attrs, close, inner) {
                if (close === '/>') return '<a:rPr' + attrs + '>' + fill + '</a:rPr>';
                var ln = /<a:ln\b(?:[^>]*\/>|[\s\S]*?<\/a:ln>)/.exec(inner);
                var head = ln ? inner.slice(0, ln.index + ln[0].length) : '';
                var rest = ln ? inner.slice(ln.index + ln[0].length) : inner;
                rest = rest.replace(
                    /<a:(noFill|grpFill)\/>|<a:(solidFill|gradFill|blipFill|pattFill)\b(?:[^>]*\/>|[\s\S]*?<\/a:\2>)/g, '');
                return '<a:rPr' + attrs + '>' + head + fill + rest + '</a:rPr>';
            });
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // ---- charts ------------------------------------------------------------
    // A chart carries its numbers twice: a cached copy inside the chart XML, which
    // is what PowerPoint draws, and an embedded workbook, which is what "Edit Data"
    // opens. Updating only the cache shows the right picture over the wrong data;
    // updating only the workbook shows the old picture. Both are written here.
    function colLetter(n) {                      // 1 -> A
        var s = '';
        while (n > 0) { var r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = (n - r - 1) / 26; }
        return s;
    }
    function xmlEsc(v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    // "Sheet1!$B$2:$K$2" -> {sheet, col, row, down}; the end of the range is
    // recomputed from how many points there now are, which is what SetSourceData
    // used to do. A series may run down a column as readily as across a row, so
    // which way it grows is taken from the range the template already has.
    function parseRef(f) {
        var m = /^(.*)!\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+)$/.exec(f || '');
        if (!m) return null;
        return { sheet: m[1], col: m[2], row: Number(m[3]), down: m[2] === m[4] && m[3] !== m[5] };
    }
    function colNumber(c) {
        var n = 0;
        for (var i = 0; i < c.length; i++) n = n * 26 + (c.charCodeAt(i) - 64);
        return n;
    }
    function rangeFor(ref, count) {
        var head = ref.sheet + '!$' + ref.col + '$' + ref.row + ':$';
        if (ref.down) return head + ref.col + '$' + (ref.row + Math.max(count, 1) - 1);
        return head + colLetter(colNumber(ref.col) + Math.max(count, 1) - 1) + '$' + ref.row;
    }
    // Excel writes no <c:pt> for an empty cell, whichever cache it is. The
    // gift-level block is four fifths empty cells by design, so writing them
    // out put thirty-odd blank categories on an eleven-category axis.
    function ptsXml(values) {
        var out = '<c:ptCount val="' + values.length + '"/>';
        for (var i = 0; i < values.length; i++) {
            var v = values[i];
            if (v === null || v === undefined || v === '') continue;
            out += '<c:pt idx="' + i + '"><c:v>' + xmlEsc(v) + '</c:v></c:pt>';
        }
        return out;
    }

    // A series whose bars are labelled from a range of cells rather than from
    // their own values keeps that text in a c15 extension beside the values.
    // Writing new values without it leaves the old labels on the new bars.
    function dlblRange(block, values) {
        return block.replace(/(<c15:dlblRangeCache>)[\s\S]*?(<\/c15:dlblRangeCache>)/, function (w, a, b) {
            var out = '<c:ptCount val="' + values.length + '"/>';
            for (var i = 0; i < values.length; i++) {
                if (values[i] === '' || values[i] === null || values[i] === undefined) continue;
                out += '<c:pt idx="' + i + '"><c:v>' + xmlEsc(values[i]) + '</c:v></c:pt>';
            }
            return a + out + b;
        });
    }

    // data = { categories: [...], series: [{ name?, values: [...], labels?: [...] }, ...] }
    // Series the designer hid with PowerPoint's chart filter, which the file
    // keeps in an extension list with their cached numbers intact.
    //
    // This is how the designed deck built slides 8 and 9: copy slide 7's
    // chart, filter out the other half of the constituent types. Slide 8's
    // chart still carries Organization, Government, Foundation and Corporation
    // - with the SAMPLE data - and slide 9's carries Individual, Estate and
    // Family Foundation. Hidden is not gone: PowerPoint drew one of slide 8's
    // back, so the Individual bar showed $1,441,020 in white and the sample
    // Corporation's $339,192 in black further down the same bar. Neither
    // LibreOffice nor anything that reads <c:ser> can see them, which is why
    // the deck rendered correctly here and wrongly in PowerPoint.
    //
    // Nothing we generate wants them, so every chart we write loses them.
    function dropFilteredSeries(xml) {
        return xml.replace(/<c15:filtered[A-Za-z]*Series>[\s\S]*?<\/c15:filtered[A-Za-z]*Series>/g, '')
                  // ...and the now-empty wrapper the extension sat in.
                  .replace(/<c:ext\b[^>]*>\s*<\/c:ext>/g, '')
                  .replace(/<c:extLst\b[^>]*>\s*<\/c:extLst>/g, '');
    }

    Deck.prototype.setChartData = function (chartPart, data) {
        var xml = this.xml(chartPart);
        if (xml === null) return false;
        var cats = data.categories || null, series = data.series || [], si = -1;
        var changed = 0;

        xml = dropFilteredSeries(xml);

        // byName: pair each spec with the chart's own series of that name
        // rather than with the one in that position.
        //
        // Analytics 2.0 plots the same seven constituent types in three
        // different orders - slide 7 runs Individual, Family Foundation,
        // Estate, Foundation, Corporation, Organization, Government, and
        // slides 8 and 9 each lead with the types they show and park the rest
        // at the end. A series carries its own colour in the template, so
        // writing by position would put Estate's revenue in Government's
        // colour. Matching on the name the template already gave the series
        // means the order is the designer's business and not ours.
        //
        // A series the caller named nothing for is dropped, which is how a
        // slide showing three of the seven types is built: hand it three.
        var byName = null;
        if (data.byName) {
            byName = Object.create(null);
            series.forEach(function (s) {
                if (s && s.name !== undefined && s.name !== null) {
                    byName[String(s.name).trim().toLowerCase()] = s;
                }
            });
        }

        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            si++;
            var spec;
            if (byName) {
                var had = /<c:tx>[\s\S]*?<c:strCache>[\s\S]*?<c:v>([^<]*)<\/c:v>/.exec(ser);
                spec = had ? byName[had[1].trim().toLowerCase()] : undefined;
                if (!spec) { changed++; return ''; }
            } else {
                // An explicit null drops that series; with truncate, so does
                // running off the end of the list, which is how a chart built
                // for seven constituent types ends up showing only the six
                // that gave anything.
                if (series[si] === null || (data.truncate && si >= series.length)) { changed++; return ''; }
                spec = series[si];
            }
            if (!spec) return ser;
            var out = ser;

            // series name, where the template gives one
            if (spec.name !== undefined) {
                out = out.replace(/(<c:tx>[\s\S]*?<c:strCache>)[\s\S]*?(<\/c:strCache>)/,
                    '$1<c:ptCount val="1"/><c:pt idx="0"><c:v>' + xmlEsc(spec.name) + '</c:v></c:pt>$2');
            }
            // categories, where the caller gave any: a chart whose axis the
            // macro never wrote to keeps whatever the template labelled it with
            if (cats) out = out.replace(/<c:cat>[\s\S]*?<\/c:cat>/, function (block) {
                var f = /<c:f>([^<]*)<\/c:f>/.exec(block);
                var ref = f && parseRef(f[1]);
                var newF = ref ? rangeFor(ref, cats.length) : (f ? f[1] : '');
                var isNum = block.indexOf('<c:numRef>') >= 0;
                var tag = isNum ? 'num' : 'str';
                return '<c:cat><c:' + tag + 'Ref><c:f>' + xmlEsc(newF) + '</c:f><c:' + tag + 'Cache>'
                     + (isNum ? '<c:formatCode>General</c:formatCode>' : '')
                     + ptsXml(cats) + '</c:' + tag + 'Cache></c:' + tag + 'Ref></c:cat>';
            });
            // values
            out = out.replace(/<c:val>[\s\S]*?<\/c:val>/, function (block) {
                var f = /<c:f>([^<]*)<\/c:f>/.exec(block);
                var ref = f && parseRef(f[1]);
                var newF = ref ? rangeFor(ref, spec.values.length) : (f ? f[1] : '');
                var fmt = /<c:formatCode>([^<]*)<\/c:formatCode>/.exec(block);
                return '<c:val><c:numRef><c:f>' + xmlEsc(newF) + '</c:f><c:numCache>'
                     + '<c:formatCode>' + xmlEsc(fmt ? fmt[1] : 'General') + '</c:formatCode>'
                     + ptsXml(spec.values) + '</c:numCache></c:numRef></c:val>';
            });
            if (spec.labels) {
                out = out.replace(/<c15:datalabelsRange>[\s\S]*?<\/c15:datalabelsRange>/, function (block) {
                    var f = /<c15:f>([^<]*)<\/c15:f>/.exec(block);
                    var ref = f && parseRef(f[1]);
                    var b = ref ? block.replace(f[0], '<c15:f>' + xmlEsc(rangeFor(ref, spec.labels.length)) + '</c15:f>')
                                : block;
                    return dlblRange(b, spec.labels);
                });
            }
            changed++;
            return out;
        });
        // Which series a chart draws first is c:order - except that not every
        // reader agrees: PowerPoint honours it, LibreOffice goes by the order
        // the elements sit in the file. The delivered decks have both saying
        // the same thing, so this moves the elements as well as renumbering
        // them. The values stay in the elements they were written to, because
        // a series' colour travels with its element: moving the values instead
        // would hand each year the colour of a different one.
        // Markers on the ends of a line and nowhere else.
        //
        // A sparkline with a dot on every year reads as six readings; with one
        // at each end it reads as a span, which is what these cards are for.
        // It cannot be set in the template because the template does not know
        // how many years a client has - the last point is wherever their data
        // stops.
        //
        // The series keeps its marker definition, moved onto two per-point
        // overrides, and its own symbol is switched off. Order inside c:ser is
        // fixed by the schema: marker, then dPt, then dLbls.
        if (data.markersFirstLast && series.length && series[0] && series[0].values) {
            var lastPoint = series[0].values.length - 1;
            xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/, function (ser) {
                var mk = /<c:marker>[\s\S]*?<\/c:marker>/.exec(ser);
                if (!mk || lastPoint < 1) return ser;
                var pts = [0, lastPoint].map(function (i) {
                    return '<c:dPt><c:idx val="' + i + '"/>' + mk[0] + '<c:bubble3D val="0"/></c:dPt>';
                }).join('');
                var off = mk[0].replace(/<c:symbol val="[^"]*"\/>/, '<c:symbol val="none"/>');
                return ser.replace(mk[0], off + pts);
            });
        }

        // A per-point format pinned to the last column of the sample data -
        // the board slide picks out this year's bar in a darker green. The
        // point it names is the sample's last, not the client's: a client
        // with five years of data has no point 5, so the emphasis vanished.
        // Moved to whatever the last point now is, and any other per-point
        // format past the end dropped so it cannot colour a bar nobody has.
        if (data.highlightLast && series.length && series[0] && series[0].values) {
            var pointCount = series[0].values.length;
            xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/, function (ser) {
                var pts = ser.match(/<c:dPt>[\s\S]*?<\/c:dPt>/g) || [];
                if (!pts.length) return ser;
                var top = null, topIdx = -1;
                pts.forEach(function (dp) {
                    var i = Number((/<c:idx val="(\d+)"\/>/.exec(dp) || [])[1]);
                    if (i > topIdx) { topIdx = i; top = dp; }
                });
                return ser.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g, function (dp) {
                    var i = Number((/<c:idx val="(\d+)"\/>/.exec(dp) || [])[1]);
                    if (dp === top) {
                        return dp.replace(/<c:idx val="\d+"\/>/,
                            '<c:idx val="' + Math.max(pointCount - 1, 0) + '"/>');
                    }
                    return i >= pointCount ? '' : dp;
                });
            });
        }

        if (data.reversePlotOrder) {
            var sers = [];
            xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) { sers.push(ser); return ser; });
            if (sers.length > 1) {
                var flipped = sers.slice().reverse().map(function (ser, i) {
                    return ser.replace(/<c:order val="\d+"\/>/, '<c:order val="' + i + '"/>');
                });
                var k = -1;
                xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function () { return flipped[++k]; });
            }
        }

        this.setXml(chartPart, xml);
        return changed > 0;
    };

    // ---- sizing bar labels to the bars --------------------------------------
    // FitLabelsInBars walked the rendered chart asking each bar how wide it was,
    // then shrank the labels from 18pt in half-point steps until the longest one
    // fitted, and applied the smallest size it reached to every label. A column's
    // width needs no rendering: the plot area is divided evenly between the
    // categories and the gap between them is in the file.
    //
    // Where the chart has no manual plot-area layout, the inner width is taken as
    // 0.95 of the frame, which is what the charts in this deck that do declare one
    // come out at.
    //
    // One deliberate departure: the macro starts its search at 18pt, so a label
    // that already fits is grown to 18 rather than left alone - which is how a
    // chart the designer set at 6pt ends up shouting at 15. The ceiling here is
    // the size the template already uses, so this only ever shrinks a label to
    // make it fit. Pass opts.maxSize to set a different ceiling.
    Deck.prototype.fitBarLabels = function (chartPart, frame, labelsBySeries, opts) {
        opts = opts || {};
        var xml = this.xml(chartPart);
        if (xml === null || !frame) return 0;
        var bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
        if (!bar || !/<c:barDir val="col"\/>/.test(bar[0])) return 0;

        var lay = /<c:plotArea><c:layout>[\s\S]*?<\/c:layout>/.exec(xml);
        var wm = lay && /<c:w val="([^"]+)"\/>/.exec(lay[0]);
        var wFrac = wm ? Number(wm[1]) : 0.95;
        var gap = Number((/<c:gapWidth val="(\d+)"\/>/.exec(bar[0]) || [])[1] || 150);

        // which of the chart's series are the bars - a line series is left alone
        var isBar = [], re = /<c:ser>/g, m, from = bar.index, to = bar.index + bar[0].length;
        while ((m = re.exec(xml))) isBar.push(m.index >= from && m.index < to);

        var longest = 0, cats = 0;
        isBar.forEach(function (yes, i) {
            if (!yes) return;
            var labels = labelsBySeries[i] || [];
            cats = Math.max(cats, labels.length);
            labels.forEach(function (t) { longest = Math.max(longest, String(t == null ? '' : t).length); });
        });
        if (!longest || !cats) return 0;

        // The ceiling: whatever the designer set on the bar series' own labels.
        var ceiling = 0;
        (function () {
            var si = -1;
            xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
                si++;
                if (!isBar[si]) return ser;
                var block = /<c:dLbls>[\s\S]*?<\/c:dLbls>/.exec(ser);
                if (!block) return ser;
                var m, re = /\bsz="(\d+)"/g;
                while ((m = re.exec(block[0]))) ceiling = Math.max(ceiling, Number(m[1]) / 100);
                return ser;
            });
        })();
        if (opts.maxSize) ceiling = opts.maxSize;
        if (!ceiling) ceiling = 18;

        var plotPt = frame.cx * wFrac / 12700;
        var barPt = (plotPt / cats) * (100 / (100 + gap));
        var usable = barPt * 0.95;
        var fits = function (chars, pt) { return chars * pt * 0.6 <= usable; };
        var sizeFor = function (chars) {
            var s = ceiling;
            while (!fits(chars, s) && s > 7) s -= 0.5;
            return s;
        };
        var size = sizeFor(longest);

        // Where seven point still will not do, shorten the label rather than
        // the type.
        //
        // Ten years of a spotlight puts the bars at a third of the width five
        // years gives them, and "$1,374,567" is ten characters however small
        // it is set: at the floor it was still half as wide again as the bar
        // it sat in, and the figures ran into each other across the chart.
        // Thousands reads it as "$1,375K" - seven characters, and the same
        // number. Only the data labels are restyled; the axis keeps the format
        // it was drawn with.
        //
        // Not where it would cost the reader the figure: a scale is only taken
        // if the smallest thing on the chart still rounds to something, so a
        // $400 sponsorship never reads "$0K".
        var scale = null;
        if (!fits(longest, size)) {
            var values = [];
            var gi = -1;
            xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
                gi++;
                if (!isBar[gi]) return ser;
                var block = /<c:val>[\s\S]*?<\/c:val>/.exec(ser);
                if (block) {
                    var m, pt = /<c:pt idx="\d+"[^>]*><c:v>([^<]*)<\/c:v>/g;
                    while ((m = pt.exec(block[0]))) {
                        var v = Math.abs(parseFloat(m[1]));
                        if (isFinite(v) && v > 0) values.push(v);
                    }
                }
                return ser;
            });
            var smallest = values.length ? Math.min.apply(Math, values) : 0;
            var biggest = values.length ? Math.max.apply(Math, values) : 0;
            var SCALES = [
                { div: 1e3, code: '"$"#,##0,"K";\\-"$"#,##0,"K";""', decimals: 0 },
                { div: 1e6, code: '"$"#,##0.0,,"M";\\-"$"#,##0.0,,"M";""', decimals: 1 },
            ];
            for (var s = 0; s < SCALES.length; s++) {
                var sc = SCALES[s];
                if (!(smallest / sc.div >= (sc.decimals ? 0.05 : 0.5))) continue;
                var chars = (Math.round(biggest / sc.div * (sc.decimals ? 10 : 1))
                    / (sc.decimals ? 10 : 1)).toLocaleString('en-US',
                    { minimumFractionDigits: sc.decimals, maximumFractionDigits: sc.decimals });
                var len = chars.length + 2;              // the $ and the K or M
                var trySize = sizeFor(len);
                if (fits(len, trySize)) { scale = sc; size = trySize; break; }
            }
        }

        // apply it to every label on every bar series, as the third pass did
        var si = -1, changed = 0;
        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            si++;
            if (!isBar[si]) return ser;
            changed++;
            return ser.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/g, function (block) {
                var out = block.replace(/\bsz="\d+"/g, 'sz="' + Math.round(size * 100) + '"');
                if (scale) {
                    // A replacement function, not a string: the format code
                    // escapes to ...&quot;$&quot;..., and "$&" in a
                    // replacement string means "the whole match", which spliced
                    // the old format back into the middle of the new one.
                    var code = scale.code.replace(/"/g, '&quot;');
                    out = out.replace(/(<c:numFmt formatCode=")[^"]*(")/, function (m, a, b) {
                        return a + code + b;
                    });
                }
                return out;
            });
        });
        this.setXml(chartPart, xml);
        return changed ? size : 0;
    };

    // ---- lifting labels off bars too short to hold them ---------------------
    // On a stacked column, a constituency that gave a thousandth of the total
    // gets a sliver of bar and a label printed across its neighbours. The macro
    // walked the rendered chart, and for every label taller than its own bar,
    // moved it above the whole stack, shrank it to 7pt, blacked it and prefixed
    // the series name so it still said what it belonged to.
    //
    // None of that needed the chart drawn either. A segment's height is its
    // share of the value axis, and a label's height follows from its font size.
    // The one thing missing is where the axis tops out, which Excel chose
    // automatically - so it is worked out here the way Excel does and written
    // into the chart, which both fixes the arithmetic below and stops the axis
    // moving under the labels later.
    //
    // Three constants, all per point of the label's font size, and all fitted
    // against the reference deck rather than reasoned out - PowerPoint re-lays
    // a label out after the macro has moved it, shrunk it and added the series
    // name to it, so what ends up in the file is not quite what the macro
    // computed. Fitted, they reproduce every one of the reference's fifteen
    // lifted labels exactly; derived from the macro's own arithmetic they came
    // out 1.6pt per step short.
    //
    //   HEIGHT  how tall a label reads as, for deciding whether it fits its bar
    //   STEP    how far each successive lifted label clears the one before it
    //   BASE    where the first one sits relative to the top of the stack
    var LABEL_HEIGHT = 1.368;
    var LIFT_STEP = 1.5456;
    var LIFT_BASE = -0.5499;

    // How much of the chart's height the bars are actually drawn in.
    //
    // A lifted label's offset is a fraction of the CHART's height, but what it
    // has to express is a distance in the PLOT - so the two have to be related,
    // and getting the ratio wrong scales every lift. The constituency charts
    // carry an explicit plot-area layout and are exact. The event charts do
    // not: PowerPoint sizes their plot area itself, and assuming nine tenths
    // of the frame overstated it by about a sixth, which put each label that
    // much further above its bar than intended.
    //
    // What is left for the plot is the frame less whatever sits above and
    // below it - a legend at the top or bottom, a title, the category labels -
    // each about one and three quarter lines of its own type, plus the chart's
    // own padding. Checked against a rendered event chart: 0.767 estimated,
    // 0.766 measured.
    var TEXT_ROW = 1.7;
    function plotHeightFraction(xml, frameCyPt) {
        var lay = /<c:plotArea><c:layout>[\s\S]*?<\/c:layout>/.exec(xml);
        var hm = lay && /<c:h val="([^"]+)"\/>/.exec(lay[0]);
        if (hm) return Number(hm[1]);

        var sizeIn = function (block, fallback) {
            var big = 0, m, re = /\bsz="(\d+)"/g;
            while ((m = re.exec(block))) big = Math.max(big, Number(m[1]) / 100);
            return big || fallback;
        };
        var used = 0.04;                                   // the chart's own padding
        if (frameCyPt > 0) {
            var legend = /<c:legend>[\s\S]*?<\/c:legend>/.exec(xml);
            if (legend && !/<c:overlay val="1"\/>/.test(legend[0])
                && /<c:legendPos val="[tb]"\/>/.test(legend[0])
                && !/manualLayout/.test(legend[0])) {
                used += TEXT_ROW * sizeIn(legend[0], 10) / frameCyPt;
            }
            // The chart's own title, not an axis's: it sits before the plot.
            var head = xml.slice(0, xml.indexOf('<c:plotArea>'));
            if (/<c:title>/.test(head) && !/<c:autoTitleDeleted val="1"\/>/.test(head)) {
                used += TEXT_ROW * sizeIn(head, 14) / frameCyPt;
            }
            var cat = /<c:catAx>[\s\S]*?<\/c:catAx>/.exec(xml);
            if (cat && !/<c:delete val="1"\/>/.test(cat[0])) {
                used += TEXT_ROW * sizeIn(cat[0], 10) / frameCyPt;
            }
        }
        return Math.max(0.35, Math.min(0.92, 1 - used));
    }

    // Excel's automatic maximum for an axis starting at zero: five percent of
    // headroom over the tallest bar, rounded up to a round major unit.
    function niceAxisMax(dataMax) {
        if (!(dataMax > 0)) return 1;
        var head = dataMax * 1.05;
        var step = Math.pow(10, Math.floor(Math.log(head / 10) / Math.LN10));
        [1, 2, 5, 10].some(function (m) {
            if (step * m >= head / 10) { step = step * m; return true; }
            return false;
        });
        return Math.ceil(head / step) * step;
    }

    // Remove every per-point <c:dLbl> from the series between `from` and `to`,
    // leaving each series' own <c:dLbls> defaults in place. A <c:dLbl> holds no
    // nested <c:dLbl>, so the non-greedy match is safe.
    function stripPointLabels(xml, from, to) {
        return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser, at) {
            if (at < from || at >= to) return ser;
            var out = ser.replace(/<c:dLbl><c:idx val="\d+"\/>[\s\S]*?<\/c:dLbl>/g, '');
            // The series' own default has to come back to value-only too.
            // Slide 9's Government series carries showSerName="1" there; while
            // every point had an override it never showed, and clearing the
            // overrides alone put the name back on all five bars instead of
            // none. What is left after this is a plain figure inside the bar,
            // and the lift is the only thing that adds a name.
            // Every per-point label has just gone, so the only showSerName
            // left in the series is the default's.
            return out.replace(/<c:showSerName val="1"\/>/g, '<c:showSerName val="0"/>');
        });
    }

    function dLblXml(idx, x, y, sizePt, withName) {
        return '<c:dLbl><c:idx val="' + idx + '"/>'
             + '<c:layout><c:manualLayout><c:x val="' + x + '"/><c:y val="' + y + '"/>'
             + '</c:manualLayout></c:layout>'
             + '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="'
             + Math.round(sizePt * 100) + '"><a:solidFill><a:srgbClr val="000000"/></a:solidFill>'
             + '</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>'
             + '<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/>'
             + '<c:showSerName val="' + (withName ? 1 : 0) + '"/>'
             + '<c:showPercent val="0"/><c:showBubbleSize val="0"/>'
             + '<c:separator> </c:separator></c:dLbl>';
    }

    // Drop the label on any point worth nothing.
    //
    // An event that did not run until FY24 still has FY21, FY22 and FY23 on
    // the axis, so the deck can be read year against year - but a bar of no
    // height with "$0" written on the axis beside it is noise, and with two
    // bands it is "$0" written twice in the same place. A deleted label is a
    // dLbl carrying nothing but <c:delete/>, which is how PowerPoint records
    // one its user has removed.
    Deck.prototype.hideZeroLabels = function (chartPart) {
        var xml = this.xml(chartPart);
        if (xml === null) return 0;
        var hidden = 0;
        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            var block = /<c:val>[\s\S]*?<\/c:val>/.exec(ser);
            if (!block || !/<c:dLbls>/.test(ser)) return ser;
            var zeros = [], m, pt = /<c:pt idx="(\d+)"[^>]*><c:v>([^<]*)<\/c:v>/g;
            while ((m = pt.exec(block[0]))) {
                if (parseFloat(m[2]) === 0) zeros.push(Number(m[1]));
            }
            if (!zeros.length) return ser;
            var out = ser;
            zeros.sort(function (a, b) { return a - b; }).forEach(function (i) {
                var made = '<c:dLbl><c:idx val="' + i + '"/><c:delete val="1"/></c:dLbl>';
                // Two definitions of one label is what PowerPoint repairs, so
                // an existing one for this point is replaced, not joined.
                var existing = new RegExp('<c:dLbl><c:idx val="' + i + '"\\/>[\\s\\S]*?<\\/c:dLbl>');
                out = existing.test(out) ? out.replace(existing, made)
                                         : out.replace('<c:dLbls>', '<c:dLbls>' + made);
                hidden++;
            });
            return out;
        });
        this.setXml(chartPart, xml);
        return hidden;
    };

    // Lift the labels of segments too short to hold them, out above the stack.
    //
    // The values come from the chart, not from the caller - see below.
    Deck.prototype.liftSmallBarLabels = function (chartPart, frame, opts) {
        opts = opts || {};
        var seriesValues;
        var xml = this.xml(chartPart);
        if (xml === null || !frame) return 0;
        var bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
        if (!bar || !/<c:grouping val="(stacked|percentStacked)"\/>/.test(bar[0])) return 0;

        // Start from the plain chart. The designed deck hand-lifted the labels
        // that were too small in ITS sample data - a <c:dLbl> per point, with
        // the series name turned on so a sliver's label reads "Government
        // $84,865" out in the white. A client's small segments fall somewhere
        // else, so those overrides have to go before anything is measured, or
        // Government's name shows beside a bar half the chart tall while the
        // sliver that needed naming gets nothing. Deleting them returns every
        // point to the series default - value only, inside the bar - and the
        // lift below is then the only thing that moves a label.
        xml = stripPointLabels(xml, bar.index, bar.index + bar[0].length);
        bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
        if (!bar) return 0;

        var plotHPt = frame.cy / 12700 * plotHeightFraction(xml, frame.cy / 12700);
        var fontPt = opts.fontSize || 9;
        var liftedPt = opts.liftedSize || 7;
        var lblH = fontPt * LABEL_HEIGHT;                         // points

        var num = function (v) {
            if (v === null || v === undefined || v === '') return null;
            var n = typeof v === 'number' ? v : parseFloat(String(v));
            return isFinite(n) ? n : null;
        };

        // The values are read back out of the chart rather than taken from the
        // caller, because only the chart knows what order its series ended up
        // in. Matching series by name leaves them in the template's order,
        // which is not the order the figures were computed in - on the
        // institutional slide that put one constituency's money against
        // another's bar, and the labels were lifted or left alone according to
        // a segment that was not theirs. setChartData has already written
        // every number here; this just asks what it wrote.
        var seriesXml = [];
        bar[0].replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) { seriesXml.push(ser); return ser; });
        seriesValues = seriesXml.map(function (ser) {
            var block = /<c:val>[\s\S]*?<\/c:val>/.exec(ser);
            if (!block) return [];
            var count = /<c:ptCount val="(\d+)"\/>/.exec(block[0]);
            var out = new Array(count ? Number(count[1]) : 0);
            var pt = /<c:pt idx="(\d+)"[^>]*><c:v>([^<]*)<\/c:v>/g, m;
            while ((m = pt.exec(block[0]))) out[Number(m[1])] = num(m[2]);
            return out;
        });

        var cats = 0;
        seriesValues.forEach(function (s) { cats = Math.max(cats, (s || []).length); });
        if (!cats) return 0;

        var totals = [];
        for (var c = 0; c < cats; c++) {
            var t = 0;
            seriesValues.forEach(function (s) { t += num((s || [])[c]) || 0; });
            totals.push(t);
        }
        var axisMax = opts.axisMax || niceAxisMax(Math.max.apply(Math, totals));

        // Fix the axis, so what is drawn matches what was measured here.
        // CT_Scaling runs logBase, orientation, max, min - in that order. Adding
        // the max at the end puts it after the min, and PowerPoint rejects the
        // whole chart for it, which it reports as a problem with the file.
        xml = xml.replace(/<c:valAx>[\s\S]*?<\/c:valAx>/, function (ax) {
            var scaling = /<c:scaling>[\s\S]*?<\/c:scaling>/.exec(ax);
            if (!scaling) return ax;
            var s = scaling[0].replace(/<c:max val="[^"]*"\/>/, '');
            var max = '<c:max val="' + axisMax + '"/>';
            if (/<c:min\b/.test(s)) s = s.replace(/<c:min\b[^>]*\/>/, max + '$&');
            else s = s.replace('</c:scaling>', max + '</c:scaling>');
            return ax.replace(scaling[0], s);
        });

        // Which labels move, and how far, walking each stack bottom to top the
        // way the macro did: every lift stacks on the one before it.
        var moves = seriesValues.map(function () { return {}; });
        var lifted = 0;
        for (var ci = 0; ci < cats; ci++) {
            var below = 0, nth = 0;
            var stackTopY = plotHPt * (1 - totals[ci] / axisMax);   // points from plot top
            for (var si = 0; si < seriesValues.length; si++) {
                var v = num((seriesValues[si] || [])[ci]);
                if (v === null || v === 0) continue;                // no bar, no label
                var segTop = below + v;
                var segHeightPt = plotHPt * v / axisMax;
                if (lblH > segHeightPt) {
                    nth++;
                    var defaultCentre = plotHPt * (1 - ((below + segTop) / 2) / axisMax);
                    var targetCentre = stackTopY - fontPt * (LIFT_STEP * nth + LIFT_BASE);
                    moves[si][ci] = (targetCentre - defaultCentre) * 12700 / frame.cy;
                    lifted++;
                }
                below = segTop;
            }
        }
        if (!lifted) { this.setXml(chartPart, xml); return 0; }

        // Only the bar series carry these, and they are indexed from the chart's
        // own series order, so the two are walked together.
        var barFrom = bar.index, barTo = bar.index + bar[0].length;
        var all = [], m, re = /<c:ser>/g;
        while ((m = re.exec(xml))) all.push(m.index >= barFrom && m.index < barTo);
        var bi = -1, gi = -1;
        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            gi++;
            if (!all[gi]) return ser;
            bi++;
            var mine = moves[bi];
            if (!mine || !Object.keys(mine).length) return ser;
            if (!/<c:dLbls>/.test(ser)) return ser;
            // One label per point. The template already defines a dLbl for
            // every point of some series, and adding another for the same
            // index left two definitions of one label - different size,
            // different position - with nothing to say which wins. The
            // existing one is replaced where there is one.
            var out = ser;
            Object.keys(mine).sort(function (a, b) { return a - b; }).forEach(function (ci) {
                // A lifted label sits away from the bar it belongs to, so it
                // carries the series name to say which one that is. On a
                // single-series chart there is nothing to tell apart, and the
                // name is just "Gift Revenue" repeated beside every figure.
                var made = dLblXml(ci, 0, mine[ci], liftedPt, seriesXml.length > 1);
                var existing = new RegExp('<c:dLbl><c:idx val="' + ci + '"\\/>[\\s\\S]*?<\\/c:dLbl>');
                if (existing.test(out)) out = out.replace(existing, made);
                else out = out.replace('<c:dLbls>', '<c:dLbls>' + made);
            });
            return out;
        });

        // HasLeaderLines = False. Without it PowerPoint draws a line from each
        // lifted label down through the stack to the sliver it belongs to, and
        // on a five-bar chart that is five lines straight down the middle.
        bi = -1; gi = -1;
        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            gi++;
            if (!all[gi]) return ser;
            bi++;
            return ser.replace(/<c15:showLeaderLines val="1"\/>/g, '<c15:showLeaderLines val="0"/>');
        });
        this.setXml(chartPart, xml);
        return lifted;
    };

    // ---- pushing pie and doughnut labels clear of the ring -------------------
    // The macro did this through PowerPoint, walking the slices and setting each
    // label's Left and Top. None of that needed the chart to be drawn: a slice's
    // angle follows from the values, and the ring's centre and radius from the
    // plot area. The same arithmetic here lands on the same offsets.
    //
    // A label's position in the file is an offset from where the chart would have
    // put it, as a fraction of the chart's own width and height - so the label's
    // size drops out, since both positions are measured from its centre.
    Deck.prototype.setPieLabelOffsets = function (chartPart, frame, values, distance) {
        var xml = this.xml(chartPart);
        if (xml === null || !frame) return false;
        var lay = /<c:plotArea><c:layout>[\s\S]*?<\/c:layout>/.exec(xml);
        function layVal(name) {
            var m = lay && new RegExp('<c:' + name + ' val="([^"]+)"/>').exec(lay[0]);
            return m ? Number(m[1]) : null;
        }
        var w = layVal('w'), h = layVal('h');
        if (w === null || h === null) return false;
        var hole = Number((/<c:holeSize val="(\d+)"/.exec(xml) || [])[1] || 0);
        var first = Number((/<c:firstSliceAng val="(\d+)"/.exec(xml) || [])[1] || 0);

        var radius = Math.min(frame.cx * w, frame.cy * h) / 2;
        // where the chart puts the label by default: the middle of the ring
        var ringMid = (1 + hole / 100) / 2;
        var push = radius * ((distance || 1.3) - ringMid);

        var nums = values.map(function (v) {
            var n = typeof v === 'number' ? v : parseFloat(String(v));
            return isFinite(n) ? n : 0;
        });
        var total = nums.reduce(function (a, b) { return a + b; }, 0);
        if (!total) return false;

        var angle = -90 + first, off = [];
        nums.forEach(function (v) {
            var slice = v / total * 360, mid = (angle + slice / 2) * Math.PI / 180;
            angle += slice;
            off.push(v === 0 ? { x: 0, y: 0 }
                             : { x: push * Math.cos(mid) / frame.cx, y: push * Math.sin(mid) / frame.cy });
        });

        var changed = 0;
        xml = xml.replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, function (lbl) {
            var idx = Number((/<c:idx val="(\d+)"\/>/.exec(lbl) || [])[1]);
            var o = off[idx];
            if (!o) return lbl;
            var layout = '<c:layout><c:manualLayout><c:x val="' + o.x + '"/><c:y val="' + o.y
                       + '"/></c:manualLayout></c:layout>';
            changed++;
            if (/<c:layout>/.test(lbl)) return lbl.replace(/<c:layout>[\s\S]*?<\/c:layout>/, layout);
            return lbl.replace(/(<c:idx val="\d+"\/>)/, '$1' + layout);
        });
        this.setXml(chartPart, xml);
        return changed > 0;
    };

    // ---- the workbook behind a chart ----------------------------------------
    // "Edit Data" opens the workbook embedded with a chart, and PowerPoint then
    // reads every range the chart names - the series' names, categories and
    // values, and any data labels taken from cells - and redraws from what it
    // finds there, number formats included. So the workbook has to hold, at
    // the cells the chart names, exactly what the chart shows.
    //
    // It used to be written one row per series in the order the fill wrote
    // them, while the chart kept the template's references. Where the fill
    // matched series by name or dropped one, or the chart reads its series
    // down columns, Edit Data read another constituency's revenue under each
    // name, or blanks - and every cell was General, so every label lost its
    // format. Nothing showed until somebody edited a figure.
    //
    // Written now from the chart itself, after the fill has finished with it:
    // each cached value goes to the cell its reference names, with the cached
    // number format. A data-label range is text in the same cells a hidden
    // label series reads as numbers (Excel reads text as 0), so text wins
    // there over a zero; any other two values meeting in one cell is reported.
    function unXml(v) {
        return v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
                .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    function colNum(letters) {
        var n = 0;
        for (var i = 0; i < letters.length; i++) n = n * 26 + letters.charCodeAt(i) - 64;
        return n - 1;
    }
    // "Sheet1!$B$2:$F$2" -> { sheet, cells: [{r, c}, ...] } in reading order.
    function rangeCells(ref) {
        var m = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(ref.trim());
        if (!m) return null;
        var sheet = m[1] ? m[1].replace(/''/g, "'") : m[2];
        var c0 = colNum(m[3]), r0 = Number(m[4]) - 1;
        var c1 = m[5] ? colNum(m[5]) : c0, r1 = m[6] ? Number(m[6]) - 1 : r0;
        var cells = [];
        for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) cells.push({ r: r, c: c });
        return { sheet: sheet, cells: cells };
    }
    function cachePoints(block) {
        var pts = {}, re = /<c:pt idx="(\d+)"[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>/g, m;
        while ((m = re.exec(block))) pts[m[1]] = unXml(m[2]);
        return pts;
    }
    // Every range a chart names, with what it caches: [{ref, text, points, format}].
    function chartRanges(xml) {
        var out = [];
        var sers = xml.match(/<(c|c15):ser>[\s\S]*?<\/\1:ser>/g) || [];
        sers.forEach(function (ser) {
            ['tx', 'cat', 'val', 'xVal', 'yVal', 'bubbleSize'].forEach(function (tag) {
                var b = new RegExp('<c:' + tag + '>([\\s\\S]*?)</c:' + tag + '>').exec(ser);
                if (!b) return;
                var ref = (/<c:f>([^<]*)<\/c:f>/.exec(b[1]) || /<c15:sqref>([^<]*)<\/c15:sqref>/.exec(b[1]) || [])[1];
                if (!ref) return;
                var num = /<c:numCache>([\s\S]*?)<\/c:numCache>/.exec(b[1]);
                var str = /<c:strCache>([\s\S]*?)<\/c:strCache>/.exec(b[1]);
                var cache = num || str;
                if (!cache) return;
                out.push({ ref: unXml(ref), text: !num, points: cachePoints(cache[1]),
                           format: num ? unXml((/<c:formatCode>([^<]*)<\/c:formatCode>/.exec(num[1]) || [])[1] || 'General') : null });
            });
            var dl = /<c15:datalabelsRange>([\s\S]*?)<\/c15:datalabelsRange>/.exec(ser);
            if (dl) {
                var ref = (/<c15:f>([^<]*)<\/c15:f>/.exec(dl[1]) || [])[1];
                var cache = /<c15:dlblRangeCache>([\s\S]*?)<\/c15:dlblRangeCache>/.exec(dl[1]);
                if (ref && cache) out.push({ ref: unXml(ref), text: true, label: true, points: cachePoints(cache[1]), format: null });
            }
        });
        return out;
    }
    // The workbook a chart's ranges describe. Returns { book: {sheet: {cellKey: cell}},
    // conflicts: [...] } - a cell is { t: 'n'|'s', v, z }.
    function workbookFromChart(xml) {
        var book = {}, conflicts = [];
        chartRanges(xml).forEach(function (rg) {
            var where = rangeCells(rg.ref);
            if (!where) { conflicts.push('cannot read the range ' + rg.ref); return; }
            var sheet = book[where.sheet] || (book[where.sheet] = {});
            where.cells.forEach(function (at, k) {
                var p = rg.points[k];
                var key = at.r + ',' + at.c;
                var had = sheet[key];
                var cell;
                if (p === undefined) cell = null;                       // a gap: leave the cell empty
                else if (rg.text) cell = { t: 's', v: p };
                else cell = { t: 'n', v: Number(p), z: rg.format };
                if (!cell) return;
                if (!had) { sheet[key] = cell; return; }
                if (had.t === cell.t && had.v === cell.v) {
                    if (cell.z && cell.z !== 'General') had.z = cell.z;
                    return;
                }
                // Text over a zero (or a zero under text): a label range on a
                // series that is drawn as nothing.
                if (had.t === 's' && cell.t === 'n' && cell.v === 0) return;
                if (had.t === 'n' && had.v === 0 && cell.t === 's') { sheet[key] = cell; return; }
                conflicts.push(where.sheet + '!' + key + ': ' + JSON.stringify(had.v) + ' and ' + JSON.stringify(cell.v));
            });
        });
        return { book: book, conflicts: conflicts };
    }

    // Write one chart's workbook from the chart as it now stands. Returns the
    // list of conflicts (empty when the chart is self-consistent), or null when
    // the chart has no embedded workbook to write.
    Deck.prototype.syncChartWorkbook = function (chartPart, XLSX) {
        var rels = this.xml(chartPart.replace(/charts\/([^/]+)$/, 'charts/_rels/$1.rels'));
        if (!rels) return null;
        var m = /Target="([^"]*embeddings\/[^"]+)"/.exec(rels);
        if (!m) return null;
        var target = 'ppt/' + m[1].replace(/^\.\.\//, '');
        if (!this.files[target]) return null;
        var built = workbookFromChart(this.xml(chartPart));
        var wb = XLSX.utils.book_new();
        var names = Object.keys(built.book);
        if (!names.length) names = ['Sheet1'];
        names.forEach(function (name) {
            var cells = built.book[name] || {}, ws = {}, maxR = 0, maxC = 0;
            Object.keys(cells).forEach(function (key) {
                var rc = key.split(','), r = Number(rc[0]), c = Number(rc[1]);
                var cell = cells[key], out = { t: cell.t, v: cell.v };
                if (cell.t === 'n' && cell.z && cell.z !== 'General') out.z = cell.z;
                ws[XLSX.utils.encode_cell({ r: r, c: c })] = out;
                if (r > maxR) maxR = r;
                if (c > maxC) maxC = c;
            });
            ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
            // Wide enough to read a constituency's name or a dollar figure
            // when somebody opens Edit Data.
            var width = [];
            Object.keys(cells).forEach(function (key) {
                var c = Number(key.split(',')[1]), v = cells[key];
                var len = v.t === 's' ? String(v.v).length : Math.round(Math.abs(v.v)).toLocaleString('en-US').length + 2;
                width[c] = Math.max(width[c] || 10, Math.min(len + 2, 60));
            });
            ws['!cols'] = width.map(function (w) { return { wch: w || 10 }; });
            XLSX.utils.book_append_sheet(wb, ws, name);
        });
        this.files[target] = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
        return built.conflicts;
    };

    // Every chart still on a slide, so a fill can write all the workbooks last,
    // once nothing else will change a chart.
    Deck.prototype.syncChartWorkbooks = function (XLSX) {
        var self = this, done = {}, out = { charts: 0, conflicts: [] };
        this.slideParts().forEach(function (sp) {
            var rels = self.xml('ppt/slides/_rels/' + sp.split('/').pop() + '.rels') || '';
            var re = /Target="\.\.\/charts\/([^"]+\.xml)"/g, m;
            while ((m = re.exec(rels))) {
                var cp = 'ppt/charts/' + m[1];
                if (done[cp]) continue;
                done[cp] = true;
                var c = self.syncChartWorkbook(cp, XLSX);
                if (c === null) continue;
                out.charts++;
                c.forEach(function (x) { out.conflicts.push(cp + ': ' + x); });
            }
        });
        return out;
    };
    Deck._workbookFromChart = workbookFromChart;

    // Which chart part a named chart shape on a slide points at.
    Deck.prototype.chartPartFor = function (slidePart, shapeName) {
        var xml = this.xml(slidePart);
        if (xml === null) return null;
        var sh = findShape(xml, shapeName);
        if (!sh) return null;
        var rid = /r:id="([^"]+)"/.exec(sh.xml);
        if (!rid) return null;
        var rels = this.xml('ppt/slides/_rels/' + slidePart.split('/').pop() + '.rels');
        if (!rels) return null;
        return relTarget(rels, rid[1]);
    };

    // ---- copying a shape between slides -------------------------------------
    // GeneratePPT builds the gift-level chart once and pastes it onto the two
    // slides after it. Pasting in PowerPoint quietly does three things: it copies
    // the shape, it copies every part the shape points at - the chart, its colour
    // and style parts, its embedded workbook - and it rewires the relationships.
    // All three have to happen here too, or the copy shares a chart part with the
    // original and editing one changes both.
    function relsPartFor(part) {
        var i = part.lastIndexOf('/');
        return part.slice(0, i) + '/_rels' + part.slice(i) + '.rels';
    }
    function nextFreeRelId(rels) {
        var m, max = 0, re = /Id="rId(\d+)"/g;
        while ((m = re.exec(rels))) max = Math.max(max, Number(m[1]));
        return 'rId' + (max + 1);
    }
    function addRel(rels, id, type, target) {
        return rels.replace(/<\/Relationships>/,
            '<Relationship Id="' + id + '" Type="' + type + '" Target="' + target + '"/></Relationships>');
    }
    function relEntry(rels, id) {
        var re = /<Relationship\b[^>]*\/>/g, m;
        while ((m = re.exec(rels))) {
            var i = /Id="([^"]+)"/.exec(m[0]);
            if (i && i[1] === id) {
                return { type: (/Type="([^"]+)"/.exec(m[0]) || [])[1],
                         target: (/Target="([^"]+)"/.exec(m[0]) || [])[1],
                         mode: (/TargetMode="([^"]+)"/.exec(m[0]) || [])[1] };
            }
        }
        return null;
    }
    function resolve(fromPart, target) {
        if (/^[a-z]+:\/\//i.test(target)) return null;        // external
        var base = fromPart.slice(0, fromPart.lastIndexOf('/')).split('/');
        target.split('/').forEach(function (seg) {
            if (seg === '..') base.pop();
            else if (seg !== '.') base.push(seg);
        });
        return base.join('/');
    }
    function relativeTo(fromPart, absolute) {
        var a = fromPart.split('/'); a.pop();
        var b = absolute.split('/'), name = b.pop();
        var i = 0;
        while (i < a.length && i < b.length && a[i] === b[i]) i++;
        var up = [];
        for (var k = i; k < a.length; k++) up.push('..');
        return up.concat(b.slice(i)).concat([name]).join('/');
    }

    // Relationship types a copy shares with its original rather than duplicating.
    // These are the design parts - every slide in the deck already points at the
    // same ones, and a second copy of a master is a part nothing reaches.
    var SHARED_REL_TYPES = /relationships\/(slideLayout|slideMaster|notesMaster|handoutMaster|theme|tags|customXml)"/;

    // Copies a part and everything it points at, giving each copy a free name.
    Deck.prototype._clonePart = function (part, seen) {
        seen = seen || {};
        if (seen[part]) return seen[part];
        var dir = part.slice(0, part.lastIndexOf('/') + 1);
        var name = part.slice(part.lastIndexOf('/') + 1);
        var dot = name.lastIndexOf('.');
        var stem = name.slice(0, dot).replace(/\d+$/, ''), ext = name.slice(dot);
        var n = 1, copy;
        do { copy = dir + stem + (n++) + ext; } while (this.files[copy] || this._text[copy]);

        var body = this._text[part] !== undefined ? this._text[part] : this.files[part];
        if (body === undefined) return null;
        if (typeof body === 'string') this._text[copy] = body; else this.files[copy] = body;
        seen[part] = copy;

        // the copy's own relationships, each pointing at its own copy
        var rp = relsPartFor(part), rels = this.xml(rp);
        if (rels !== null) {
            var self = this;
            this.setXml(relsPartFor(copy), rels.replace(/<Relationship\b[^>]*\/>/g, function (one) {
                var t = /Target="([^"]+)"/.exec(one);
                if (!t || /TargetMode="External"/.test(one)) return one;
                var abs = resolve(part, t[1]);
                if (!abs || (!self.files[abs] && self._text[abs] === undefined)) return one;
                // A slide's chart, image or embedded workbook has to be copied -
                // the two slides will hold different numbers. Its layout must
                // NOT be: a layout belongs to a master, the copy would drag a
                // whole second master, its layouts and its theme along with it,
                // and that master is in no sldMasterIdLst, which is exactly the
                // kind of unreachable part PowerPoint offers to repair. Design
                // parts are shared with the original, as PowerPoint shares them
                // when you duplicate a slide by hand.
                if (SHARED_REL_TYPES.test(one)) return one;
                var c = self._clonePart(abs, seen);
                if (!c) return one;
                return one.replace(t[0], 'Target="' + relativeTo(copy, c) + '"');
            }));
        }

        // [Content_Types] declares each part by name, so the copy needs its own
        var ct = this.xml('[Content_Types].xml');
        var ov = new RegExp('<Override[^>]*PartName="/' + part.replace(/[/.]/g, '\\$&') + '"[^>]*/>');
        var m = ov.exec(ct);
        if (m) {
            this.setXml('[Content_Types].xml',
                ct.replace('</Types>', m[0].replace('/' + part, '/' + copy) + '</Types>'));
        }
        return copy;
    };

    // Copy a named shape from one slide onto another, relationships and all.
    Deck.prototype.copyShape = function (fromPart, toPart, shapeName) {
        var fromXml = this.xml(fromPart), toXml = this.xml(toPart);
        if (fromXml === null || toXml === null) return false;
        var sh = findShape(fromXml, shapeName);
        if (!sh) return false;

        var fromRels = this.xml(relsPartFor(fromPart));
        var toRelsPart = relsPartFor(toPart);
        var toRels = this.xml(toRelsPart);
        if (toRels === null) return false;

        var self = this, body = sh.xml, failed = false;
        body = body.replace(/r:(id|embed|link)="([^"]+)"/g, function (whole, attr, id) {
            var e = fromRels === null ? null : relEntry(fromRels, id);
            if (!e) { failed = true; return whole; }
            var target = e.target;
            if (e.mode !== 'External') {
                var abs = resolve(fromPart, target);
                var copy = abs && self._clonePart(abs);
                if (!copy) { failed = true; return whole; }
                target = relativeTo(toPart, copy);
            }
            var nid = nextFreeRelId(toRels);
            toRels = addRel(toRels, nid, e.type, target);
            return 'r:' + attr + '="' + nid + '"';
        });
        if (failed) return false;

        // shape ids are unique per slide
        var used = {}, m, re = /<p:cNvPr[^>]*id="(\d+)"/g;
        while ((m = re.exec(toXml))) used[m[1]] = true;
        var next = 2;
        body = body.replace(/(<p:cNvPr[^>]*\bid=")(\d+)(")/g, function (w, a, id, b) {
            while (used[String(next)]) next++;
            used[String(next)] = true;
            return a + (next++) + b;
        });

        this.setXml(toRelsPart, toRels);
        this.setXml(toPart, toXml.replace(/<\/p:spTree>/, body + '</p:spTree>'));
        return true;
    };

    Deck.prototype.shapeNames = function (part) {
        var xml = this.xml(part) || '', out = [], m;
        var re = /<p:cNvPr[^>]*name="([^"]*)"/g;
        while ((m = re.exec(xml))) out.push(m[1]);
        return out;
    };

    // Move and resize in one go. moveShape sets a corner; the board giving
    // slide also has to shrink its figures, because a board of forty will not
    // fit the card at the size a board of eighteen sits at.
    Deck.prototype.setShapeBox = function (slidePart, shapeName, box) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var body = sh.xml;
        if (box.x !== undefined && box.y !== undefined) {
            body = body.replace(/<a:off x="-?\d+" y="-?\d+"\/>/,
                '<a:off x="' + Math.round(box.x) + '" y="' + Math.round(box.y) + '"/>');
        }
        if (box.cx !== undefined && box.cy !== undefined) {
            body = body.replace(/<a:ext cx="\d+" cy="\d+"\/>/,
                '<a:ext cx="' + Math.round(box.cx) + '" cy="' + Math.round(box.cy) + '"/>');
        }
        if (body === sh.xml) return false;
        this.setXml(slidePart, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // ---- recolouring a shape ------------------------------------------------
    // The donor journey paints a hundred little figures per slide, two shapes
    // each, in the colour of the status that slide's year puts them in - or no
    // fill at all and a grey outline, for the ones who lapsed.
    //
    // Only the shape's own fill and outline change; its geometry, position and
    // everything else stay as the template has them. Order inside <p:spPr> is
    // fixed by the schema - transform, geometry, fill, line - so the fill goes
    // after the geometry and the line after the fill, and an existing one of
    // either is taken out first rather than left to sit alongside the new one.
    //
    //   fill   "RRGGBB" for a solid fill, or null for none
    //   line   { color: "RRGGBB", widthPt: 0.75 }, or null for no outline
    Deck.prototype.setShapeFill = function (part, shapeName, fill, line) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;

        var sp = /<p:spPr\b[^>]*>[\s\S]*?<\/p:spPr>/.exec(sh.xml);
        if (!sp) return false;
        var body = sp[0];

        // The outline carries a fill of its own, so it comes out first and the
        // fills are stripped from what is left.
        //
        // The element name is captured, because the backreference that closes
        // it has to refer to something: with a non-capturing group here, \1
        // matched nothing, the closing-tag branch never fired, and only the
        // self-closing <a:noFill/> was ever removed. A shape repainted from a
        // solid colour kept its old <a:solidFill> sitting after the new one,
        // so every figure drew in whatever it had been before - which on the
        // board slide meant ten solid people under the words "8 of 10".
        body = body.replace(/<a:ln\b[^>]*(?:\/>|>[\s\S]*?<\/a:ln>)/, '');
        body = body.replace(/<a:(solidFill|noFill|gradFill|pattFill|blipFill|grpFill)\b[^>]*(?:\/>|>[\s\S]*?<\/a:\1>)/g, '');

        var fillXml = fill ? '<a:solidFill><a:srgbClr val="' + fill + '"/></a:solidFill>'
                           : '<a:noFill/>';
        var lineXml = line
            ? '<a:ln w="' + Math.round((line.widthPt || 1) * 12700) + '"><a:solidFill>'
              + '<a:srgbClr val="' + line.color + '"/></a:solidFill></a:ln>'
            : '<a:ln><a:noFill/></a:ln>';

        // After the geometry, which is where a fill belongs. A shape with no
        // geometry element is not one of ours, so the fill goes at the end of
        // spPr rather than guessing.
        var geom = /<a:(?:prstGeom|custGeom)\b[^>]*(?:\/>|>[\s\S]*?<\/a:(?:prstGeom|custGeom)>)/.exec(body);
        if (geom) {
            body = body.replace(geom[0], geom[0] + fillXml + lineXml);
        } else {
            body = body.replace(/<\/p:spPr>/, fillXml + lineXml + '</p:spPr>');
        }

        this.setXml(part, xml.slice(0, sh.start)
            + sh.xml.replace(sp[0], body) + xml.slice(sh.end));
        return true;
    };

    // ---- tables -------------------------------------------------------------
    // Analytics 2.0 restates the constituency chart as a table, which is the
    // first table anything here has had to write.
    //
    // Only the text changes: the table keeps its rows, its columns, its rules
    // and every cell's formatting. A cell holding a value has one run, and its
    // text is replaced in place. A cell the designer left empty has no run at
    // all - just an <a:endParaRPr> carrying the formatting a run would have
    // had - so writing into one means building the run from that.
    //
    // rows is an array of arrays of strings, addressed [row][column] from the
    // top left including the header row. A cell left undefined is not touched,
    // which is how the first column's labels stay as the template has them.
    Deck.prototype.setTableText = function (slidePart, shapeName, rows) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var tbl = /<a:tbl>[\s\S]*<\/a:tbl>/.exec(sh.xml);
        if (!tbl) return false;

        var written = 0;
        var body = tbl[0], r = -1;
        body = body.replace(/<a:tr\b[\s\S]*?<\/a:tr>/g, function (tr) {
            r++;
            if (!rows[r]) return tr;
            var c = -1;
            return tr.replace(/<a:tc\b[\s\S]*?<\/a:tc>/g, function (tc) {
                c++;
                var want = rows[r][c];
                if (want === undefined || want === null) return tc;
                want = String(want);

                var run = /<a:r>[\s\S]*?<\/a:r>/.exec(tc);
                if (run) {
                    var t = /<a:t>([\s\S]*?)<\/a:t>/.exec(run[0]);
                    if (!t) return tc;
                    // Numbers in this table are centred with a trailing space,
                    // which is the designer's spacing and not ours to drop.
                    var tail = /\s+$/.exec(t[1]);
                    var next = want === '' ? '' : want + (tail ? tail[0] : '');
                    written++;
                    return tc.replace(run[0],
                        run[0].replace(t[0], '<a:t>' + xmlEsc(next) + '</a:t>'));
                }
                if (want === '') return tc;
                // Empty cell: the run properties are sitting in endParaRPr.
                //
                // Matched as either a self-closing tag or a properly closed
                // pair, never as "anything up to the next />". endParaRPr
                // carries children - a fill, an effect list, a typeface - and
                // the first of those is itself self-closing, so a lazy match
                // stopped inside the element and the <a:rPr> built from it was
                // never closed. The cell then held unbalanced XML and
                // PowerPoint called the file damaged.
                var end = /<a:endParaRPr\b[^>]*\/>|<a:endParaRPr\b[^>]*>[\s\S]*?<\/a:endParaRPr>/.exec(tc);
                var rPr = end
                    ? end[0].replace(/^<a:endParaRPr/, '<a:rPr').replace(/<\/a:endParaRPr>$/, '</a:rPr>')
                    : '<a:rPr lang="en-US"/>';
                written++;
                var runXml = '<a:r>' + rPr + '<a:t>' + xmlEsc(want) + '</a:t></a:r>';
                // endParaRPr has to stay the last thing in its paragraph, so
                // the run goes in front of it rather than at the end.
                return end ? tc.replace(end[0], runXml + end[0])
                           : tc.replace(/<\/a:p>/, runXml + '</a:p>');
            });
        });
        if (!written) return false;
        this.setXml(slidePart, xml.slice(0, sh.start)
            + sh.xml.replace(tbl[0], body) + xml.slice(sh.end));
        return true;
    };

    // ---- editing the template itself ---------------------------------------
    // Everything above edits a copy of the deck on its way to a client. These
    // three edit the template, for the one-off surgery a redesigned deck needs:
    // a name used twice is a name the fill map cannot reach, and PowerPoint
    // hands them out freely when shapes are copied, grouped or duplicated.
    //
    // All of it is name-based rather than positional, so a later revision of
    // the deck either finds the same shape or fails loudly, instead of
    // silently renaming whatever now sits in that slot.

    // Every shape carrying this name, in document order.
    Deck.prototype.findShapes = function (part, name) {
        var xml = this.xml(part);
        if (xml === null) return [];
        var esc = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        var re = new RegExp('<p:(' + SHAPE_TAGS.join('|') + ')\\b', 'g'), m, out = [];
        while ((m = re.exec(xml))) {
            var end = shapeEnd(xml, m[1], m.index);
            if (end >= 0) {
                var body = xml.slice(m.index, end);
                var nm = /<p:cNvPr[^>]*name="([^"]*)"/.exec(body);
                if (nm && (nm[1] === esc || nm[1] === name)) {
                    out.push({ start: m.index, end: end, xml: body });
                }
            }
            re.lastIndex = m.index + 1;
        }
        return out;
    };

    // The name of the innermost group a shape sits in, or null if it sits
    // loose on the slide.
    //
    // It matters for moving one. A child of a group carries its position in
    // the group's own child coordinate space - <a:chOff>/<a:chExt> on the
    // parent map that space onto the slide - so writing slide coordinates into
    // a child's <a:off> puts it somewhere else entirely. The group's own
    // <a:off> IS in slide coordinates, so moving the group is the honest way
    // to move what is in it.
    Deck.prototype.groupContaining = function (part, shapeName) {
        var xml = this.xml(part);
        if (xml === null) return null;
        var sh = this.findShapes(part, shapeName)[0];
        if (!sh) return null;
        var found = null;
        var re = /<p:grpSp\b/g, m;
        while ((m = re.exec(xml))) {
            var end = shapeEnd(xml, 'grpSp', m.index);
            if (end < 0 || m.index > sh.start || end < sh.end) continue;
            // Innermost wins: a later start that still contains the shape is
            // nested deeper than one before it.
            var nm = /<p:cNvPr[^>]*name="([^"]*)"/.exec(xml.slice(m.index, end));
            if (nm) found = nm[1];
        }
        return found;
    };

    // The text of one shape, joined across runs. For asserting that the shape
    // about to be renamed is the one meant.
    Deck.prototype.shapeText = function (part, name, occurrence) {
        var all = this.findShapes(part, name);
        var sh = all[occurrence || 0];
        if (!sh) return null;
        return (sh.xml.match(/<a:t>[^<]*<\/a:t>/g) || [])
            .map(function (t) { return t.replace(/<\/?a:t>/g, ''); }).join('');
    };

    // Rename the nth shape of this name. Only the <p:cNvPr name> is touched -
    // not the id, not the text, not the geometry.
    Deck.prototype.renameShapeAt = function (part, name, occurrence, newName) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = this.findShapes(part, name)[occurrence || 0];
        if (!sh) return false;
        var esc = function (s) {
            return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;');
        };
        var body = sh.xml.replace(/(<p:cNvPr[^>]*\bname=")[^"]*(")/,
                                  '$1' + esc(newName) + '$2');
        if (body === sh.xml) return false;
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // The <p:cSld name> PowerPoint shows in the outline, which the donor
    // journey's own VBA uses to find its slides by name rather than position.
    Deck.prototype.setSlideName = function (part, name) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var esc = name.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        if (/<p:cSld[^>]*\bname="/.test(xml)) {
            this.setXml(part, xml.replace(/(<p:cSld[^>]*\bname=")[^"]*(")/, '$1' + esc + '$2'));
        } else {
            this.setXml(part, xml.replace(/<p:cSld(\s|>)/, '<p:cSld name="' + esc + '"$1'));
        }
        return true;
    };

    // Duplicate a slide, inserting the copy straight after it. Returns the new
    // slide's 1-based position, or 0 on failure. _clonePart already copies the
    // charts, images and notes the slide points at and declares the copies in
    // [Content_Types]; what is left is the two places a slide is registered -
    // the presentation's relationships and its ordered slide list.
    Deck.prototype.cloneSlideAfter = function (oneBased) {
        var parts = this.slideParts();
        var src = parts[oneBased - 1];
        if (!src) return 0;

        var copy = this._clonePart(src);
        if (!copy) return 0;

        var presRelsPart = this._has('ppt/_rels/presentation.xml.rels')
            ? 'ppt/_rels/presentation.xml.rels' : 'ppt/presentation.xml.rels';
        var presRels = this.xml(presRelsPart);
        var pres = this.xml('ppt/presentation.xml');
        if (presRels === null || pres === null) return 0;

        var rid = nextFreeRelId(presRels);
        this.setXml(presRelsPart, addRel(presRels, rid,
            'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
            'slides/' + copy.split('/').pop()));

        // sldId values are their own id space, distinct from relationship ids,
        // and PowerPoint requires them to be 256 or greater.
        var used = [], m, re = /<p:sldId[^>]*\bid="(\d+)"/g;
        while ((m = re.exec(pres))) used.push(Number(m[1]));
        var id = Math.max.apply(null, used.concat([255])) + 1;

        // Insert after the source slide's own entry, so the copy lands next to
        // it rather than at the end of the deck.
        var srcName = src.split('/').pop();
        var srcRel = new RegExp('<Relationship[^>]*Target="(?:\\./)?slides/' + srcName + '"[^>]*/>')
            .exec(presRels);
        if (!srcRel) return 0;
        var srcRid = /Id="([^"]+)"/.exec(srcRel[0])[1];
        var entry = new RegExp('<p:sldId[^>]*r:id="' + srcRid + '"[^>]*/>').exec(pres);
        if (!entry) return 0;
        var added = '<p:sldId id="' + id + '" r:id="' + rid + '"/>';
        this.setXml('ppt/presentation.xml',
            pres.slice(0, entry.index + entry[0].length) + added
            + pres.slice(entry.index + entry[0].length));

        // docProps/app.xml keeps its own slide count and title list, and
        // PowerPoint offers to repair a deck whose count disagrees with the
        // slides actually present. The copy takes the source's title.
        this._noteSlideInserted(oneBased);
        return oneBased + 1;
    };

    // Insert a title for a slide duplicated from the one at `fromOneBased`.
    Deck.prototype._noteSlideInserted = function (fromOneBased) {
        var app = this.xml('docProps/app.xml');
        if (app === null) return false;
        var now = this.slideParts().length;

        app = app.replace(/<Slides>\d+<\/Slides>/, '<Slides>' + now + '</Slides>');
        app = app.replace(/(<vt:lpstr>Slide Titles<\/vt:lpstr><\/vt:variant><vt:variant><vt:i4>)\d+(<\/vt:i4>)/,
            '$1' + now + '$2');

        var vec = /<TitlesOfParts><vt:vector size="(\d+)" baseType="lpstr">([\s\S]*?)<\/vt:vector><\/TitlesOfParts>/.exec(app);
        if (!vec) { this.setXml('docProps/app.xml', app); return false; }
        var items = vec[2].match(/<vt:lpstr>[\s\S]*?<\/vt:lpstr>/g) || [];
        // The vector is fonts, then themes, then one title per slide in order.
        var titles = items.slice(items.length - (now - 1));
        var head = items.slice(0, items.length - (now - 1));
        var src = titles[fromOneBased - 1];
        if (src === undefined) { this.setXml('docProps/app.xml', app); return false; }
        var all = head.concat(titles.slice(0, fromOneBased), [src], titles.slice(fromOneBased));
        this.setXml('docProps/app.xml', app.replace(vec[0],
            '<TitlesOfParts><vt:vector size="' + all.length + '" baseType="lpstr">'
            + all.join('') + '</vt:vector></TitlesOfParts>'));
        return true;
    };

    // ---- images ------------------------------------------------------------
    // Width and height of a PNG or JPEG, needed to keep the aspect ratio when a
    // map or logo replaces a placeholder of a different shape.
    function imageSize(bytes) {
        var b = bytes;
        if (b[0] === 0x89 && b[1] === 0x50) {                    // PNG: IHDR
            var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
            return { w: dv.getUint32(16), h: dv.getUint32(20) };
        }
        if (b[0] === 0xFF && b[1] === 0xD8) {                    // JPEG: first SOFn
            var i = 2;
            while (i < b.length) {
                if (b[i] !== 0xFF) { i++; continue; }
                var mk = b[i + 1];
                if (mk >= 0xC0 && mk <= 0xCF && mk !== 0xC4 && mk !== 0xC8 && mk !== 0xCC) {
                    return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
                }
                i += 2 + ((b[i + 2] << 8) | b[i + 3]);
            }
        }
        return null;
    }

    // Swap the picture behind a named shape. Position and height are kept and the
    // width is recomputed from the new image, which is what ReplaceImage did by
    // locking the aspect ratio and then restoring the original height.
    Deck.prototype.replaceImage = function (slidePart, shapeName, bytes, ext) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        ext = (ext || 'png').toLowerCase();
        var relPart = 'ppt/slides/_rels/' + slidePart.split('/').pop() + '.rels';
        var rels = this.xml(relPart);
        if (rels === null) return false;

        var embed = /<a:blip[^>]*\br:embed="([^"]+)"/.exec(sh.xml);
        var media = embed ? relTarget(rels, embed[1]) : null;
        var body = sh.xml;

        // Reuse the existing part only when it is the same kind of image. The
        // Alford logo placeholder is an SVG with no r:embed at all - the picture
        // hangs off an svgBlip extension - so a PNG cannot simply overwrite it
        // without the package still calling the bytes an SVG.
        if (media && media.toLowerCase().slice(-ext.length - 1) === '.' + ext) {
            this.files[media] = bytes;
        } else {
            var n = 1;
            while (this.files['ppt/media/mapper' + n + '.' + ext]) n++;
            var part = 'ppt/media/mapper' + n + '.' + ext;
            this.files[part] = bytes;

            var rid = 'rIdMapper' + n;
            this.setXml(relPart, rels.replace(/<\/Relationships>/,
                '<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/'
                + 'officeDocument/2006/relationships/image" Target="../media/'
                + part.split('/').pop() + '"/></Relationships>'));

            // the package has to know what a .png is
            var ct = this.xml('[Content_Types].xml');
            if (ct.indexOf('Extension="' + ext + '"') < 0) {
                var type = ext === 'png' ? 'image/png'
                         : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/' + ext;
                this.setXml('[Content_Types].xml', ct.replace(/<Types([^>]*)>/,
                    '<Types$1><Default Extension="' + ext + '" ContentType="' + type + '"/>'));
            }

            // point the blip at the new part and drop the SVG alternative, which
            // would otherwise still be preferred by PowerPoint
            body = body.replace(/<a:blip\b([^>]*)(\/>|>)/, function (m0, attrs, close) {
                attrs = attrs.replace(/\s*r:embed="[^"]*"/, '');
                return '<a:blip' + attrs + ' r:embed="' + rid + '"' + close;
            });
            body = body.replace(/<a:ext uri="\{96DAC541-7B7A-43D3-8B79-37D633B846F1\}">[\s\S]*?<\/a:ext>/g, '');
        }

        // Keep top-left and height; width follows the new image's proportions,
        // which is what ReplaceImage did by locking the aspect ratio and then
        // restoring the original height.
        var size = imageSize(bytes);
        var e = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(body);
        if (size && size.h && e) {
            var cy = parseInt(e[2], 10);
            var cx = Math.round(cy * (size.w / size.h));
            body = body.replace(/<a:ext cx="\d+" cy="\d+"\/>/, '<a:ext cx="' + cx + '" cy="' + cy + '"/>');
        }
        this.setXml(slidePart, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // ReplaceImage deletes the shape outright when the file is missing, which is
    // how a deck with no maps still comes out clean.
    // ---- geometry -----------------------------------------------------------
    // Positions are in EMU, as the file stores them. The macro read and wrote
    // them in points through PowerPoint; the numbers here are the same numbers.
    Deck.prototype.shapeBox = function (slidePart, shapeName) {
        var xml = this.xml(slidePart);
        if (xml === null) return null;
        var sh = findShape(xml, shapeName);
        if (!sh) return null;
        var off = /<a:off x="(-?\d+)" y="(-?\d+)"\/>/.exec(sh.xml);
        var ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(sh.xml);
        if (!off || !ext) return null;
        return { x: Number(off[1]), y: Number(off[2]), cx: Number(ext[1]), cy: Number(ext[2]) };
    };
    Deck.prototype.moveShape = function (slidePart, shapeName, x, y) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var done = false;
        var body = sh.xml.replace(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/, function (w, ox, oy) {
            done = true;
            return '<a:off x="' + Math.round(x === null || x === undefined ? Number(ox) : x)
                 + '" y="' + Math.round(y === null || y === undefined ? Number(oy) : y) + '"/>';
        });
        if (!done) return false;
        this.setXml(slidePart, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Visible = False in the macro, hidden="1" in the file. The shape stays, so
    // the slide can be reasoned about later and the change is reversible by hand.
    Deck.prototype.hideShape = function (slidePart, shapeName) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var body = sh.xml.replace(/<p:cNvPr\b([^>]*?)(\/?)>/, function (w, attrs, selfClose) {
            if (/\bhidden="/.test(attrs)) return w;
            return '<p:cNvPr' + attrs + ' hidden="1"' + selfClose + '>';
        });
        this.setXml(slidePart, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    Deck.prototype.removeShape = function (slidePart, shapeName) {
        var xml = this.xml(slidePart);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        this.setXml(slidePart, xml.slice(0, sh.start) + xml.slice(sh.end));
        return true;
    };

    // ---- slides --------------------------------------------------------------
    // Removing a slide means more than deleting its part: the presentation lists
    // it, a relationship points at it, and [Content_Types] declares it. Leave any
    // of those and PowerPoint reports the file as damaged.
    Deck.prototype.deleteSlides = function (oneBasedNumbers) {
        var self = this;
        var parts = this.slideParts();
        var doomed = oneBasedNumbers.slice().sort(function (a, b) { return b - a; })
            .map(function (n) { return parts[n - 1]; })
            .filter(Boolean);
        if (!doomed.length) return 0;

        var pres = this.xml('ppt/presentation.xml');
        var presRels = this.xml('ppt/presentation.xml.rels')
                    || this.xml('ppt/_rels/presentation.xml.rels');
        var presRelsPart = this.files['ppt/_rels/presentation.xml.rels']
            ? 'ppt/_rels/presentation.xml.rels' : 'ppt/presentation.xml.rels';
        var ct = this.xml('[Content_Types].xml');

        doomed.forEach(function (part) {
            var name = part.split('/').pop();
            var rel = new RegExp('<Relationship[^>]*Target="(?:\\./)?slides/' + name + '"[^>]*/>');
            var m = rel.exec(presRels);
            if (m) {
                var rid = /Id="([^"]+)"/.exec(m[0])[1];
                presRels = presRels.replace(m[0], '');
                pres = pres.replace(new RegExp('<p:sldId[^>]*r:id="' + rid + '"[^>]*/>'), '');
            }
            // the slide's own relationships name the parts only it used
            var ownRels = self.xml('ppt/slides/_rels/' + name + '.rels') || '';
            var targets = [];
            var rx = /Target="([^"]+)"/g, t;
            while ((t = rx.exec(ownRels))) targets.push('ppt/' + t[1].replace(/^\.\.\//, ''));
            self.removePart(part);
            self.removePart('ppt/slides/_rels/' + name + '.rels');
            ct = ct.replace(new RegExp('<Override[^>]*PartName="/' + part.replace(/\//g, '\\/') + '"[^>]*/>'), '');

            // charts and notes pages reachable from nowhere else go too, so the
            // file does not carry slides' worth of orphaned XML
            targets.forEach(function (tp) {
                if (!/\/(charts|notesSlides)\//.test(tp)) return;
                var stillUsed = self.slideParts().some(function (sp) {
                    var r = self.xml('ppt/slides/_rels/' + sp.split('/').pop() + '.rels') || '';
                    return r.indexOf(tp.replace('ppt/', '../')) >= 0;
                });
                if (stillUsed) return;
                self.removePart(tp);
                var base = tp.split('/').pop();
                self.removePart(tp.replace(base, '_rels/' + base + '.rels'));
                ct = ct.replace(new RegExp('<Override[^>]*PartName="/' + tp.replace(/\//g, '\\/') + '"[^>]*/>'), '');
            });
        });

        this.setXml('ppt/presentation.xml', pres);
        this.setXml(presRelsPart, presRels);
        this.setXml('[Content_Types].xml', ct);
        this.describeSlides(oneBasedNumbers);
        return doomed.length;
    };

    // PowerPoint keeps a slide count and a list of slide titles in
    // docProps/app.xml, separately from the slides themselves, so a deck with
    // slides removed still claims to have them all - ours said 26 when it had
    // 16. The delivered decks always agree with themselves, and PowerPoint
    // offers to repair a deck that does not.
    Deck.prototype.describeSlides = function (removedOneBased) {
        var app = this.xml('docProps/app.xml');
        if (app === null) return false;
        var left = this.slideParts().length;

        app = app.replace(/<Slides>\d+<\/Slides>/, '<Slides>' + left + '</Slides>');
        app = app.replace(/(<vt:lpstr>Slide Titles<\/vt:lpstr><\/vt:variant><vt:variant><vt:i4>)\d+(<\/vt:i4>)/,
            '$1' + left + '$2');

        // The vector lists the fonts, then the themes, then one title per slide
        // in slide order, so the titles to drop are at the removed positions
        // counted from the end of that run.
        var vec = /<TitlesOfParts><vt:vector size="(\d+)" baseType="lpstr">([\s\S]*?)<\/vt:vector><\/TitlesOfParts>/.exec(app);
        if (!vec) return false;
        var items = vec[2].match(/<vt:lpstr>[\s\S]*?<\/vt:lpstr>/g) || [];
        var before = removedOneBased.length + left;        // slide titles present
        var head = items.slice(0, items.length - before);  // fonts and themes
        var titles = items.slice(items.length - before);
        var drop = {};
        removedOneBased.forEach(function (n) { drop[n - 1] = true; });
        var kept = titles.filter(function (_, i) { return !drop[i]; });
        var all = head.concat(kept);
        this.setXml('docProps/app.xml', app.replace(vec[0],
            '<TitlesOfParts><vt:vector size="' + all.length + '" baseType="lpstr">'
            + all.join('') + '</vt:vector></TitlesOfParts>'));
        return true;
    };

    // Office refuses a package that points at parts which are not there;
    // LibreOffice opens it regardless, which is why this went unnoticed through
    // a dozen rendered comparisons. Run before every save rather than trusted to
    // each edit remembering to clean up after itself.
    Deck.prototype.tidyPackage = function () {
        var self = this;
        var all = {};
        Object.keys(this.files).forEach(function (p) { all[p] = true; });
        Object.keys(this._text).forEach(function (p) { all[p] = true; });
        var fixed = 0;

        Object.keys(all).forEach(function (p) {
            if (!/(^|\/)_rels\/[^/]*\.rels$/.test(p)) return;
            var owner = p.replace(/_rels\//, '').replace(/\.rels$/, '');
            // _rels/.rels belongs to the package itself, which is not a part.
            // Its targets resolve from the root, and a part at the root has no
            // directory: splitting '' gives [''], which puts a leading slash on
            // everything and makes every target look missing.
            var isRoot = p === '_rels/.rels';
            if (!isRoot && !all[owner]) { self.removePart(p); fixed++; return; }
            var rels = self.xml(p), before = rels;
            rels = rels.replace(/<Relationship\b[^>]*\/>/g, function (one) {
                if (/TargetMode="External"/.test(one)) return one;
                var t = /Target="([^"]+)"/.exec(one);
                if (!t) return one;
                var i = owner.lastIndexOf('/');
                var dir = isRoot ? [] : (i < 0 ? [] : owner.slice(0, i).split('/'));
                t[1].replace(/^\//, '').split('/').forEach(function (seg) {
                    if (seg === '..') dir.pop();
                    else if (seg !== '.') dir.push(seg);
                });
                return all[dir.join('/')] ? one : '';
            });
            if (rels !== before) { self.setXml(p, rels); fixed++; }
        });

        var ct = this.xml('[Content_Types].xml');
        if (ct) {
            var tidy = ct.replace(/<Override\b[^>]*\/>/g, function (one) {
                var n = /PartName="([^"]+)"/.exec(one);
                return (n && !all[n[1].replace(/^\//, '')]) ? '' : one;
            });
            if (tidy !== ct) { this.setXml('[Content_Types].xml', tidy); fixed++; }
        }
        return fixed;
    };

    // Parts nothing can reach any more. Deleting a slide takes its chart with
    // it, but the chart's colour and style parts and its embedded workbook are
    // reached only through that chart, so they stay behind - 34 of them on a
    // deck with ten slides removed. The delivered decks carry none.
    Deck.prototype.collectGarbage = function () {
        var self = this, live = {}, all = {};
        Object.keys(this.files).forEach(function (p) { all[p] = true; });
        Object.keys(this._text).forEach(function (p) { all[p] = true; });

        function relsPartFor(part) {
            var i = part.lastIndexOf('/');
            return i < 0 ? '_rels/' + part + '.rels'
                         : part.slice(0, i) + '/_rels' + part.slice(i) + '.rels';
        }
        function walk(part) {
            if (live[part]) return;
            live[part] = true;
            var rp = relsPartFor(part);
            if (!all[rp]) return;
            live[rp] = true;
            var rels = self.xml(rp) || '', m, re = /<Relationship\b[^>]*\/>/g;
            while ((m = re.exec(rels))) {
                if (/TargetMode="External"/.test(m[0])) continue;
                var t = /Target="([^"]+)"/.exec(m[0]);
                if (!t) continue;
                var i = part.lastIndexOf('/');
                var dir = i < 0 ? [] : part.slice(0, i).split('/');
                t[1].replace(/^\//, '').split('/').forEach(function (seg) {
                    if (seg === '..') dir.pop();
                    else if (seg !== '.') dir.push(seg);
                });
                var abs = dir.join('/');
                if (all[abs]) walk(abs);
            }
        }
        live['[Content_Types].xml'] = true;
        live['_rels/.rels'] = true;
        var root = this.xml('_rels/.rels') || '', m, re = /Target="([^"]+)"/g;
        while ((m = re.exec(root))) {
            var p = m[1].replace(/^\//, '');
            if (all[p]) walk(p);
        }

        var dropped = [];
        Object.keys(all).forEach(function (p) {
            if (live[p]) return;
            dropped.push(p);
            self.removePart(p);
        });
        if (dropped.length) {
            var ct = this.xml('[Content_Types].xml');
            dropped.forEach(function (p) {
                ct = ct.replace(new RegExp('<Override[^>]*PartName="/'
                    + p.replace(/[/.]/g, '\\$&') + '"[^>]*/>'), '');
            });
            this.setXml('[Content_Types].xml', ct);
        }
        return dropped.length;
    };

    Deck.prototype.save = function () {
        this.tidyPackage();
        this.collectGarbage();
        var files = {};
        for (var k in this.files) files[k] = this.files[k];
        for (var p in this._text) files[p] = enc.encode(this._text[p]);
        // level 6 keeps the file close to what PowerPoint itself writes
        return fflate.zipSync(files, { level: 6 });
    };

    return { Deck: Deck, _findShape: findShape };
}));
