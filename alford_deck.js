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

    Deck.prototype.slideParts = function () {
        return Object.keys(this.files)
            .filter(function (n) { return /^ppt\/slides\/slide\d+\.xml$/.test(n); })
            .sort(function (a, b) {
                return parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10);
            });
    };

    // A shape's XML, located by the name on its cNvPr. Returns [start, end) into
    // the slide's XML so edits can be spliced back in place.
    function findShape(xml, name) {
        var esc = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        var re = /<p:(sp|graphicFrame|pic)\b[\s\S]*?<\/p:\1>/g, m;
        while ((m = re.exec(xml))) {
            var nm = /<p:cNvPr[^>]*name="([^"]*)"/.exec(m[0]);
            if (nm && (nm[1] === esc || nm[1] === name)) return { start: m.index, end: m.index + m[0].length, xml: m[0] };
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
                return '<a:p>' + inner + '<a:r>' + props + '<a:t>' + escapeText(text) + '</a:t></a:r></a:p>';
            });
            if (body === sh.xml) return false;   // no paragraph either
        }
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Substitute a token inside a sentence, e.g. "Net gain from AAA donors" where
    // the sentence itself is part of the design. Runs are joined for the match so
    // a token split across runs is still found, then written back into the first.
    Deck.prototype.replaceToken = function (part, shapeName, token, value) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var runs = sh.xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || [];
        var joined = runs.map(function (r) { return r.slice(5, -6); }).join('');
        if (joined.indexOf(token) < 0) return false;
        var replaced = joined.split(token).join(escapeText(value));
        var first = true;
        var body = sh.xml.replace(/<a:t>[\s\S]*?<\/a:t>/g, function () {
            if (first) { first = false; return '<a:t>' + replaced + '</a:t>'; }
            return '<a:t></a:t>';
        });
        this.setXml(part, xml.slice(0, sh.start) + body + xml.slice(sh.end));
        return true;
    };

    // Colour every run in a shape, for the up/down figures the deck shows in
    // green or red.
    Deck.prototype.setColor = function (part, shapeName, rrggbb) {
        var xml = this.xml(part);
        if (xml === null) return false;
        var sh = findShape(xml, shapeName);
        if (!sh) return false;
        var body = sh.xml.replace(/<a:rPr\b([^>]*?)(\/>|>)/g, function (m0, attrs, close) {
            var open = '<a:rPr' + attrs + '>';
            var fill = '<a:solidFill><a:srgbClr val="' + rrggbb + '"/></a:solidFill>';
            return close === '/>' ? open + fill + '</a:rPr>' : open + fill;
        });
        // A run that already carried a solidFill now has two; the first wins in
        // the schema, so drop any that followed ours.
        body = body.replace(/(<a:solidFill><a:srgbClr val="[0-9A-Fa-f]{6}"\/><\/a:solidFill>)(<a:solidFill>[\s\S]*?<\/a:solidFill>)/g, '$1');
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
    // "Sheet1!$B$2:$K$2" -> {sheet, col, row}; the end column is recomputed from
    // how many points there now are, which is what SetSourceData used to do.
    function parseRef(f) {
        var m = /^(.*)!\$([A-Z]+)\$(\d+):\$[A-Z]+\$\d+$/.exec(f || '');
        return m ? { sheet: m[1], col: m[2], row: m[3] } : null;
    }
    function rangeFor(ref, count) {
        var startN = 0, c = ref.col;
        for (var i = 0; i < c.length; i++) startN = startN * 26 + (c.charCodeAt(i) - 64);
        return ref.sheet + '!$' + ref.col + '$' + ref.row + ':$' + colLetter(startN + count - 1) + '$' + ref.row;
    }
    function ptsXml(values, numeric) {
        var out = '<c:ptCount val="' + values.length + '"/>';
        for (var i = 0; i < values.length; i++) {
            var v = values[i];
            if (numeric && (v === null || v === undefined || v === '')) continue;
            out += '<c:pt idx="' + i + '"><c:v>' + xmlEsc(v) + '</c:v></c:pt>';
        }
        return out;
    }

    // data = { categories: [...], series: [{ name?, values: [...] }, ...] }
    Deck.prototype.setChartData = function (chartPart, data) {
        var xml = this.xml(chartPart);
        if (xml === null) return false;
        var cats = data.categories || [], series = data.series || [], si = -1;
        var changed = 0;
        xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, function (ser) {
            si++;
            var spec = series[si];
            if (!spec) return ser;
            var out = ser;

            // series name, where the template gives one
            if (spec.name !== undefined) {
                out = out.replace(/(<c:tx>[\s\S]*?<c:strCache>)[\s\S]*?(<\/c:strCache>)/,
                    '$1<c:ptCount val="1"/><c:pt idx="0"><c:v>' + xmlEsc(spec.name) + '</c:v></c:pt>$2');
            }
            // categories
            out = out.replace(/<c:cat>[\s\S]*?<\/c:cat>/, function (block) {
                var f = /<c:f>([^<]*)<\/c:f>/.exec(block);
                var ref = f && parseRef(f[1]);
                var newF = ref ? rangeFor(ref, cats.length) : (f ? f[1] : '');
                var isNum = block.indexOf('<c:numRef>') >= 0;
                var tag = isNum ? 'num' : 'str';
                return '<c:cat><c:' + tag + 'Ref><c:f>' + xmlEsc(newF) + '</c:f><c:' + tag + 'Cache>'
                     + (isNum ? '<c:formatCode>General</c:formatCode>' : '')
                     + ptsXml(cats, isNum) + '</c:' + tag + 'Cache></c:' + tag + 'Ref></c:cat>';
            });
            // values
            out = out.replace(/<c:val>[\s\S]*?<\/c:val>/, function (block) {
                var f = /<c:f>([^<]*)<\/c:f>/.exec(block);
                var ref = f && parseRef(f[1]);
                var newF = ref ? rangeFor(ref, spec.values.length) : (f ? f[1] : '');
                var fmt = /<c:formatCode>([^<]*)<\/c:formatCode>/.exec(block);
                return '<c:val><c:numRef><c:f>' + xmlEsc(newF) + '</c:f><c:numCache>'
                     + '<c:formatCode>' + xmlEsc(fmt ? fmt[1] : 'General') + '</c:formatCode>'
                     + ptsXml(spec.values, true) + '</c:numCache></c:numRef></c:val>';
            });
            changed++;
            return out;
        });
        this.setXml(chartPart, xml);
        return changed > 0;
    };

    // The workbook behind a chart, so "Edit Data" shows what the slide shows.
    // Needs a writer; in the browser that is the SheetJS already loaded for the
    // upload, in Node the xlsx package.
    Deck.prototype.setChartWorkbook = function (chartPart, data, XLSX) {
        var rels = this.xml(chartPart.replace(/charts\/([^/]+)$/, 'charts/_rels/$1.rels'));
        if (!rels) return false;
        var m = /Target="([^"]*embeddings\/[^"]+)"/.exec(rels);
        if (!m) return false;
        var target = 'ppt/' + m[1].replace(/^\.\.\//, '');
        if (!this.files[target]) return false;
        var aoa = [[''].concat(data.categories || [])];
        (data.series || []).forEach(function (s) { aoa.push([s.name === undefined ? '' : s.name].concat(s.values)); });
        var ws = XLSX.utils.aoa_to_sheet(aoa);
        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        this.files[target] = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
        return true;
    };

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

    Deck.prototype.shapeNames = function (part) {
        var xml = this.xml(part) || '', out = [], m;
        var re = /<p:cNvPr[^>]*name="([^"]*)"/g;
        while ((m = re.exec(xml))) out.push(m[1]);
        return out;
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
            delete self.files[part];
            delete self._text[part];
            delete self.files['ppt/slides/_rels/' + name + '.rels'];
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
                delete self.files[tp];
                delete self._text[tp];
                var base = tp.split('/').pop();
                delete self.files[tp.replace(base, '_rels/' + base + '.rels')];
                ct = ct.replace(new RegExp('<Override[^>]*PartName="/' + tp.replace(/\//g, '\\/') + '"[^>]*/>'), '');
            });
        });

        this.setXml('ppt/presentation.xml', pres);
        this.setXml(presRelsPart, presRels);
        this.setXml('[Content_Types].xml', ct);
        return doomed.length;
    };

    Deck.prototype.save = function () {
        var files = {};
        for (var k in this.files) files[k] = this.files[k];
        for (var p in this._text) files[p] = enc.encode(this._text[p]);
        // level 6 keeps the file close to what PowerPoint itself writes
        return fflate.zipSync(files, { level: 6 });
    };

    return { Deck: Deck, _findShape: findShape };
}));
