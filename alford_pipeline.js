/*
 * alford_pipeline.js — the Alford deliverables, built in the browser.
 *
 * Everything the Power Automate flow and the Excel macro used to do between
 * "the mapper uploaded a workbook" and "the client has their files" happens
 * here instead: the deck, the prospecting workbook and the interactive
 * modeling workbook, from the two sheets computeAnalytics already produced.
 *
 * Donor maps are not here. They need a geocoder, and that is a service call
 * with donor addresses in it, so it stays a decision rather than a default:
 * the four map slides are dropped from the deck instead, the same way the
 * macro dropped them when no maps had been generated.
 *
 * The heavy parts - fflate for reading and writing the Office zips, and the
 * two templates - are fetched only when a run actually needs them, so a brand
 * that never builds a deck never pays for them.
 */
'use strict';

// The global is passed into the factory, not just to the wrapper: everything
// below reaches for window.fflate, window.XLSX and the modules it loads, and
// under 'use strict' there is no implicit `this` to find them on.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.AlfordPipeline = factory(root);
}(typeof self !== 'undefined' ? self : this, function (root) {

    // Pinned in the path, as the vendored XLSX is, so no cache can serve a
    // different build for the same URL.
    var FFLATE_VERSION = '0.8.4';
    var MODULES = ['alford_ppt_compute', 'alford_deck', 'alford_deck_fill',
                   'alford_workbooks', 'alford_modeling'];
    var GLOBALS = { alford_ppt_compute: 'AlfordPPTCompute', alford_deck: 'AlfordDeck',
                    alford_deck_fill: 'AlfordDeckFill', alford_workbooks: 'AlfordWorkbooks',
                    alford_modeling: 'AlfordModeling' };

    // Where this file was served from, so a branch under test loads its own
    // copies rather than the deployed ones. Read while the script is still
    // executing: document.currentScript is null by the time anything is called.
    var BASE = (function () {
        var self = null;
        if (document.currentScript && document.currentScript.src) self = document.currentScript.src;
        else {
            var tags = document.getElementsByTagName('script');
            for (var i = tags.length - 1; i >= 0; i--) {
                if (tags[i].src && /(^|\/)alford_pipeline\.js(\?|#|$)/.test(tags[i].src)) {
                    self = tags[i].src; break;
                }
            }
        }
        if (!self) self = 'https://alteonsolutions.github.io/mapper-scripts/alford_pipeline.js';
        return self.replace(/[^/]*$/, '');
    })();

    function loadScript(url) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = url;
            s.async = false;
            s.onload = resolve;
            s.onerror = function () { reject(new Error('could not load ' + url)); };
            (document.head || document.documentElement).appendChild(s);
        });
    }

    var _ready = null;
    function ready() {
        if (_ready) return _ready;
        _ready = (function () {
            var chain = Promise.resolve();
            if (!(root.fflate && typeof root.fflate.zipSync === 'function')) {
                chain = chain.then(function () {
                    return loadScript(BASE + 'vendor/fflate-' + FFLATE_VERSION + '/fflate.min.js');
                }).then(function () {
                    // fflate's build carries no version string, so what is checked
                    // is that the two calls the Office work needs are there.
                    if (!root.fflate || typeof root.fflate.zipSync !== 'function'
                        || typeof root.fflate.unzipSync !== 'function') {
                        throw new Error('fflate loaded but zipSync/unzipSync are missing');
                    }
                });
            }
            MODULES.forEach(function (m) {
                chain = chain.then(function () {
                    if (root[GLOBALS[m]]) return;
                    return loadScript(BASE + m + '.js').then(function () {
                        if (!root[GLOBALS[m]]) throw new Error(m + '.js loaded but set no ' + GLOBALS[m]);
                    });
                });
            });
            return chain;
        })();
        return _ready;
    }

    function fetchBytes(url) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error('could not fetch ' + url + ' (' + r.status + ')');
            return r.arrayBuffer();
        }).then(function (b) { return new Uint8Array(b); });
    }

    // result  what computeAnalytics returned
    // params  { fyStartMonth, threshold, clientName, returnContact, returnEmail,
    //           boardMemberNumber, logo: {bytes, ext}, now }
    // onStep  optional progress callback, so the caller can show what is happening
    //
    // Returns { deck, prospecting, modeling } as Uint8Arrays, plus the computed
    // values, so a caller can report a figure or two without recomputing.
    function build(result, params, onStep) {
        var step = onStep || function () {};
        return ready().then(function () {
            var XLSX = root.XLSX;
            if (!XLSX) throw new Error('the spreadsheet engine has not loaded');

            step('Working out the numbers');
            var values = root.AlfordPPTCompute.compute(result.gift, result.constituent, params);

            step('Building the prospecting workbook');
            var prospectingSheets = root.AlfordWorkbooks.prospecting(result);
            var prospecting = new Uint8Array(XLSX.write(
                root.AlfordWorkbooks.toWorkbook(prospectingSheets, XLSX),
                { bookType: 'xlsx', type: 'array' }));

            step('Fetching the deck template');
            return Promise.all([
                fetchBytes(BASE + 'templates/alford/Alford_Analytics_Deck.pptx'),
                fetchBytes(BASE + 'templates/alford/Alford_Analytics_Macro.xlsm')
            ]).then(function (templates) {
                step('Filling the deck');
                var deckDoc = new root.AlfordDeck.Deck(templates[0]);
                var log = root.AlfordDeckFill.fill(deckDoc, values, {
                    XLSX: XLSX,
                    now: params.now,
                    logo: params.logo || null,
                    // No maps yet, so the four map slides come out, which is what
                    // FinishUp did when none had been generated.
                    maps: false
                });

                step('Building the modeling workbook');
                var modeling = root.AlfordModeling.build(templates[1], values, result.constituent);

                return {
                    deck: deckDoc.save(),
                    prospecting: prospecting,
                    modeling: modeling.bytes,
                    values: values,
                    log: log
                };
            });
        });
    }

    return { build: build, ready: ready, BASE: BASE };
}));
