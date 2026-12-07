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

    Deck.prototype.shapeNames = function (part) {
        var xml = this.xml(part) || '', out = [], m;
        var re = /<p:cNvPr[^>]*name="([^"]*)"/g;
        while ((m = re.exec(xml))) out.push(m[1]);
        return out;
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
