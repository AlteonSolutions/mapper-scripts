/*
 * alford_pipeline.js — the Alford deliverables, built in the browser.
 *
 * Everything the Power Automate flow and the Excel macro used to do between
 * "the mapper uploaded a workbook" and "the client has their files" happens
 * here instead: the deck, the prospecting workbook and the interactive
 * modeling workbook, from the two sheets computeAnalytics already produced.
 *
 * Donor maps need a geocoder and a tile server, so they are the one deliverable
 * that stays a service call - see alford_maps.js. It is a decision rather than
 * a default: a run told where to post gets its maps, and a run that is not told
 * drops the four map slides from the deck, the same way the macro dropped them
 * when none had been generated. A configured service that then fails is the
 * same case, reported and dropped, because the other three files are what the
 * client is waiting on.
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
    // Loaded for every brand. None of these knows which brand it is working
    // for: alford_deck is a general OOXML engine, alford_ppt_compute works out
    // the figures a development analytics deck shows whoever is showing them,
    // and the workbooks and maps are the same product for everybody. The names
    // are historical - Alford was simply first.
    var SHARED = ['alford_ppt_compute', 'alford_deck',
                  'alford_workbooks', 'alford_modeling', 'alford_maps'];
    // The global each module sets. A fill module missing from here loads and
    // is then reported as having set nothing; brandprofile.js checks every
    // profile's module against what its file actually sets.
    var GLOBALS = { alford_ppt_compute: 'AlfordPPTCompute', alford_deck: 'AlfordDeck',
                    alford_deck_fill: 'AlfordDeckFill', hf_deck_fill: 'HFDeckFill',
                    prospect_dashboard: 'ProspectDashboard',
                    alford_dashboard_logo: 'AlfordDashboardLogo', hf_dashboard_logo: 'HFDashboardLogo',
                    alford_workbooks: 'AlfordWorkbooks',
                    alford_modeling: 'AlfordModeling', alford_maps: 'AlfordMaps' };

    // ---- brand profiles ----------------------------------------------------
    // The whole of what differs between brands. Every brand's analytics asks
    // the same questions of the same data; what changes is which slide the
    // answer lands on, so a profile is a deck design, the macro workbook the
    // modeling file is built from, and the map from computed values to that
    // deck's shape names.
    //
    // A second brand adds an entry here and a fill module of its own. It does
    // not get a copy of the engine or of the computations - four copies of a
    // thousand-line fill map would mean fixing every future fault four times,
    // which is the thing this exists to prevent.
    var PROFILES = {
        alford: {
            label: 'Alford',
            deck: 'templates/alford/Alford_Analytics_Deck_2.0.pptx',
            macro: 'templates/alford/Alford_Analytics_Macro.xlsm',
            fillModule: 'alford_deck_fill',
            // The brand colour the workbooks are styled in: the deck theme's
            // accent 1, which the modeling file's colours come from as well.
            colour: '006D63',
            // The Prospect Dashboard its prospecting workbook opens on: the one
            // design every brand shares (prospect_dashboard.js), in this
            // brand's colours, typeface and logo. Ink and ring are the deck's
            // The circle is Alford's dark green (accent 1, its brand colour),
            // outlined in a darker shade of it (65%), with the words and
            // numbers in accent 2 at 35% on white, which reads at 4.7:1 on the
            // dark green (Duke, 29 Dec 2026). No dashed ring: that is HF's. The
            // page is white, as the deck's slides are. The typeface is the one
            // the deck's slides are set in.
            // The logo is the deck cover's, made by tools/build_dashboard_logo.js.
            dashboard: {
                colours: { page: 'FFFFFF', ink: 'B6E6D5', ring: '00473F', fill: '006D63' },
                font: { typeface: 'Avenir Next LT Pro', panose: '020B0504020202020204', pitchFamily: 34 },
                logo: 'alford_dashboard_logo'
            }
        },
        // Hey Fundraiser!'s 360° Analytics. Its own deck and fill map, and its
        // own macro file for the modeling workbook: Alford's model with HF's
        // colours in place of Alford's teal, made by tools/build_hf_macro.js
        // from Alford's. HF has no macro of its own beyond that.
        hf: {
            label: 'Hey Fundraiser!',
            deck: 'templates/hf/HF_Analytics_Deck.pptx',
            macro: 'templates/hf/HF_Analytics_Macro.xlsm',
            fillModule: 'hf_deck_fill',
            colour: '56153C',
            // The designer's own colours and typeface for the dashboard, which
            // was drawn for HF (tools/build_prospect_dashboard.js checks these
            // give back their drawing exactly), and HF's logo. The dashed ring
            // round the circles (dash) is an HF design element only.
            dashboard: {
                colours: { page: 'F8F1EA', ink: '56153C', ring: 'BA2785', fill: 'EAC6C0', dash: 'E5B8D4' },
                font: { typeface: 'Montserrat', panose: '00000500000000000000', pitchFamily: 2 },
                logo: 'hf_dashboard_logo'
            },
            // HF calls the prospecting workbook its Money Map. Every other
            // brand keeps the prospecting name.
            prospectingName: 'Money Map'
        }
    };

    // Unknown brands throw rather than quietly falling back to Alford. A brand
    // that has not been built yet handing a client somebody else's deck is a
    // worse failure than a run that stops and says so.
    function profileFor(brand) {
        var key = String(brand == null || brand === '' ? 'alford' : brand).toLowerCase();
        var p = PROFILES[key];
        if (!p) {
            throw new Error('no deck profile for "' + brand + '" - built so far: '
                + Object.keys(PROFILES).join(', '));
        }
        return p;
    }

    // Where this file was served from, so a branch under test loads its own
    // copies rather than the deployed ones. Read while the script is still
    // executing: document.currentScript is null by the time anything is called.
    var SELF = (function () {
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
        return self || 'https://alteonsolutions.github.io/mapper-scripts/alford_pipeline.js';
    })();
    var BASE = SELF.replace(/[?#][\s\S]*$/, '').replace(/[^/]*$/, '');

    // mapper.js puts the build serial on this script's own URL. Everything
    // fetched below carries the same one, so a push that changes a module or
    // the 4.6MB deck template - without touching mapper.js - is a URL the
    // browser has not seen, instead of a cache hit on yesterday's copy.
    var VER = (function () {
        var m = /[?&]v=([^&#]*)/.exec(SELF);
        return m ? '?v=' + m[1] : '';
    })();
    function asset(rel) { return BASE + rel + VER; }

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

    // Per profile, because the shared modules are shared but the fill module
    // is not: two brands in one page would otherwise race for one promise and
    // the second would be told its own fill map had already loaded.
    var _ready = {};
    function ready(brand) {
        var profile = profileFor(brand);
        var modules = SHARED.concat([profile.fillModule], profile.dashboard ? ['prospect_dashboard', profile.dashboard.logo] : []);
        if (_ready[profile.fillModule]) return _ready[profile.fillModule];
        _ready[profile.fillModule] = (function () {
            var chain = Promise.resolve();
            if (!(root.fflate && typeof root.fflate.zipSync === 'function')) {
                chain = chain.then(function () {
                    return loadScript(asset('vendor/fflate-' + FFLATE_VERSION + '/fflate.min.js'));
                }).then(function () {
                    // fflate's build carries no version string, so what is checked
                    // is that the two calls the Office work needs are there.
                    if (!root.fflate || typeof root.fflate.zipSync !== 'function'
                        || typeof root.fflate.unzipSync !== 'function') {
                        throw new Error('fflate loaded but zipSync/unzipSync are missing');
                    }
                });
            }
            modules.forEach(function (m) {
                chain = chain.then(function () {
                    if (root[GLOBALS[m]]) return;
                    return loadScript(asset(m + '.js')).then(function () {
                        if (!root[GLOBALS[m]]) throw new Error(m + '.js loaded but set no ' + GLOBALS[m]);
                    });
                });
            });
            return chain;
        })();
        return _ready[profile.fillModule];
    }

    function fetchBytes(url) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error('could not fetch ' + url + ' (' + r.status + ')');
            return r.arrayBuffer();
        }).then(function (b) { return new Uint8Array(b); });
    }

    // result  what computeAnalytics returned
    // params  { fyStartMonth, threshold, clientName, returnContact, returnEmail,
    //           boardMemberNumber, fundraisingExpenses, logo: {bytes, ext}, now,
    //           brand: which deck profile to build - 'alford' if not given,
    //           maps: {url, orgName, centerCity, ...} or absent for no maps }
    // onStep  optional progress callback, so the caller can show what is happening:
    //         onStep(text, info), where info.stage names the step for a caller
    //         that tracks progress (numbers, prospecting, template,
    //         template-done, maps-sent, maps-back, maps-none, deck, modeling)
    //         and text is the line for a log.
    //
    // Returns { deck, prospecting, modeling } as Uint8Arrays, plus interactive
    // when the maps came back, and the computed values, so a caller can report a
    // figure or two without recomputing.
    function build(result, params, onStep) {
        var step = onStep || function () {};
        // Resolved before anything is fetched or computed, so a brand with no
        // profile fails on the first line rather than after two minutes of
        // geocoding.
        var profile = profileFor(params.brand);
        return ready(params.brand).then(function () {
            var XLSX = root.XLSX;
            if (!XLSX) throw new Error('the spreadsheet engine has not loaded');

            step('Working out the numbers', { stage: 'numbers' });
            var values = root.AlfordPPTCompute.compute(result.gift, result.constituent, params);

            step(profile.prospectingName ? 'Building your ' + profile.prospectingName : 'Building the prospecting workbook', { stage: 'prospecting' });
            var prospectingSheets = root.AlfordWorkbooks.prospecting(result);
            var prospecting = root.AlfordWorkbooks.toBytes(prospectingSheets, XLSX, root.fflate,
                { colour: profile.colour, dashboard: profile.dashboard
                    && root.ProspectDashboard.forBrand(profile.dashboard, root[GLOBALS[profile.dashboard.logo]]) });

            // Geocoding is minutes of waiting on someone else's service, and the
            // templates are a few megabytes off a CDN, so the two overlap rather
            // than queue. A map failure resolves to a reason instead of
            // rejecting: the deck is still worth building without the maps, so
            // the decision of what to do about it belongs below, once.
            var mapsWanted = !!(params.maps && params.maps.url);
            var mapsJob = !mapsWanted ? Promise.resolve(null)
                : root.AlfordMaps.generate(result, params.maps, step)
                    .then(function (m) { return { maps: m }; },
                          function (e) { return { error: e && e.message ? e.message : String(e) }; });

            step('Fetching the ' + profile.label + ' deck template', { stage: 'template' });
            return Promise.all([
                // Said when it lands, so a progress display can move on to the
                // maps wait - the template is seconds, the maps are minutes.
                fetchBytes(asset(profile.deck)).then(function (b) {
                    step('Deck template fetched', { stage: 'template-done' });
                    return b;
                }),
                fetchBytes(asset(profile.macro)),
                mapsJob
            ]).then(function (got) {
                var templates = got;
                var mapResult = got[2];

                // false, not an empty object: deck_fill reads `maps === false` as
                // "drop the four slides", which is what a run with no maps wants.
                var mapFiles = false;
                var mapError = null;
                if (mapResult && mapResult.maps) {
                    var f = mapResult.maps.files;
                    mapFiles = { all: f.all, major: f.major, regional: f.regional, local: f.local };
                } else if (mapResult && mapResult.error) {
                    mapError = mapResult.error;
                    step('No maps: ' + mapError + ' - the four map slides come out', { stage: 'maps-none' });
                }

                step('Filling the deck', { stage: 'deck' });
                var deckDoc = new root.AlfordDeck.Deck(templates[0]);
                var log = root[GLOBALS[profile.fillModule]].fill(deckDoc, values, {
                    XLSX: XLSX,
                    now: params.now,
                    logo: params.logo || null,
                    maps: mapFiles
                });
                // Every write is addressed to a shape by name, so a shape
                // renamed in the template is a write that goes nowhere and a
                // deck that comes out blank in that spot with nothing said.
                // PowerPoint renames shapes whenever one is copied, grouped or
                // duplicated, so this is a question of when, not whether.
                if (log.missing && log.missing.length) {
                    step('Deck: ' + log.missing.length + ' shape'
                        + (log.missing.length === 1 ? '' : 's')
                        + ' the template does not have - ' + log.missing.join(', '));
                }

                step('Building the modeling workbook', { stage: 'modeling' });
                var modeling = root.AlfordModeling.build(templates[1], values, result.constituent);

                var out = {
                    deck: deckDoc.save(),
                    prospecting: prospecting,
                    modeling: modeling.bytes,
                    values: values,
                    log: log
                };
                if (mapResult && mapResult.maps) {
                    out.maps = mapResult.maps;
                    // The interactive page is a deliverable in its own right, not
                    // something the deck carries, so it is handed back separately.
                    if (mapResult.maps.files.interactive) out.interactive = mapResult.maps.files.interactive;
                }
                if (mapError) out.mapError = mapError;
                // The client's figures by fiscal year, for the benchmark record
                // a cloud run sends once its files are handed over. Worked out
                // here because the tables are here; a fault in it costs the
                // record, never the files.
                try {
                    out.benchmarkYears = root.AlfordPPTCompute.benchmarkYears(result.gift, result.constituent, params);
                } catch (e) { out.benchmarkYears = null; }
                // Handed back rather than only logged, so the caller can raise
                // it as a warning: a deck with a write that went nowhere looks
                // finished and is not.
                if (log.missing && log.missing.length) out.missingShapes = log.missing.slice();
                return out;
            });
        });
    }

    return { build: build, ready: ready, BASE: BASE,
             profileFor: profileFor, brands: Object.keys(PROFILES), globals: GLOBALS };
}));
