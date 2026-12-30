/* APPROVED */
(function() {
    'use strict';
    // The console showed the whole script initialising twice in one document, which
    // means two MutationObservers, two change listeners and two of every timer
    // working the same DOM. Whichever copy gets here first does the work.
    if (window.__mapperLoaded) {
        console.warn('mapper.js: already loaded in this document — second copy stood down');
        return;
    }
    window.__mapperLoaded = true;
    // Stamped by tools/stamp_version.js, which is run before pushing. It has
    // to be a constant baked in at build time, not a new Date() at load - a
    // runtime clock reads "now" whichever build is being served, so it cannot
    // tell a fresh file from a cached one.
    //
    // It used to say "bumped by hand on every push", which in practice meant
    // it sat unchanged across fifteen commits. A diagnostics panel that
    // reports a month-old build for today's file is worse than one that
    // reports nothing: it cost a round trip working out whether a missing
    // line in a summary meant a bug or a cached script. The serial counts
    // commits touching this file, so it moves on its own.
    var MAPPER_BUILD   = '2026-12-29 14:46 UTC';
    var MAPPER_VERSION = 'STANDALONE s524';
    var UPSTREAM_COMPUTE = true; // set true to emit 12-col Gift + full Constituent via analytics_compute
    // Kept from the last build so the Alford pilot can work from the same tables
    // that went into the upload, rather than computing them a second time.
    var lastComputeResult = null;
    // Direct PA HTTP trigger URL — set before deploying. Omit trailing slash.
    var PA_TRIGGER_URL = 'https://defaulted5c7128d9ed46fb9e402a0fae8db2.22.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/24/workflows/008b5ce9fd5a4db69f04c74da8ffbd18/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=6mMSZNTMFX_k1X66vlsEmmKHta_GieRr4QQfrQNky_w';

    // A second flow that receives the uploaded workbook, byte for byte, and nothing
    // else. Paste its HTTP trigger URL here to switch the archive on; while it is
    // empty nothing is sent and the submission behaves exactly as before.
    //
    // Why a separate flow rather than another field on the one above: a second field
    // travels in the same request, so it makes that request bigger without making
    // anything smaller. A separate request takes the bytes out of the submission
    // entirely - at SW scale the main POST drops from 62.7MB to 45.5MB - and it runs
    // while the main workbook is still being built, so it costs almost no wall clock.
    //
    // The file is sent as its own raw bytes rather than re-serialised or base64'd:
    //
    //   re-serialising values-only was measured at 1% LARGER and up to 6.4s of CPU,
    //   because an xlsx is already a zip - formulas and formatting compress to almost
    //   nothing, so there is nothing to squeeze out
    //
    //   base64 inflates by a third; posting the raw body instead saves 5.4MB of the
    //   21.7MB an SW-scale file would otherwise cost
    //
    // Everything needed to file it lands in headers, since the body is the file.
    // Where a run that went wrong is sent. Only ever used from the failure
    // panel, and only when somebody presses the button.
    var SUPPORT_EMAIL = 'duke@getdatabasey.com';
    // HTTP-trigger flow that emails the diagnostics report. Its body is the
    // report, as plain text; x-subject carries a ready-made subject line, and
    // the rest of the headers are there so the flow can file or filter without
    // reading the body.
    //
    // Empty until that flow exists, and empty is not broken: the button then
    // does what it did before, copying the report and opening a message for
    // the person to send. Filling it in is the only change needed to turn a
    // report somebody has to remember to send into one that is already sent.
    var PA_DIAG_URL = '';

    var PA_ORIGINAL_URL = 'https://defaulted5c7128d9ed46fb9e402a0fae8db2.22.environment.api.powerplatform.com:443/powerautomate/automations/direct/cu/29/workflows/c431f3f9f23d41a2ab3481a8fdabe84b/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=0PlDvEuSVDHipptJMC8V1ZOT9VnjmwnZT5xDeb5MEtA';

    // The donor-map service, for the cloud pilot. The URL is not a secret: the
    // service answers 401 to anyone without the token.
    //
    // The token is. It is read by anyone who opens this file - exactly as the
    // two signatures above are, since an sp/sv/sig on a Power Automate trigger
    // is a bearer credential in a public script and has been all along. What
    // this one is worth is narrower than those: the ability to ask one service
    // for maps of a donor list you already have. It buys no access to anything
    // the mapper holds.
    //
    // Rotate it by setting the container's maps-token secret and changing this
    // line; the two are the same string and nothing else needs to know.
    // While it is empty no maps are requested and the deck comes out with its
    // four map slides dropped, the way the macro always did when none had been
    // generated - so leaving it blank is a safe default, not a broken one.
    var MAPS_API_URL   = 'https://donormaps.gentletree-33baead1.eastus2.azurecontainerapps.io';
    var MAPS_API_TOKEN = '1ce6019dca2be8b32f2abd181fce8e1b2d30f4f5b765366979f444d0b7840909';

    // ---- where a run's files belong in the archive -------------------------
    // The flow used to decide, and it decided once: everything landed in a
    // folder called Original Data Files. That was true when the only thing
    // archived was the client's upload. It now also holds three deliverables
    // and the processed data file, none of which are original data files, all
    // of them named after a client whose other runs sit in the same flat list.
    //
    // Deciding it here instead means the shape of the archive is a line of
    // JavaScript rather than an expression buried in a flow, and a run's files
    // are sent a folder to go in rather than a kind to be sorted by. The flow
    // needs one change for this and then never again: file into
    // x-archive-folder instead of a hardcoded path.
    //
    // The shape is the one the old Power Automate analytics flow already used,
    // because there are two years of runs filed that way and a second
    // convention beside the first is worse than either:
    //
    //   /Databasey/SAAS/<analysis type>/<brand>/<client>/<run>/
    //       Uploaded Data/          the client's own file, as they sent it
    //       <client> Analytics.pptx and the rest of what the run produced
    //
    // Only the part after /Databasey/SAAS/ is sent; the root belongs to the
    // tenant, not to a run.
    //
    // SharePoint refuses " * : < > ? / \ | in a name, trims leading and
    // trailing spaces and dots, and will not take a segment opening with a
    // tilde, so each part is cleaned before it goes in.
    function folderSafe(s) {
        var out = String(s == null ? '' : s)
            .replace(/["*:<>?\/\\|#%]/g, '-')
            .replace(/\s+/g, ' ')
            .replace(/^[\s.~]+/, '')
            .replace(/[\s.]+$/, '')
            .slice(0, 80)
            .replace(/[\s.]+$/, '');
        return out || 'Unnamed';
    }

    // Every file of one run shares a folder, whether it is posted the second
    // Submit is pressed or three minutes later when the deck is built, so the
    // stamp comes off the submission id rather than off the clock. The two
    // flows stamping their own times is exactly what this avoids.
    function runStamp(submissionId) {
        var ms = Number(String(submissionId || '').split('-')[0]);
        var d = isFinite(ms) && ms > 0 ? new Date(ms) : new Date();
        var p = function (n) { return (n < 10 ? '0' : '') + n; };
        // "2026.11.17 10.48", which is what the existing runs are named.
        return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate())
             + ' ' + p(d.getHours()) + '.' + p(d.getMinutes());
    }

    // The brand's folder is named for the brand except HeyFundraiser, which is
    // filed as HF. That mapping used to live in the flow; it belongs with the
    // rest of the path now, so there is one place to look.
    function brandFolder(formSource) {
        return formSource === 'HeyFundraiser' ? 'HF' : (formSource || 'Databasey');
    }

    function archiveFolder(meta) {
        return folderSafe(meta.analysisType || 'Analytics')
             + '/' + folderSafe(brandFolder(meta.formSource))
             + '/' + folderSafe(meta.clientName)
             + '/' + runStamp(meta.submissionId)
             // The client's own file goes a level down, the way the old flow
             // kept it: what they sent is not what the run produced.
             + (meta.uploaded ? '/Uploaded Data' : '');
    }

    // Post one of the files a run produced to the same archive flow.
    //
    // The flow stores one file per call and names it from x-original-filename,
    // so it takes any number of them by being called once each - nothing in it
    // assumes a single file. They land beside the client's upload, in the
    // folder the flow calls Original Data Files, which is not what they are;
    // x-archive-kind says which so the folder can be split in the flow later
    // without anything changing here.
    //
    // The interactive map is deliberately not sent: twenty-odd megabytes of
    // inlined tiles, regenerable from the same data, and the likeliest thing
    // to hit a limit on the way in.
    //
    // Like the upload's archive copy, this can never fail the run. The files
    // are already in the client's hands by the time it is tried.
    function sendDeliverable(meta, file) {
        if (!PA_ORIGINAL_URL) return Promise.resolve(false);
        return fetch(PA_ORIGINAL_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'x-submission-id': meta.submissionId,
                'x-client-name': encodeURIComponent(meta.clientName || ''),
                'x-contact-email': encodeURIComponent(meta.email || ''),
                'x-form-source': meta.formSource || '',
                'x-analysis-type': meta.analysisType || '',
                'x-original-filename': encodeURIComponent(file.name || 'file'),
                'x-archive-folder': encodeURIComponent(archiveFolder(meta)),
                'x-archive-kind': 'deliverable'
            },
            body: file.bytes
        }).then(function (res) { return res.ok; }, function () { return false; });
    }

    function archiveDeliverables(meta, files) {
        var send = files.filter(function (f) { return f.archive !== false; });
        if (!send.length) return Promise.resolve();
        var started = Date.now();
        return Promise.all(send.map(function (f) { return sendDeliverable(meta, f); }))
            .then(function (results) {
                var ok = results.filter(Boolean).length;
                var mb = send.reduce(function (t, f) {
                    return t + (f.bytes.length === undefined ? (f.bytes.size || 0) : f.bytes.length);
                }, 0) / 1048576;
                MapperDiag.step(ok === send.length ? 'Deliverables archived' : 'Deliverables not all archived',
                    ok + ' of ' + send.length + ', ' + mb.toFixed(1) + ' MB in '
                    + ((Date.now() - started) / 1000).toFixed(1) + 's'
                    + (ok === send.length ? '' : ' - the files on this page are unaffected'));
            });
    }

    // Post the uploaded workbook to the archive flow, verbatim.
    //
    // Started the moment Submit is pressed, before the main workbook is built, so the
    // upload overlaps the slowest part of the submission instead of following it. The
    // returned promise is never allowed to fail the submission: this is a copy kept in
    // case someone asks a question later, and losing it must not cost the client their
    // analysis. Whether it worked is recorded in the diagnostics either way.
    function sendOriginalWorkbook(meta) {
        if (!PA_ORIGINAL_URL) return Promise.resolve({ sent: false, why: 'no archive flow configured' });
        if (!uploadedFile) return Promise.resolve({ sent: false, why: 'no uploaded file in hand' });
        var started = Date.now();
        var mb = (uploadedFile.size / 1048576).toFixed(1);
        return fetch(PA_ORIGINAL_URL, {
            method: 'POST',
            // The body is the file. Metadata rides in headers so nothing has to be
            // encoded around it, and so the flow can file it without parsing the body.
            headers: {
                'Content-Type': 'application/octet-stream',
                'x-submission-id': meta.submissionId,
                'x-client-name': encodeURIComponent(meta.clientName || ''),
                'x-contact-email': encodeURIComponent(meta.email || ''),
                'x-form-source': meta.formSource || '',
                'x-analysis-type': meta.analysisType || '',
                'x-original-filename': encodeURIComponent(uploadedFile.name || 'upload.xlsx'),
                // Only the pilot says where its upload goes.
                //
                // A production run is still filed by the Power Automate
                // analytics flow, which makes the client/run folder itself and
                // puts the upload in it. Sending a folder here as well would
                // make a second run folder beside that one, minutes apart,
                // holding nothing but another copy of the same file. With no
                // header the flow falls back to exactly what it did before, so
                // production filing does not move at all.
                'x-archive-folder': CLOUD_DECK ? encodeURIComponent(archiveFolder(
                    { analysisType: meta.analysisType, formSource: meta.formSource,
                      clientName: meta.clientName, submissionId: meta.submissionId,
                      uploaded: true })) : '',
                'x-archive-kind': 'upload'
            },
            body: uploadedFile
        }).then(function(res) {
            var ok = res.ok;
            MapperDiag.step(ok ? 'Original workbook archived' : 'Original workbook not archived',
                mb + ' MB in ' + ((Date.now() - started) / 1000).toFixed(1) + 's'
                + (ok ? '' : ' - HTTP ' + res.status));
            return { sent: ok, status: res.status };
        }).catch(function(err) {
            // Deliberately a step rather than a warn: the submission itself is fine,
            // and revealing the diagnostics panel would tell the client something is
            // wrong with their analysis when nothing is.
            MapperDiag.step('Original workbook not archived',
                (err && err.message ? err.message : String(err)) + ' - the analysis is unaffected');
            return { sent: false, why: err && err.message };
        });
    }

    if (window.location.href.includes('page-builder') || 
        window.location.href.includes('/builder/') ||
        window.location.href.includes('app.gohighlevel.com/location/')) {
        console.log('Mapper.js: Disabled in builder/edit mode');
        return;
    }
    
    console.log('Mapper.js: Initializing on live page');

    // Brand and variant come from the URL. The query params are what the GHL form
    // iframe was handed; running inline on the brand page there are none, so fall
    // back to the path - the same rule sector-selection.js has always used. Query
    // param wins where present, so an explicit ?brand= still overrides for testing.
    var _urlParams = new URLSearchParams(window.location.search);
    var _href = window.location.href;
    function _brandIs(name, pathBit) {
        var q = _urlParams.get('brand');
        if (q) return q === name;
        return _href.indexOf(pathBit) !== -1;
    }
    function _variantIs(name, pathBit) {
        var q = _urlParams.get('variant');
        if (q) return q === name;
        return _href.indexOf(pathBit) !== -1;
    }
    var isSW = _brandIs('sw', 'getdatabasey.com/sw');
    var isDatabasey = _brandIs('databasey', 'getdatabasey.com/analytics'); // also the default brand when nothing matches
    var isHF = _brandIs('hf', 'getdatabasey.com/heyfundraiser');
    var isAlford = _brandIs('alford', 'getdatabasey.com/alfordanalytics');
    var isStaffing = _variantIs('staffing', 'getdatabasey.com/sw/staffing');
    var isDevelopmentAssessment = _variantIs('developmentassessment', 'getdatabasey.com/sw/developmentassessment');
    var isCampaignCounsel = _variantIs('campaigncounsel', 'getdatabasey.com/sw/campaigncounsel');
    var isSimpleFlow = isStaffing || isDevelopmentAssessment || isCampaignCounsel;

    // The cloud-deck pilot: build the deck and the two workbooks here instead
    // of sending the data off to Power Automate and the Excel macro to do it.
    // Alford went first; Hey Fundraiser! followed. Each brand gets the deck its
    // own profile in alford_pipeline.js names, so adding one here without a
    // profile stops the run with a reason rather than handing it Alford's deck.
    //
    // Opt-in for both, and deliberately so. The flag turns on all of the pilot
    // together, never part of it: the Fundraising Expenses box, the
    // Relationship Managers step, the two extra Data File columns, the
    // download panel, the run's own archive folder, and NOT posting to the
    // analytics webhook. Without the flag either brand behaves exactly as it
    // does today, even with this deployed - test/alford/pilotgating.js checks
    // that brand by brand, flag and no flag.
    var CLOUD_DECK = (isAlford || isHF) && _urlParams.get('clouddeck') === '1';

    // Mary's two walkthrough videos, listed under the files in Hey
    // Fundraiser!'s download panel. The one place the links live: change a
    // url here to swap it, and leave one blank ('') to drop its line. Both
    // are blank, so the section is hidden, until Duke has the real ones (28
    // Dec 2026). HF only - no other brand's panel shows them.
    var HF_VIDEOS = [
        { label: 'How to read your analytics', url: '' },
        { label: 'How to read your money map', url: '' }
    ];

    // Where the donor maps come from. There is deliberately no default: the
    // request carries donor names and home addresses, so a run only posts them
    // somewhere it has been told to, and a run told nothing builds the deck with
    // its four map slides dropped - which is what the macro did when no maps had
    // been generated.
    //
    // A query parameter is the pilot's way of carrying this, the same as
    // clouddeck=1. It is not where the setting belongs once this is the real
    // path: an address in a link is one copy/paste away from being wrong, and
    // whatever token the service ends up wanting does not belong in a URL at all.
    function cloudMapsConfig(clientName) {
        if (!CLOUD_DECK) return null;
        // Configured above, not in the link. A query parameter still wins, so a
        // run can be pointed at a second deployment without editing this file,
        // but a normal run needs nothing in its URL - and a link that was
        // supposed to carry the endpoint and did not would have produced a deck
        // with its map slides quietly missing.
        var url = _urlParams.get('mapsapi') || MAPS_API_URL;
        var token = _urlParams.get('mapstoken') || MAPS_API_TOKEN;
        if (!url || !token) return null;
        var cfg = { url: url, orgName: clientName || '', token: token };
        // Centering overrides, in the order the service itself prefers them.
        // Left out, it looks the org up by name and falls back to donor density.
        var zip = _urlParams.get('mapszip');
        var city = _urlParams.get('mapscity');
        var state = _urlParams.get('mapsstate');
        if (zip) cfg.centerZip = zip;
        if (city) cfg.centerCity = city;
        if (state) cfg.centerState = state;
        return cfg;
    }

    // XLSX comes from this repository rather than from the hosting page. The GHL
    // embed loads cdnjs 0.18.5 as a plain script tag before this file, which meant
    // the version the mapper actually ran on was whatever that page pinned, and
    // changing it meant editing GHL on every brand page. Loading our own copy puts
    // it under version control: the build is vendored under vendor/ and served by
    // Pages beside this script, so an upgrade is a commit.
    //
    // The vendored build sets window.XLSX, replacing the page's 0.18.5 rather than
    // competing with it. Nothing reads or writes a workbook until that has finished
    // and the version has been checked. There is deliberately no fallback to the
    // page's copy: falling back would be a silent downgrade to the version this
    // whole arrangement exists to stop depending on, and a file parsed by the wrong
    // build can be wrong without looking wrong. A failure is reported instead.
    //
    // The version is in the path, so the URL changes when the version does and no
    // browser or CDN cache can serve the old build for the new pin.
    var XLSX_REQUIRED = '0.20.3';
    // Resolved against this script's own URL rather than a fixed address, so whichever
    // copy of mapper.js is running loads the vendored build sitting beside it: Pages in
    // production, a local server when testing a branch. A hardcoded Pages URL would make
    // a local test quietly exercise the deployed file instead of the working tree - the
    // one thing a local test exists to avoid.
    //
    // Read now, while the script is still executing, because document.currentScript is
    // only set during that window; by the time xlsxReady() runs from init() it is null.
    var XLSX_URL = (function() {
        var self = null;
        if (document.currentScript && document.currentScript.src) {
            self = document.currentScript.src;
        } else {
            // currentScript is null for a copy injected after parse, so fall back to
            // finding our own tag. Last match wins: a later copy is the live one.
            var tags = document.getElementsByTagName('script');
            for (var i = tags.length - 1; i >= 0; i--) {
                if (tags[i].src && /(^|\/)mapper\.js(\?|#|$)/.test(tags[i].src)) {
                    self = tags[i].src; break;
                }
            }
        }
        // Nothing identifiable: assume the deployed layout rather than give up, since
        // production is the case that must not depend on this guesswork succeeding.
        if (!self) self = 'https://alteonsolutions.github.io/mapper-scripts/mapper.js';
        // Strip the filename and any ?v= cache-buster, keeping the directory.
        return self.replace(/[^/]*$/, '') + 'vendor/xlsx-' + XLSX_REQUIRED + '/xlsx.full.min.js';
    })();
    var _xlsxLoad = null;
    function xlsxReady() {
        if (_xlsxLoad) return _xlsxLoad;
        _xlsxLoad = new Promise(function(resolve, reject) {
            if (window.XLSX && window.XLSX.version === XLSX_REQUIRED) { resolve(); return; }
            var s = document.createElement('script');
            s.src = XLSX_URL;
            s.async = false;
            s.onload = function() {
                var got = window.XLSX && window.XLSX.version;
                if (got === XLSX_REQUIRED) {
                    console.log('%cmapper.js: XLSX ' + got + ' loaded from the repository',
                        'background:' + themeColor + ';color:#fff;padding:2px 8px;border-radius:4px;');
                    resolve();
                } else {
                    reject(new Error('loaded the vendored build but XLSX.version is '
                        + (got || 'undefined') + ', expected ' + XLSX_REQUIRED));
                }
            };
            s.onerror = function() { reject(new Error('could not load ' + XLSX_URL)); };
            (document.head || document.documentElement).appendChild(s);
        });
        return _xlsxLoad;
    }
    // For the call sites that already sit inside a try/catch. Throws rather than
    // returning a boolean so a caller cannot forget to check the answer.
    function assertXlsx() {
        var got = window.XLSX && window.XLSX.version;
        if (!window.XLSX) throw new Error('The spreadsheet engine has not loaded yet.');
        if (got !== XLSX_REQUIRED) {
            throw new Error('The spreadsheet engine is version ' + got + ' but this tool '
                + 'requires ' + XLSX_REQUIRED + '. Reload the page and try again.');
        }
    }
    // One message for every way the load can fail, since from the user's side they
    // are the same problem and none of them is their fault.
    function xlsxLoadFailed(err) {
        console.error('mapper.js: XLSX did not load -', err && err.message ? err.message : err);
        var box = document.getElementById('uploadBox');
        if (box) {
            markUploadBox(box, false);
            dressUploadBox(box);
        }
        var note = document.getElementById('uploadNote'); if (note) note.style.display = '';
        var dl = document.getElementById('download-container'); if (dl) dl.style.display = 'flex';
        alert('The spreadsheet engine could not be loaded, so the file cannot be read.\n\n'
            + 'Please reload the page and try again. If it keeps happening, click Get Support.');
    }

    // The upload templates live in the repository and are served by GitHub Pages beside
    // this file, so changing one is a commit rather than a re-upload to GHL's media
    // library. One per SW analysis type, and the Analytics template shared by every
    // brand whose run reads the same columns: SW, Databasey, and Alford and
    // HeyFundraiser without the cloud deck.
    //
    // A cloud-deck run reads columns the others do not, and a template asks only for
    // what its run uses - nobody should hunt down data that goes nowhere (Duke,
    // 20 Dec 2026). Alford's deck reads Lifetime Giving and Relationship Manager;
    // HF's reads Lifetime Giving alone. tools/add_upload_columns.js builds all three
    // Analytics variants from the original.
    //
    // sector-selection.js carries the same two lines, because it offers the download
    // before mapper.js has loaded and mapper.js has to work without it on the test
    // pages. Keep them in step; they are bumped as a pair anyway.
    var TEMPLATE_BASE = 'https://alteonsolutions.github.io/mapper-scripts/templates/';
    function templateUrl() {
        return TEMPLATE_BASE + (isStaffing ? 'SW-Interim-Staffing'
            : isDevelopmentAssessment ? 'SW-Development-Assessment'
            : isCampaignCounsel ? 'SW-Campaign-Counsel'
            : CLOUD_DECK && isAlford ? 'Alford-Cloud'
            : CLOUD_DECK && isHF ? 'HF-Cloud'
            : 'Analytics') + '-Data-Upload-Template.xlsx';
    }
    // Databasey is the default/fallback brand; Alford now requires an explicit ?brand=alford match.
    // Kellogg has been retired (removed as a brand entirely).
    var themeColor = isSW ? '#00386c' : isHF ? '#56153C' : isAlford ? '#2c5f5d' : '#4F788D';
    var themeColorHover = isSW ? '#004f99' : isHF ? '#79385F' : isAlford ? '#3d7672' : '#5d8fa5';
    var themeColorLight = isSW ? 'rgba(0, 56, 108, 0.1)' : isHF ? 'rgba(86, 21, 60, 0.1)' : isAlford ? 'rgba(44, 95, 93, 0.1)' : 'rgba(79, 120, 141, 0.1)';
    var themeColorShadow = isSW ? 'rgba(0, 56, 108, 0.3)' : isHF ? 'rgba(86, 21, 60, 0.3)' : isAlford ? 'rgba(44, 95, 93, 0.3)' : 'rgba(79, 120, 141, 0.3)';
    console.log('Mapper.js: Theme =', isSW ? 'SW (#00386c)' : isHF ? 'HF (#56153C)' : isAlford ? 'Alford (#2c5f5d)' : 'Databasey (#4F788D)');
    // Logged before anything else can fail, so a build that breaks on load still
    // says which build it is.
    var _frameTag = (function() {
        try {
            var where = window.top === window ? 'top' : 'frame';
            return where + ' ' + (location.pathname || '/') + (location.search || '');
        } catch (e) { return 'frame ?'; }
    })();
    console.log('mapper.js: running in [' + _frameTag + ']'
        + (window.top === window ? '' : ' — this page is framed'));
    console.log('%cmapper.js ' + MAPPER_VERSION + ' — built ' + MAPPER_BUILD,
                'background:' + themeColor + ';color:#fff;padding:2px 8px;border-radius:4px;font-weight:600;');

    // The two files are cached separately, so a visitor can end up holding a fresh
    // copy of one and a stale copy of the other. Today they agree on two globals and
    // nothing else, so a mismatched pair is harmless - but it would not stay harmless
    // silently, and a stale selector is otherwise invisible. Say so if they differ.
    //
    // Absence is not a mismatch: mapper.js runs on its own on the test pages, and the
    // sector is then read from ?industry= or left unset.
    if (window.SECTOR_SELECTION_VERSION && window.SECTOR_SELECTION_VERSION !== MAPPER_VERSION) {
        console.warn('mapper.js: version mismatch — sector-selection.js is '
            + window.SECTOR_SELECTION_VERSION + ' but mapper.js is ' + MAPPER_VERSION
            + '. One of the two is a cached copy; reload with cache disabled to pair them.');
    }

    // ---- Run monitoring (cloud runs only) ---------------------------------------
    // Tells Alteon's run monitor what a cloud run is doing: run_monitor.js,
    // loaded alongside and never waited on; the contract is monitor/EVENTS.md.
    // Calls queue on window.MapperRunMonitorQ until it arrives. A production
    // run gets a function that does nothing and no script is loaded, and
    // pilotgating.js holds it to that. Empty URL: nothing is sent.
    // The deployed monitor (monitor/infra/deploy.sh). A page served from this
    // machine - the tests, a local harness - leaves it out, so a test run
    // never reaches it; a test that wants a monitor names its own.
    var RUN_MONITOR_URL = 'https://mapper-runs.gentletree-33baead1.eastus2.azurecontainerapps.io';
    var runMonitor = (function () {
        var local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
        var url = CLOUD_DECK && (_urlParams.get('runmonitor') || (local ? '' : RUN_MONITOR_URL));
        if (!url) return function () {};
        try {
            var q = window.MapperRunMonitorQ = window.MapperRunMonitorQ || [];
            q.url = url; q.serial = MAPPER_VERSION; q.brand = isAlford ? 'alford' : 'hf';
            var s = document.createElement('script');
            s.src = XLSX_URL.replace(/vendor\/.*$/, 'run_monitor.js') + '?v=' + encodeURIComponent(MAPPER_VERSION);
            s.async = true;
            (document.head || document.documentElement).appendChild(s);
        } catch (e) {}
        return function () { try { window.MapperRunMonitorQ.push(arguments); } catch (e) {} };
    })();

    // ---- The benchmark record (cloud runs only) ------------------------------
    // What a finished cloud run tells the run monitor about the client for
    // benchmarking (BENCHMARKING.md; the contract is monitor/EVENTS.md,
    // "Benchmark records"). Figures and context only: no name, email, file
    // name, address or donor's figure. run_monitor.js adds the run's id, brand
    // and whether it is a test, and sends it.
    var BENCH_SECTOR = { arts: 'arts_culture', environmental: 'environmental', education: 'education',
        communityfoundation: 'family_foundation', healthcare: 'healthcare', humanservices: 'human_services',
        religion: 'religion', associations: 'associations' };
    var US_STATES = ('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH '
        + 'NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');
    // Full names too, lowercased, in the same order as the codes.
    var US_STATE_NAMES = ('alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|'
        + 'district of columbia|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|'
        + 'maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|'
        + 'new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|'
        + 'pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|'
        + 'washington|west virginia|wisconsin|wyoming').split('|');
    function usState(v) {
        var raw = String(v == null ? '' : v).trim(), code = raw.toUpperCase().replace(/\./g, '');
        if (US_STATES.indexOf(code) >= 0) return code;
        var at = US_STATE_NAMES.indexOf(raw.toLowerCase().replace(/\s+/g, ' '));
        return at >= 0 ? US_STATES[at] : '';
    }
    // The state most of the client's donors live in (Duke, 23 Dec 2026: no
    // intake field). Counted over donors who gave in the window, from the
    // same State column the maps read. '' when no donor has a US state.
    function benchmarkState(cons) {
        try {
            var st = cons.columns.indexOf('State'), tg = cons.columns.indexOf('Total Giving');
            if (st < 0) return '';
            var count = {}, best = '', most = 0;
            cons.rows.forEach(function (r) {
                if (tg >= 0 && !(Number(r[tg]) > 0)) return;
                var code = usState(r[st]);
                if (!code) return;
                count[code] = (count[code] || 0) + 1;
                if (count[code] > most) { most = count[code]; best = code; }
            });
            return best;
        } catch (e) { return ''; }
    }
    // The published percentiles' address, and the sector and state that pick
    // the client's group, for the pipeline to fetch and choose from. null on
    // a run that reports to no monitor - every production run, and a page on
    // this machine unless a test names its own monitor.
    function benchmarkSource() {
        try {
            var q = window.MapperRunMonitorQ;
            if (!CLOUD_DECK || !q || !q.url) return null;
            return { url: String(q.url).replace(/\/+$/, '') + '/benchmarks.json',
                     sector: BENCH_SECTOR[detectIndustry()] || '',
                     state: lastComputeResult ? benchmarkState(lastComputeResult.constituent) : '' };
        } catch (e) { return null; }
    }
    function benchmarkRecord(out) {
        var values = out.values || {};
        var start = Number(values.FYStartMonthNumber);
        var rec = {
            state: lastComputeResult ? benchmarkState(lastComputeResult.constituent) : '',
            fyEndMonth: start >= 1 && start <= 12 ? (start === 1 ? 12 : start - 1) : undefined,
            years: out.benchmarkYears || []
        };
        var sector = BENCH_SECTOR[detectIndustry()];
        if (sector) rec.sector = sector;
        return rec;
    }

    // ---- Submission diagnostics ------------------------------------------------
    // The submit button spins until the page navigates away, so a stall anywhere in
    // build -> encode -> POST looks identical to "still working".
    // This records each step with timings and surfaces errors that are otherwise only
    // visible in the console. Counts, sizes and timings only - never donor data or
    // file contents, so the report is safe for a client to paste into an email.
    var MapperDiag = (function() {
        var steps = [], t0 = null, box = null, statusEl = null, listEl = null, done = false;
        function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
        function fmt(ms) { return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s'; }
        function heap() {
            try { if (window.performance && performance.memory && performance.memory.usedJSHeapSize)
                return Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB'; } catch (e) {}
            return null;
        }
        function ensureBox() {
            if (box) return box;
            var anchor = document.getElementById('customSubmitBtn');
            if (!anchor) return null;
            box = document.createElement('div');
            box.id = 'mapperDiagBox';
            box.style.cssText = 'margin:14px auto 0;max-width:640px;border:1px solid #d1d5db;border-radius:8px;'
                + 'background:#f9fafb;padding:12px 14px;font-size:13px;color:#374151;text-align:left;line-height:1.5;';
            box.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">'
                + '<strong id="mapperDiagStatus" style="font-size:13px;color:' + themeColor + ';">Starting…</strong>'
                + '<button type="button" id="mapperDiagCopy" style="border:1px solid #d1d5db;background:#fff;border-radius:6px;'
                + 'padding:4px 10px;font-size:12px;cursor:pointer;color:#374151;">Copy diagnostics</button></div>'
                + '<div id="mapperDiagList" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#4b5563;"></div>';
            (anchor.parentNode || document.body).insertBefore(box, anchor.nextSibling);
            statusEl = box.querySelector('#mapperDiagStatus');
            listEl = box.querySelector('#mapperDiagList');
            box.querySelector('#mapperDiagCopy').addEventListener('click', function() {
                var btn = this, txt = report();
                function ok() { btn.textContent = 'Copied ✓'; setTimeout(function() { btn.textContent = 'Copy diagnostics'; }, 2000); }
                if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, fallback);
                else fallback();
                function fallback() {
                    var ta = document.createElement('textarea');
                    ta.value = txt; ta.style.cssText = 'position:fixed;top:-1000px;';
                    document.body.appendChild(ta); ta.select();
                    try { document.execCommand('copy'); ok(); } catch (e) { btn.textContent = 'Press Ctrl+C'; ta.style.cssText = 'width:100%;height:120px;'; }
                    setTimeout(function() { if (ta.parentNode) ta.parentNode.removeChild(ta); }, 100);
                }
            });
            return box;
        }
        // A clean submission has nothing worth reading, so the panel stays out of the
        // way until something goes wrong. Steps are recorded from the start either
        // way, so whatever led up to a snag is all there the moment it appears.
        var revealed = false;
        function reveal() {
            if (revealed) return;
            revealed = true;
            ensureBox();
            render();
        }
        function render() {
            if (!revealed || !ensureBox()) return;
            var html = '';
            for (var i = 0; i < steps.length; i++) {
                var s = steps[i];
                var color = s.level === 'error' ? '#b91c1c' : s.level === 'warn' ? '#b45309' : '#4b5563';
                html += '<div style="color:' + color + ';">' + (s.level === 'error' ? '✕ ' : s.level === 'warn' ? '! ' : '• ')
                      + s.label + (s.detail ? ' — ' + s.detail : '')
                      + ' <span style="color:#9ca3af;">[' + fmt(s.at) + ']</span></div>';
            }
            listEl.innerHTML = html;
        }
        function setStatus(text, level) {
            if (!revealed || !ensureBox()) return;
            statusEl.textContent = text;
            statusEl.style.color = level === 'error' ? '#b91c1c' : level === 'warn' ? '#b45309' : themeColor;
            if (level === 'error') { box.style.borderColor = '#fca5a5'; box.style.background = '#fef2f2'; }
        }
        function padLeft(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }
        function add(label, detail, level) {
            if (t0 === null) t0 = now();
            steps.push({ label: label, detail: detail || '', at: now() - t0, level: level || 'info' });
            runMonitor('diag', level || 'info', label, detail || '');
            render();
        }
        function report() {
            var lines = [];
            lines.push('Mapper submission diagnostics');
            lines.push('version: ' + MAPPER_VERSION + ' (built ' + MAPPER_BUILD + ')');
            lines.push('brand: ' + (isSW ? 'SW' : isHF ? 'HF' : isAlford ? 'Alford' : 'Databasey')
                     + (isSimpleFlow ? ' / ' + (isStaffing ? 'staffing' : isDevelopmentAssessment ? 'developmentassessment' : 'campaigncounsel') : ''));
            lines.push('when: ' + new Date().toISOString());
            lines.push('browser: ' + navigator.userAgent);
            if (heap()) lines.push('js heap in use: ' + heap());
            lines.push('');
            for (var i = 0; i < steps.length; i++) {
                var s = steps[i];
                lines.push((s.level === 'error' ? 'ERROR ' : s.level === 'warn' ? 'WARN  ' : '      ')
                         + padLeft(fmt(s.at), 8) + '  ' + s.label + (s.detail ? ' - ' + s.detail : ''));
            }
            return lines.join('\n');
        }
        // Redirecting on success tears this panel off the screen before anyone can
        // read it. Mirror the report somewhere that survives the navigation first -
        // the console for a live session, sessionStorage for afterwards.
        function persist() {
            var txt = report();
            try { console.log('--- mapper diagnostics ---\n' + txt); } catch (e) {}
            try { sessionStorage.setItem('mapperDiagReport', txt); } catch (e) {}
        }
        // A clean run has nothing worth reading, so it redirects on its own. A run
        // that recorded a warning waits for a click instead, so whoever submitted
        // can read the note - or copy it - before the page goes away.
        // What a run that stopped puts in front of the person it stopped for.
        //
        // The panel on its own is a wall of timings, and "use Copy diagnostics
        // and send it to support" leaves them to work out who support is and
        // what to paste. One button sends it instead.
        //
        // It is still a button rather than an automatic post. A run that
        // stopped belongs to the person in front of it, and a client who has
        // just watched their donor file fail should be the one who decides
        // that an account of it leaves their browser.
        function offerToSend() {
            if (!ensureBox() || box.querySelector('#mapperDiagSend')) return;
            var bar = document.createElement('div');
            bar.style.cssText = 'margin-top:12px;padding-top:12px;border-top:1px solid #e5e7eb;';
            bar.innerHTML =
                '<div style="font-size:13px;color:#b45309;margin-bottom:10px;line-height:1.5;">'
                + 'Something went wrong, and nothing was sent. Press the button below and we will '
                + 'look at it - it sends the detail to <strong>' + SUPPORT_EMAIL + '</strong>.'
                + (PA_DIAG_URL ? '' : ' It copies the detail and opens a message for you to send.')
                + '</div>'
                + '<button type="button" id="mapperDiagSend" style="border:0;background:' + themeColor
                + ';color:#fff;border-radius:6px;padding:9px 20px;font-size:13px;font-weight:600;'
                + 'cursor:pointer;">Send diagnostics</button>';
            box.appendChild(bar);
            box.querySelector('#mapperDiagSend').addEventListener('click', function () {
                var btn = this, txt = report();
                var brand = isSW ? 'SW' : isHF ? 'HF' : isAlford ? 'Alford' : 'Databasey';
                var subject = 'Mapper diagnostics - ' + brand + ' - ' + MAPPER_VERSION;
                var spent = function (label) {
                    btn.textContent = label;
                    btn.disabled = true;
                    btn.style.opacity = '.75';
                };
                // Handing it over by hand: the clipboard write has to happen
                // inside the click or Safari and Firefox refuse it, and the
                // mail window is opened after for the same reason. The report
                // goes on the clipboard rather than into the mailto because a
                // mailto long enough to carry a full run is silently truncated
                // by some mail clients, and a truncated diagnostic is worse
                // than none.
                var byHand = function (why) {
                    copyText(txt);
                    window.location.href = 'mailto:' + SUPPORT_EMAIL
                        + '?subject=' + encodeURIComponent(subject + (why ? ' (' + why + ')' : ''))
                        + '&body=' + encodeURIComponent('The detail is on my clipboard - pasting it below.\n\n');
                    spent('Copied - paste it into the message');
                };
                if (!PA_DIAG_URL) return byHand('');
                btn.textContent = 'Sending…';
                btn.disabled = true;
                fetch(PA_DIAG_URL, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'text/plain;charset=utf-8',
                        'x-subject': encodeURIComponent(subject),
                        'x-form-source': brand,
                        'x-mapper-version': MAPPER_VERSION
                    },
                    body: txt
                }).then(function (res) {
                    if (res.ok) spent('Sent - thank you');
                    // A failed send is the one thing that must not end here:
                    // the run has already gone wrong, and losing the account of
                    // why is the whole cost. Falls back to the hand route, and
                    // says in the subject that it had to.
                    else { btn.disabled = false; byHand('send failed, HTTP ' + res.status); }
                }, function () { btn.disabled = false; byHand('send failed'); });
            });
        }

        // Clipboard, with the fallback the copy button already needed.
        function copyText(txt) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(txt).catch(stuffIntoTextarea);
            } else stuffIntoTextarea();
            function stuffIntoTextarea() {
                var ta = document.createElement('textarea');
                ta.value = txt; ta.style.cssText = 'position:fixed;top:-1000px;';
                document.body.appendChild(ta); ta.select();
                try { document.execCommand('copy'); } catch (e) {}
                document.body.removeChild(ta);
            }
        }

        function holdForContinue(onContinue) {
            reveal();
            if (!ensureBox()) { onContinue(); return; }
            setStatus('Submitted — review the notes below, then continue', 'warn');
            if (box.querySelector('#mapperDiagContinue')) return;
            var bar = document.createElement('div');
            bar.style.cssText = 'margin-top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;';
            bar.innerHTML = '<button type="button" id="mapperDiagContinue" style="border:0;background:' + themeColor
                + ';color:#fff;border-radius:6px;padding:8px 18px;font-size:13px;cursor:pointer;">Continue</button>'
                + '<span style="font-size:12px;color:#6b7280;">Your files were received and are being processed.</span>';
            box.appendChild(bar);
            box.querySelector('#mapperDiagContinue').addEventListener('click', onContinue);
        }
        return {
            start: function() { steps = []; t0 = now(); done = false; revealed = false;
                     add('Submit clicked', heap() ? 'heap ' + heap() : ''); },
            step:  function(label, detail) { add(label, detail); setStatus(label + '…'); },
            ok:    function(label, detail) { done = true; add(label, detail); setStatus(label, 'info'); },
            // A warning is kept in the log either way. On a cloud run it does
            // not open the panel: the person submitting sees diagnostics only
            // when something stops the run (fail), not for a missing logo or
            // maps the deck goes without (Duke, December 2026). Brands still
            // on the flow keep the panel opening as it always has.
            warn:  function(label, detail) { add(label, detail, 'warn'); if (!CLOUD_DECK) reveal(); setStatus(label, 'warn'); },
            fail:  function(label, detail) { done = true; add(label, detail, 'error');
                     runMonitor('failed', label, detail || ''); reveal();
                     setStatus('Stopped — ' + label + '.', 'error');
                     persist();
                     offerToSend();
                     // The panel is the message once something has gone wrong; leaving
                     // a cheerful "Uploading…" pulsing above it reads as still running.
                     try { MapperStatus.hide(); } catch (e) {} },
            isDone: function() { return done; },
            started: function() { return t0 !== null; },
            hasWarnings: function() {
                for (var i = 0; i < steps.length; i++) if (steps[i].level === 'warn') return true;
                return false;
            },
            persist: persist,
            holdForContinue: holdForContinue,
            // Opening the panel used to be a side effect of the Continue hold,
            // and a pilot run that hands over its files on the page no longer
            // holds. The diagnostics are the point of a pilot run, so they are
            // asked for directly rather than arriving by accident.
            reveal: reveal,
            report: report
        };
    })();

    // What a cloud run shows while it works, in place of MapperStatus's single
    // line. Cloud runs only: a production run never builds this, and
    // pilotgating.js holds it to that.
    //
    // A cloud run is a few seconds of work in this browser and then, if the
    // client has addresses, minutes waiting on the map service, which reports
    // nothing until it is done. So the bar is weighted by how long each step is
    // expected to take, not by how many steps there are - equal steps would
    // race through five in two seconds and then sit still on the sixth.
    //
    // The steps show as a reel: the last one finished, faded, with a check;
    // the current one, with a pulsing dot; the next one, faded. Each step rolls
    // the reel up a row.
    //
    // "Time left" is an estimate. The maps wait is modelled as the service
    // waking up plus a rate per donor sent, and corrected by the runs this
    // browser has already made. When a run outlasts its estimate it says so
    // rather than counting below zero.
    var CloudProgress = (function () {
        if (!CLOUD_DECK) return null;

        // Starting guesses, to be corrected by real runs: about fifty seconds
        // waking the service was seen on one client, and a client with 12,000
        // addresses spends a few minutes on the Census batch geocoder. Every
        // run records what it took, in the diagnostics and in this browser,
        // and the estimate scales itself to those.
        var MAPS_WAKE_S = 45, MAPS_PER_DONOR_S = 0.012;
        var STORE = 'mapperMapsTimings';

        // est is seconds. The maps step's comes from the model above.
        var STAGES = [
            { id: 'entries',     label: 'Checking your entries',            est: 0.3 },
            { id: 'datafile',    label: 'Preparing the data file',          est: 2 },
            { id: 'numbers',     label: 'Working out the numbers',          est: 0.6 },
            { id: 'prospecting', label: isHF ? 'Building your Money Map' : 'Building the prospecting workbook', est: 0.6 },
            { id: 'template',    label: 'Fetching the deck template',       est: 3 },
            { id: 'maps',        label: 'Making the donor maps',            est: null },
            { id: 'deck',        label: 'Filling the deck',                 est: 1.5 },
            { id: 'modeling',    label: 'Building the modeling workbook',   est: 1 },
            { id: 'done',        label: 'Ready to download',                est: 0 }
        ];
        // MapperStatus's lines, as they arrive on a cloud run. The three
        // ignored ones are instant, or say something the pipeline's own steps
        // say better.
        var FROM_LINE = { 'Checking Your Entries': 'entries', 'Uploading Client Data File': 'datafile' };
        var IGNORE = { 'Uploading Client Logo': 1, 'Reviewing Client Data File': 1, 'Building the Deck': 1 };
        // The line a run falls back to when its build fails and it posts to
        // the analytics flow after all, said in the reel's own words.
        var RENAME = { 'Formatting Client Data File': 'Sending your data for processing' };
        var MIN_DWELL = 500, ROW = 26;

        var plan, cur, shown, queue, draining, pct, t0, maps, timer, box, col, fill, track, leftEl, elEl, live;
        // When the run finished, and who is waiting for the last row to show.
        var doneAt = null, onFinal = [];

        function reset() {
            plan = STAGES.map(function (s) { return { id: s.id, label: s.label, est: s.est }; });
            cur = -1; shown = -1; queue = []; draining = false; pct = 0; t0 = Date.now();
            doneAt = null; onFinal = [];
            maps = { sentAt: null, donors: null, back: false, est: null };
        }
        reset();

        function readTimings() {
            try { return JSON.parse(localStorage.getItem(STORE) || '[]') || []; } catch (e) { return []; }
        }
        function baseMaps(n) { return MAPS_WAKE_S + (n || 0) * MAPS_PER_DONOR_S; }
        // How far off the starting guesses this browser's runs have been: the
        // median of actual over guessed, kept within reason so one odd run
        // cannot send the estimate somewhere silly.
        function mapsFactor() {
            var r = readTimings().map(function (t) { return t.s / baseMaps(t.n); })
                .filter(function (x) { return x > 0 && isFinite(x); }).sort(function (a, b) { return a - b; });
            if (!r.length) return 1;
            var m = r[Math.floor(r.length / 2)];
            return Math.max(0.25, Math.min(5, m));
        }
        function estOf(s) {
            if (s.id !== 'maps') return s.est;
            if (maps.est === null) maps.est = baseMaps(maps.donors === null ? 1500 : maps.donors) * mapsFactor();
            return maps.est;
        }
        function idx(id) { for (var i = 0; i < plan.length; i++) if (plan[i].id === id) return i; return -1; }

        function ensure() {
            if (box) return true;
            var anchor = document.getElementById('customSubmitBtn');
            if (!anchor) return false;
            if (!document.getElementById('mapper-cloud-progress-style')) {
                var st = document.createElement('style');
                st.id = 'mapper-cloud-progress-style';
                st.textContent =
                    '#mapperCloudProgress{max-width:400px;margin:16px auto 0;font-family:Roboto,sans-serif;}'
                  + '#mapperCloudProgress .cp-rot{height:' + (ROW * 3) + 'px;overflow:hidden;margin-bottom:10px;'
                  + '-webkit-mask-image:linear-gradient(to bottom,rgba(0,0,0,.25) 0,#000 34%,#000 66%,rgba(0,0,0,.25) 100%);'
                  + 'mask-image:linear-gradient(to bottom,rgba(0,0,0,.25) 0,#000 34%,#000 66%,rgba(0,0,0,.25) 100%);}'
                  + '#mapperCloudProgress .cp-col{transition:transform .5s cubic-bezier(.22,.9,.3,1.15);}'
                  + '#mapperCloudProgress .cp-col.instant,#mapperCloudProgress .cp-col.instant .cp-row{transition:none;}'
                  + '#mapperCloudProgress .cp-row{height:' + ROW + 'px;display:flex;align-items:center;justify-content:center;'
                  + 'gap:9px;font-size:13px;color:#9ca3af;opacity:.6;white-space:nowrap;transition:opacity .4s,color .4s;}'
                  + '#mapperCloudProgress .cp-ic{width:14px;flex:none;display:inline-flex;justify-content:center;}'
                  + '#mapperCloudProgress .cp-det{font-size:11.5px;font-weight:400;color:#9ca3af;}'
                  + '#mapperCloudProgress .cp-row.done{color:#4b5563;}'
                  + '#mapperCloudProgress .cp-row.done .cp-ic::before{content:"\\2713";color:' + themeColor + ';font-weight:700;font-size:12px;}'
                  + '#mapperCloudProgress .cp-row.next .cp-ic::before{content:"";width:7px;height:7px;border-radius:50%;border:1.5px solid #c4c4c4;}'
                  + '#mapperCloudProgress .cp-row.now{opacity:1;color:' + themeColor + ';font-weight:600;font-size:14px;}'
                  + '#mapperCloudProgress .cp-row.now .cp-ic::before{content:"";width:8px;height:8px;border-radius:50%;'
                  + 'background:' + themeColor + ';animation:mapperCpPulse 1.1s ease-in-out infinite;}'
                  + '#mapperCloudProgress .cp-row.now.final .cp-ic::before{content:"\\2713";width:auto;height:auto;'
                  + 'background:none;animation:none;color:' + themeColor + ';font-weight:700;font-size:13px;}'
                  + '@keyframes mapperCpPulse{0%,100%{opacity:.3;transform:scale(.7)}50%{opacity:1;transform:scale(1)}}'
                  + '#mapperCloudProgress .cp-track{height:8px;background:#ececec;border-radius:99px;overflow:hidden;}'
                  + '#mapperCloudProgress .cp-fill{height:100%;width:0;background:' + themeColor + ';border-radius:99px;'
                  + 'transition:width .6s ease;position:relative;}'
                  + '#mapperCloudProgress .cp-fill.wait::after{content:"";position:absolute;inset:0;border-radius:99px;'
                  + 'background:repeating-linear-gradient(-45deg,rgba(255,255,255,.22) 0 8px,transparent 8px 16px);'
                  + 'background-size:22px 22px;animation:mapperCpStripe 1s linear infinite;}'
                  + '@keyframes mapperCpStripe{to{background-position:22px 0}}'
                  + '#mapperCloudProgress .cp-sub{display:flex;justify-content:space-between;margin-top:7px;font-size:12px;'
                  + 'color:#6b7280;font-variant-numeric:tabular-nums;}'
                  + '#mapperCloudProgress .cp-left.slow{color:#92400e;}'
                  + '#mapperCloudProgress .cp-el{color:#9ca3af;}'
                  + '#mapperCloudProgress .cp-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);}'
                  + '@media (prefers-reduced-motion: reduce){#mapperCloudProgress *{transition:none!important;animation:none!important;}}';
                document.head.appendChild(st);
            }
            box = document.createElement('div');
            box.id = 'mapperCloudProgress';
            box.innerHTML = '<div class="cp-rot"><div class="cp-col"></div></div>'
                + '<div class="cp-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Building your files">'
                + '<div class="cp-fill"></div></div>'
                + '<div class="cp-sub"><span class="cp-left"></span><span class="cp-el"></span></div>'
                + '<span class="cp-live" aria-live="polite"></span>';
            (anchor.parentNode || document.body).insertBefore(box, anchor.nextSibling);
            col = box.querySelector('.cp-col'); fill = box.querySelector('.cp-fill');
            track = box.querySelector('.cp-track'); leftEl = box.querySelector('.cp-left');
            elEl = box.querySelector('.cp-el'); live = box.querySelector('.cp-live');
            drawRows();
            return true;
        }

        // The rows, redrawn when the plan changes - a run with no maps loses
        // that row, a fallback to the analytics flow gains its own - and put
        // back where they were without rolling.
        function drawRows() {
            if (!col) return;
            col.className = 'cp-col instant';
            col.innerHTML = '<div class="cp-row"></div>' + plan.map(function (s, i) {
                return '<div class="cp-row' + (i === plan.length - 1 ? ' final' : '') + '" data-stage="' + s.id + '">'
                     + '<span class="cp-ic"></span><span class="cp-nm"></span><span class="cp-det"></span></div>';
            }).join('');
            var rows = col.querySelectorAll('.cp-row[data-stage]');
            plan.forEach(function (s, i) { rows[i].querySelector('.cp-nm').textContent = s.label; });
            paintRows(true);
        }
        function paintRows(instant) {
            if (!col) return;
            var rows = col.querySelectorAll('.cp-row[data-stage]');
            for (var i = 0; i < rows.length; i++) {
                rows[i].classList.toggle('done', i < shown);
                rows[i].classList.toggle('now', i === shown);
                rows[i].classList.toggle('next', i > shown);
                rows[i].querySelector('.cp-det').textContent =
                    (i === shown && plan[i].id === 'maps' && maps.donors !== null)
                        ? maps.donors.toLocaleString('en-US') + ' donors' : '';
            }
            col.style.transform = 'translateY(' + (-Math.max(0, shown) * ROW) + 'px)';
            if (instant) { void col.offsetHeight; col.className = 'cp-col'; }
            if (shown >= 0 && live) live.textContent = plan[shown].label;
        }

        // Steps can arrive faster than they can be read, so each is held on
        // screen for a moment. That delays only what is shown; the run goes
        // on underneath at full speed.
        function pump() {
            if (!queue.length) { draining = false; return; }
            draining = true;
            var id = queue.shift(), i = idx(id);
            if (i > shown) { shown = i; paintRows(false); }
            if (shown >= plan.length - 1) {
                queue = []; draining = false; tick(); stop();
                var waiting = onFinal; onFinal = [];
                waiting.forEach(function (f) { f(); });
                return;
            }
            setTimeout(pump, MIN_DWELL);
        }
        function stop() { if (timer) { clearInterval(timer); timer = null; } }
        function advance(id) {
            var i = idx(id);
            if (i < 0 || i <= cur) return;
            // The clock starts with the first step, which is the submit click -
            // not when the page loaded, which would count the mapping too.
            if (cur < 0) t0 = Date.now();
            cur = i;
            if (plan[i].id === 'maps') plan[i].startedAt = Date.now();
            if (!ensure()) return;
            queue.push(id);
            if (!draining) pump();
            tick();
            if (!timer) timer = setInterval(tick, 500);
        }
        function dropStage(id) {
            var i = idx(id);
            if (i < 0 || i <= cur) return;
            plan.splice(i, 1);
            drawRows();
        }

        function fmtClock(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60); }
        function fmtLeft(s) {
            if (s <= 10) return 'a few seconds left';
            if (s < 60) return 'about ' + Math.ceil(s / 10) * 10 + ' seconds left';
            var m = Math.round(s / 60);
            return 'about ' + m + ' minute' + (m === 1 ? '' : 's') + ' left';
        }

        // The bar and the time left, from the estimates. The bar only ever
        // moves forward: a better estimate arriving mid-run changes how fast
        // it goes, never where it is.
        function tick() {
            if (!box || cur < 0) return;
            var now = Date.now(), last = plan.length - 1;
            var total = 0, before = 0;
            for (var i = 0; i < last; i++) { total += estOf(plan[i]); if (i < cur) before += estOf(plan[i]); }
            var s = plan[cur], frac = 0, left = 0, slow = false, waiting = false, known = true;
            if (shown >= last) {
                pct = 100;
            } else {
                var est = estOf(s);
                if (s.id === 'maps') {
                    // Timed from when the donors were sent, which overlaps the
                    // template fetch, not from when the row came up.
                    var el = (now - (maps.sentAt || s.startedAt || now)) / 1000;
                    frac = Math.min(0.95, 1 - Math.exp(-el / (0.55 * est)));
                    left = est - el;
                    slow = left <= 0;
                    waiting = true;
                } else {
                    frac = 0.4;
                    left = est * (1 - frac);
                }
                for (var j = cur + 1; j < last; j++) left += estOf(plan[j]);
                // Until the donors are counted the maps estimate is a guess
                // about a client of no particular size; say nothing rather
                // than a number that changes a moment later.
                if (idx('maps') > cur && maps.donors === null) known = false;
                pct = Math.max(pct, Math.min(99, total ? 100 * (before + frac * est) / total : 0));
            }
            fill.style.width = pct.toFixed(1) + '%';
            fill.classList.toggle('wait', waiting);
            track.setAttribute('aria-valuenow', String(Math.round(pct)));
            leftEl.className = 'cp-left' + (slow ? ' slow' : '');
            leftEl.textContent = shown >= last ? ''
                : slow ? 'Taking longer than usual \u2013 still working'
                : !known ? 'Working out the time left'
                : fmtLeft(left);
            elEl.textContent = fmtClock((now - t0) / 1000);
        }

        return {
            // From MapperStatus: its own lines, as a cloud run sets them.
            line: function (text) {
                runMonitor('line', text);
                if (IGNORE[text]) return;
                if (FROM_LINE[text]) { advance(FROM_LINE[text]); return; }
                // Anything else is a turn the plan did not expect - the
                // fallback to the analytics flow after a failed build - so it
                // takes the rest of the reel.
                plan = plan.slice(0, cur + 1).concat([{ id: 'x' + plan.length, label: RENAME[text] || text, est: 3 },
                                                      { id: 'done', label: 'Submitted', est: 0 }]);
                drawRows();
                advance(plan[cur + 1].id);
            },
            // From the pipeline's own steps.
            stage: function (info) {
                var st = info && info.stage;
                if (!st) return;
                runMonitor('stage', info);
                if (st === 'maps-sent') {
                    maps.sentAt = Date.now(); maps.donors = info.addresses || 0; maps.est = null;
                } else if (st === 'template') {
                    // The donors are sent before the template is fetched, so a
                    // run that has not sent them by now is not making maps.
                    if (maps.sentAt === null) dropStage('maps');
                    advance('template');
                } else if (st === 'template-done') {
                    if (maps.sentAt !== null && !maps.back) advance('maps');
                } else if (st === 'maps-back') {
                    maps.back = true;
                    var took = (Date.now() - maps.sentAt) / 1000, guess = estOf({ id: 'maps' });
                    try {
                        var t = readTimings();
                        t.push({ n: maps.donors, s: Math.round(took) });
                        localStorage.setItem(STORE, JSON.stringify(t.slice(-12)));
                    } catch (e) {}
                    runMonitor('maps', maps.donors, took, guess);
                    MapperDiag.step('Donor maps timing', Math.round(took) + ' s for ' + maps.donors
                        + ' donors - the estimate was ' + Math.round(guess) + ' s');
                } else if (st === 'maps-none') {
                    dropStage('maps');
                } else {
                    advance(st);
                }
            },
            // The last row joins the queue like any other, so a quick run
            // still shows the steps before it rather than jumping to the end.
            done: function (text) {
                if (!ensure()) return;
                var last = plan.length - 1;
                if (text) {
                    plan[last].label = text;
                    col.querySelectorAll('.cp-row[data-stage]')[last].querySelector('.cp-nm').textContent = text;
                }
                if (cur >= last) return;
                cur = last;
                doneAt = Date.now();
                tick();
                queue.push(plan[last].id);
                if (!draining) pump();
            },
            // How long the run took, from the submit click to done().
            elapsed: function () { return ((doneAt || Date.now()) - t0) / 1000; },
            // Once the last row has had a moment on screen, the reel folds
            // away: a finished run with a full bar still under it reads as
            // one still going. Resolves once it has gone, for the files to
            // take its place.
            collapse: function () {
                return new Promise(function (resolve) {
                    function fold() {
                        if (!box) return resolve();
                        var el = box;
                        var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                        if (still) { el.parentNode && el.parentNode.removeChild(el); box = null; col = null; return resolve(); }
                        el.style.overflow = 'hidden';
                        el.style.maxHeight = el.offsetHeight + 'px';
                        el.style.transition = 'max-height .45s ease, opacity .3s ease, margin-top .45s ease';
                        void el.offsetHeight;
                        el.style.maxHeight = '0px'; el.style.opacity = '0'; el.style.marginTop = '0px';
                        setTimeout(function () {
                            el.parentNode && el.parentNode.removeChild(el);
                            if (box === el) { box = null; col = null; }
                            resolve();
                        }, 480);
                    }
                    var hold = function () { setTimeout(fold, 1100); };
                    if (box && shown >= plan.length - 1) hold();
                    else if (box) onFinal.push(hold);
                    else resolve();
                });
            },
            hide: function () {
                stop();
                if (box) { box.parentNode && box.parentNode.removeChild(box); box = null; col = null; }
                reset();
            }
        };
    })();

    // What the person submitting sees while they wait. Deliberately separate from
    // MapperDiag: that one records timings and sizes for support and stays hidden
    // unless something goes wrong, which leaves a spinner and no explanation on a
    // submission that takes a minute. One line, no detail beneath it - enough to
    // show it has not hung, without narrating internals.
    var MapperStatus = (function() {
        var box = null, dot = null, main = null;
        function ensure() {
            if (box) return box;
            var anchor = document.getElementById('customSubmitBtn');
            if (!anchor) return null;
            if (!document.getElementById('mapper-status-style')) {
                var st = document.createElement('style');
                st.id = 'mapper-status-style';
                st.textContent = '@keyframes mapperPulse{0%,100%{opacity:.3;transform:scale(.75)}'
                               + '50%{opacity:1;transform:scale(1)}}';
                document.head.appendChild(st);
            }
            box = document.createElement('div');
            box.id = 'mapperSubmitStatus';
            box.style.cssText = 'margin:14px auto 0;text-align:center;line-height:1.45;';
            box.innerHTML = '<div style="display:inline-flex;align-items:center;gap:9px;font-size:13.5px;'
                + 'font-weight:600;color:' + themeColor + ';">'
                + '<span id="mapperStatusDot" style="width:7px;height:7px;border-radius:50%;flex:none;'
                + 'background:' + themeColor + ';animation:mapperPulse 1.1s ease-in-out infinite;"></span>'
                + '<span id="mapperStatusMain"></span></div>';
            (anchor.parentNode || document.body).insertBefore(box, anchor.nextSibling);
            dot  = box.querySelector('#mapperStatusDot');
            main = box.querySelector('#mapperStatusMain');
            return box;
        }
        function write(text, pulsing) {
            if (!ensure()) return;
            box.style.display = '';
            main.textContent = text;
            dot.style.animation = pulsing ? 'mapperPulse 1.1s ease-in-out infinite' : 'none';
            dot.style.opacity = '1';
        }
        // Most of these steps take milliseconds - only the compute and the POST take
        // real time - so written straight to the page they would flash past unread
        // and the line would look like it was glitching rather than progressing.
        // Queue them and hold each one long enough to be read. This delays only the
        // display; the work carries on underneath at full speed.
        var MIN_DWELL = 650, queue = [], draining = false;
        function pump() {
            if (!queue.length) { draining = false; return; }
            draining = true;
            write(queue.shift(), true);
            setTimeout(pump, MIN_DWELL);
        }
        // A cloud run shows CloudProgress instead. The calls below are the
        // same on both paths, so the submission code does not need to know.
        if (CloudProgress) return {
            set:   function(text) { CloudProgress.line(text); },
            done:  function(text) { CloudProgress.done(text); },
            hide:  function() { CloudProgress.hide(); },
            stage: function(info) { CloudProgress.stage(info); }
        };
        return {
            set:  function(text) { queue.push(text); if (!draining) pump(); },
            // The final state jumps the queue: it is followed by a redirect, and
            // anything still waiting to be shown would be cut off by it anyway.
            done: function(text) { queue = []; draining = false; write(text, false); },
            hide: function() { queue = []; draining = false; if (box) box.style.display = 'none'; },
            stage: function() {}
        };
    })();

    // Surface errors that would otherwise only appear in the console. A submission that
    // dies here is exactly the case where the spinner never stops.
    window.addEventListener('error', function(e) {
        if (MapperDiag.started() && !MapperDiag.isDone())
            MapperDiag.fail('Script error', (e && e.message ? e.message : 'unknown')
                + (e && e.filename ? ' (' + String(e.filename).split('/').pop() + ':' + e.lineno + ')' : ''));
    });
    window.addEventListener('unhandledrejection', function(e) {
        if (MapperDiag.started() && !MapperDiag.isDone())
            MapperDiag.fail('Unhandled error', (e && e.reason && e.reason.message) ? e.reason.message : String(e && e.reason));
    });

    // Client-side-only guardrail against accidental wrong-brand submissions (e.g. someone
    // on /alfordanalytics submitting with an unrelated email). NOT real access control -
    // mapper.js and this check run entirely in the visitor's browser and can be bypassed by
    // anyone with basic technical knowledge (devtools, or POSTing PA_TRIGGER_URL directly,
    // which is already embedded client-side). null = no restriction for that brand.
    var ALL_TENANT_EMAIL_DOMAINS = ['getdatabasey.com', 'heyfundraiser.com'];
    var emailDomainAllowlist = isAlford ? ['alford.com'].concat(ALL_TENANT_EMAIL_DOMAINS)
        : isSW ? ['schultzwilliams.com'].concat(ALL_TENANT_EMAIL_DOMAINS)
        : null; // Databasey, HF: any email address
    var emailGateBrandLabel = isAlford ? 'Alford' : isSW ? 'SW' : '';

    function emailGateMessage() {
        var primaryDomain = emailDomainAllowlist[0]; // brand's own domain, listed first above
        return 'This form is reserved for ' + emailGateBrandLabel + ' clients and requires an email ending in '
            + '@' + primaryDomain + '. If you think this is a mistake, click the Get Support button.';
    }

    function isEmailDomainAllowed(email) {
        if (!emailDomainAllowlist) return true;
        var domain = (email || '').trim().toLowerCase().split('@')[1] || '';
        for (var i = 0; i < emailDomainAllowlist.length; i++) {
            if (domain === emailDomainAllowlist[i].toLowerCase()) return true;
        }
        return false;
    }

    // Apply theme to CSS variables so static CSS in HTML also picks up the color.
    // Always applied now — Databasey is a real (default) brand too, not just "no theme".
    document.documentElement.style.setProperty('--theme-color', themeColor);
    document.documentElement.style.setProperty('--theme-color-hover', themeColorHover);
    
    var workbook = null;
    // The uploaded file itself, kept so a verbatim copy can be archived. Holding the
    // File is nearly free - the browser already has the bytes on disk and only reads
    // them when asked - and it is a perfect record in a way no re-serialisation is.
    var uploadedFile = null;
    var uploadIconSvg = '<svg width="46" height="46" viewBox="0 0 46 46" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:46px;height:46px;display:block;margin:0 auto;"><rect x="3" y="3" width="40" height="40" rx="20" fill="#F2F4F7"></rect><rect x="3" y="3" width="40" height="40" rx="20" stroke="#F9FAFB" stroke-width="6"></rect><path fill-rule="evenodd" clip-rule="evenodd" d="M20.9167 16.3334C17.9252 16.3334 15.5 18.7585 15.5 21.7501C15.5 23.2425 16.1025 24.5926 17.0795 25.5732C17.4043 25.8992 17.4034 26.4268 17.0773 26.7517C16.7513 27.0765 16.2237 27.0756 15.8988 26.7495C14.6233 25.4693 13.8334 23.7012 13.8334 21.7501C13.8334 17.8381 17.0047 14.6667 20.9167 14.6667C23.454 14.6667 25.6787 16.0013 26.9288 18.003C29.8376 18.0973 32.1667 20.485 32.1667 23.4167C32.1667 25.0991 31.3987 26.6028 30.1974 27.595C29.8425 27.8881 29.3172 27.838 29.0242 27.4831C28.7311 27.1282 28.7812 26.603 29.1361 26.3099C29.9705 25.6208 30.5 24.581 30.5 23.4167C30.5 21.3457 28.8211 19.6667 26.75 19.6667C26.2803 19.6667 25.8332 19.422 25.5872 19.0046C24.6441 17.4042 22.905 16.3334 20.9167 16.3334ZM22.4108 22.4108C22.7362 22.0854 23.2639 22.0854 23.5893 22.4108L26.9226 25.7442C27.2481 26.0696 27.2481 26.5972 26.9226 26.9227C26.5972 27.2481 26.0696 27.2481 25.7441 26.9227L23.8334 25.0119V30.5001C23.8334 30.9603 23.4603 31.3334 23 31.3334C22.5398 31.3334 22.1667 30.9603 22.1667 30.5001V25.0119L20.256 26.9227C19.9305 27.2481 19.4029 27.2481 19.0775 26.9227C18.752 26.5972 18.752 26.0696 19.0775 25.7442L22.4108 22.4108Z" fill="#2c3345FF"></path></svg>';
    var giftAppeals = [];
    // Recorded as the workbook is read, so the All Done card can say what is about
    // to be sent without re-walking the data.
    var uploadedGiftCount = 0, uploadedConstituentCount = 0;
    var specialEventSkipped = false;
    var spotlightSkipped = false;
    var constituentTypes = [];
    var spotlightSourceData = [];
    // An event's revenue is split two ways on the 2.0 deck's spotlight slides.
    var EVENT_REVENUE_KINDS = ['Gift', 'Sponsorship'];
    var categories = [];
    var mappings = {};
    var spotlightMappings = {};
    var constituentMappings = {};
    var giftTypeMappings = {};
    var currentIndex = 0;
    var spotlightCurrentIndex = 0;
    var constituentCurrentIndex = 0;
    var giftTypeCurrentIndex = 0;
    var hasUsedPrevious = false;
    var spotlightHasUsedPrevious = false;
    var constituentHasUsedPrevious = false;
    var giftTypeHasUsedPrevious = false;
    var currentStep = 0;
    var selectedIndustryType = null;
    var solicitors = [];
    var selectedSolicitors = {};
    var solicitorSelectionDone = false;
    // The names in the Constituent Data sheet's Relationship Manager column.
    // A name there means the donor sits in that person's portfolio, so the one
    // column answers both "is this donor in a portfolio" and "how many
    // managers are there" - but only for the managers still carrying one. A
    // name deselected below is cleared from every cell that holds it, which
    // takes those donors out of the portfolio count along with it.
    // What the pilot build produced, waiting for the all-done card.
    var pendingDeliverables = null;
    var relationshipManagers = [];
    var activeManagers = {};
    var managerSelectionDone = false;
    var constituentMappingSkipped = false;
    var giftTypeMappingSkipped = false;
    var pledgeStatusMappingSkipped = false;
    var appealCategories = [];
    var appealCategoryMappings = {};
    var appealCategoryCurrentIndex = 0;
    var appealCategoryHasUsedPrevious = false;
    var appealCategorySkipped = false;

    var constituentCategories = [
        'Individual', 'Organization', 'Government', 'Foundation',
        'Estate', 'Family Foundation', 'Corporation'
    ];

    var giftTypeCategories = ['Cash', 'Pledge', 'Pledge Payment'];
    var giftTypes = [];

    var pledgeStatusCategories = [
        { label: 'Active',               desc: 'Pledge is open and on schedule' },
        { label: 'Fulfilled',            desc: 'Paid in full' },
        { label: 'Partially Fulfilled',  desc: 'Some payments received, balance remaining and on schedule' },
        { label: 'Past Due',             desc: 'Payment(s) missed, pledge still considered collectible' },
        { label: 'Cancelled',            desc: 'Donor or org cancelled before any payment' },
        { label: 'Written Off',          desc: 'Uncollectible balance closed out' },
        { label: 'On Hold',              desc: 'Paused intentionally (e.g., donor death, dispute, renegotiation)' }
    ];
    var pledgeStatuses = [];
    var pledgeStatusMappings = {};
    var pledgeStatusCurrentIndex = 0;
    var pledgeStatusHasUsedPrevious = false;

    var spotlightConfig = null;

    var industryParamMap = {
        'arts': 'arts', 'arts_culture': 'arts', 'Arts & Culture': 'arts',
        'environmental': 'environmental', 'Environmental': 'environmental',
        'education': 'education', 'Education': 'education',
        'communityfoundation': 'communityfoundation', 'family_foundation': 'communityfoundation',
        'Community Foundation': 'communityfoundation', 'Family Foundation': 'communityfoundation',
        'healthcare': 'healthcare', 'Healthcare': 'healthcare',
        'humanservices': 'humanservices', 'human_services': 'humanservices', 'Human Services': 'humanservices',
        'religion': 'religion', 'Religion': 'religion',
        'associations': 'associations', 'Associations & National Organizations': 'associations'
    };

    var industryDisplayLabels = {
        'arts': 'Arts & Culture', 'environmental': 'Environmental', 'education': 'Education',
        'communityfoundation': 'Community Foundation', 'healthcare': 'Healthcare',
        'humanservices': 'Human Services', 'religion': 'Religion',
        'associations': 'Associations & National Organizations'
    };

    var industryImageIds = {
        'image-FRdTKXvCKw': 'arts', 'image-jmRsaBRUt0': 'environmental',
        'image-mPaKkFsRIc': 'education', 'image-LAJZMp0Uz7': 'communityfoundation',
        'image-I9s-xC-hNO': 'healthcare', 'image-Ki-dn13age': 'humanservices',
        'image-7Zvkl8xveW': 'religion'
    };

    // Inline browser-compatible port of analytics_compute.js (mirrors the Node module for regression_test.js)
    var computeAnalytics = (function() {
        var _EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
        var _DAY_MS = 86400000;
        function _excelSerialToDate(n) { return new Date(_EXCEL_EPOCH_MS + Math.round(n * _DAY_MS)); }
        function _toDate(v) {
            var d = null;
            if (v === null || v === undefined || v === '') return null;
            if (v instanceof Date) d = isNaN(v.getTime()) ? null : v;
            else if (typeof v === 'number') d = _excelSerialToDate(v);
            else if (typeof v === 'string') {
                var s = v.trim(); if (s === '') return null;
                if (!isNaN(Number(s))) d = _excelSerialToDate(Number(s));
                else { var p = new Date(s); d = isNaN(p.getTime()) ? null : p; }
            }
            if (d && d.getUTCFullYear() < 1900) return null;
            return d;
        }
        function _fyOf(date, fyStart) { var y = date.getUTCFullYear(), m = date.getUTCMonth() + 1; return (fyStart === 1) ? y : (m >= fyStart ? y + 1 : y); }
        function _round2(x) { return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }
        function _normId(v) { if (v === null || v === undefined) return null; if (typeof v === 'number') return String(v); return String(v).trim().toLowerCase(); }
        // A 'Deceased?' cell is read the way a person fills in a column whose name ends in
        // a question mark: blank means no, and anything they bothered to type means yes -
        // including a date of death, which is what a client is most likely to put there.
        // Only an explicit negative reads as not-deceased, so a stray mark does not quietly
        // put someone back on a solicitation list. An absent column means nobody is marked,
        // which keeps files uploaded before the column existed working exactly as they did.
        var _NOT_DECEASED = { '': 1, 'no': 1, 'n': 1, 'false': 1, 'f': 1, '0': 1, 'none': 1, 'n/a': 1, 'na': 1, '-': 1, '--': 1 };
        function _isDeceased(v) {
            if (v === null || v === undefined) return false;
            if (typeof v === 'boolean') return v;
            if (typeof v === 'number') return v !== 0;
            return !_NOT_DECEASED[String(v).trim().toLowerCase()];
        }
        var _TYPE_MAP = { 'Bequest': 'Bequests', 'Estate': 'Bequests', 'Individual': 'Individuals', 'Foundation': 'Foundations', 'Family Foundation': 'Foundations', 'Corporation': 'Corporations', 'Organization': 'Corporations', 'Government': '' };
        var _MONTHS = { january:1, february:2, march:3, april:4, may:5, june:6, july:7, august:8, september:9, october:10, november:11, december:12, jan:1, feb:2, mar:3, apr:4, jun:6, jul:7, aug:8, sep:9, sept:9, oct:10, nov:11, dec:12 };
        function _monthNum(v) {
            if (typeof v === 'number' && v >= 1 && v <= 12) return v;
            var s = String(v).trim().toLowerCase();
            if (_MONTHS[s]) return _MONTHS[s];
            var n = Number(s); if (n >= 1 && n <= 12) return n;
            throw new Error('Unrecognized FY Start Month: ' + v);
        }
        function _deriveYearParams(giftRows, fyStartMonth, today) {
            var fyStart = _monthNum(fyStartMonth), t = today || new Date(), fys = [];
            for (var i = 0; i < giftRows.length; i++) { var d = _toDate(giftRows[i][1]); if (d) fys.push(_fyOf(d, fyStart)); }
            if (!fys.length) throw new Error('deriveYearParams: no valid gift dates');
            fys.sort(function(a, b) { return a - b; });
            var minFY = fys[0], maxFY = fys[fys.length - 1];
            var secondSmallest = fys.length > 1 ? fys[1] : fys[0];
            var ty = t.getUTCFullYear(), tm = t.getUTCMonth() + 1;
            var currentFY = (fyStart === 1 || tm < fyStart) ? ty : ty + 1;
            var endYear = Math.min(maxFY, currentFY - 1);
            var startRaw = (minFY === 1900) ? secondSmallest : minFY;
            var startYear = Math.max(startRaw, endYear - 9);
            var dataYears = Math.max(1, endYear - startYear + 1);
            return { fyStartMonth: fyStart, endYear: endYear, dataYears: dataYears };
        }
        function _retention(prev, cur, year, fgdfy) {
            var pb = prev === null, cb = cur === null;
            if (pb && cb) return 'Non-Donor';
            if (!pb && prev > 0 && cb) return 'Lost';
            if (fgdfy === year) return 'New Donor';
            if (pb && !cb && cur > 0 && fgdfy !== null && fgdfy < year) return 'Recovered';
            if (!pb && !cb && prev === cur) return 'Retained';
            var gt = (pb && !cb) ? true : (!pb && cb) ? false : (prev > cur);
            return gt ? 'Retained - Decrease' : 'Retained - Increase';
        }
        function _computeAnalytics(giftRows, consRows, params) {
            var fyStart = _monthNum(params.fyStartMonth);
            var endYear = params.endYear, dataYears = params.dataYears;
            if (endYear == null || dataYears == null) { var dp = _deriveYearParams(giftRows, fyStart, params.today); endYear = dp.endYear; dataYears = dp.dataYears; }
            var threshold = params.threshold, doDJ = params.donorJourney !== false;
            var years = []; for (var y0 = endYear - dataYears + 1; y0 <= endYear; y0++) years.push(y0);
            // Donor Journey anchors on "Year5" (the 6th slot in the reported window, matching the
            // template's positional ConstituentData[Year5] reference) - a donor active 5 years before
            // the end of the reported window, whose giving history through end-of-data can then be
            // charted. That requires a full 6-year window (indices 0..5); with fewer years there's no
            // meaningful history to show, so leave it blank for everyone rather than reaching outside
            // the reported window into fuller raw history (the PPT automation deletes the slide when
            // there's nothing to populate it with).
            var djYear = (params.donorJourneyYear != null) ? params.donorJourneyYear
                : (years.length >= 6 ? years[5] : null);
            // A cloud run stops at the last full fiscal year: gifts after endYear
            // count toward nothing. See analytics_compute.js, which this mirrors.
            var lastFullYearOnly = !!params.lastFullYearOnly;
            var G = giftRows.map(function(r, src) {
                var cid = _normId(r[0]), date = _toDate(r[1]);
                var amt = (r[2] === '' || r[2] == null || isNaN(Number(r[2]))) ? 0 : Number(r[2]);
                return { cid: cid, date: date, amt: amt, type: r[3], event: r[4], spot: r[5], fy: date ? _fyOf(date, fyStart) : null, src: src };
            }).filter(function(g) { return !(lastFullYearOnly && g.fy !== null && g.fy > endYear); });
            var tot = {}, minFyMap = {}, minDateMap = {}, matFull = {}, gpyKey = {};
            for (var gi = 0; gi < G.length; gi++) {
                var g = G[gi]; if (g.cid === null) continue;
                tot[g.cid] = (tot[g.cid] || 0) + g.amt;
                if (g.fy !== null) {
                    if (!(g.cid in minFyMap) || g.fy < minFyMap[g.cid]) minFyMap[g.cid] = g.fy;
                    if (!matFull[g.cid]) matFull[g.cid] = {};
                    matFull[g.cid][g.fy] = (matFull[g.cid][g.fy] || 0) + g.amt;
                    var gpk = g.cid + '|' + g.fy; gpyKey[gpk] = (gpyKey[gpk] || 0) + 1;
                }
                if (g.date) { var gt2 = g.date.getTime(); if (!(g.cid in minDateMap) || gt2 < minDateMap[g.cid]) minDateMap[g.cid] = gt2; }
            }
            var djSum = {};
            if (doDJ && djYear !== null) { for (var dji = 0; dji < G.length; dji++) { var dg = G[dji]; if (dg.cid !== null && dg.fy === djYear) djSum[dg.cid] = (djSum[dg.cid] || 0) + dg.amt; } }
            function _givingFor(cid, year) {
                var m = matFull[cid]; if (!m) return null;
                var v = m[year]; if (v === undefined) return null;
                v = _round2(v); return v === 0 ? null : v;
            }
            var consFgdMap = {}, consTypeMap = {}, consIdSet = {};
            // One row per Constituent ID, keyed on the ID and nothing else.
            //
            // Exports routinely carry a Constituent Data row per transaction rather than
            // per donor, repeating the contact ID with a different description each time.
            // One real file had 8,225 rows for 1,622 donors. Every one of those rows
            // carries that donor's full per-year totals, because the totals are computed
            // per ID - so anything summing a year column counts the same giving over and
            // over. That file's deck reported $16.6M raised against $934K of real gifts.
            //
            // Names are deliberately not consulted. The duplicate rows disagree about
            // names precisely because the name describes the gift rather than the person
            // ("Tim Stokes YEA 12/30/2020"), so matching on them would merge nothing and
            // splitting on them would keep every duplicate.
            //
            // First row wins, matching the First Gift Date and Constituent Type already
            // taken from the first sighting. Nothing numeric is lost: the year values are
            // derived per ID, so every duplicate row of an ID carries identical totals.
            var C = [];
            for (var ci = 0; ci < consRows.length; ci++) {
                var r = consRows[ci], cid = _normId(r[0]);
                if (cid in consIdSet) continue;
                var fgd = _toDate(r[3]);
                consFgdMap[cid] = fgd; consTypeMap[cid] = r[2]; consIdSet[cid] = true;
                C.push({ row: r, cid: cid, fgd: fgd });
            }
            // Lifetime Giving and Relationship Manager are the deck pilot's, and only
            // its Beyond the Totals panel reads them. Off by default so every other
            // submission produces the sheet it always has, column for column.
            var withExtras = !!params.includeLifetimeAndManager;
            var consCols = ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date', 'Board Member?', 'Street Address', 'City', 'State', 'Zip Code', 'First Gift Date FY', 'Total Giving'];
            for (var yi = 0; yi < years.length; yi++) { consCols.push(String(years[yi])); if (yi > 0) consCols.push(years[yi] + ' Retention', years[yi] + ' Lift/Loss'); }
            consCols.push('Consecutive Year Donor', 'Donor Journey Donor', 'Renewals', 'Major Gift Prospect', 'Lapsed Major Donors', 'Mid-Level Giving Prospect', 'Planned Giving Prospect', 'Deceased?');
            // Last, so every index counted forward from column A still lands where
            // it did. Both pass through in the client's own words: Lifetime Giving
            // may reach back further than the window this file covers, which is why
            // it is worth asking for, and Relationship Manager is a name, a "Yes" or
            // a code - only blank-or-not is ever read.
            if (withExtras) consCols.push('Lifetime Giving', 'Relationship Manager');
            // Drop constituents absent from Gift Data. Ports the DeleteExtraConstituents
            // macro's =COUNTIF('Gift Data'!$A:$A,A2)=0 -> delete rule. That macro ran on the
            // data file *after* this script produced it, so the gift-side aggregates above
            // are deliberately built pre-filter; only the constituent output is pruned.
            // Every derived sheet below reads consOut, so each inherits the filter.
            var giftCidSet = Object.create(null);
            for (var _gci = 0; _gci < G.length; _gci++) { if (G[_gci].cid !== null) giftCidSet[G[_gci].cid] = true; }
            // Constituents with at least one gift inside the reported window. Used to trim the
            // output below: the template only ever shows these `years`, and every prospect flag
            // reads window years only, so a constituent with no in-window giving carries blank
            // year columns and cannot qualify for any flag or donor sheet. Dropping them is
            // output-only - all aggregates above (Total Giving, First Gift Date fallback, gifts
            // per year) are still built from the FULL gift history, so no reported number moves.
            var windowStart = years[0];
            var windowCidSet = Object.create(null);
            for (var _wci = 0; _wci < G.length; _wci++) {
                var _wg = G[_wci];
                if (_wg.cid === null || _wg.fy === null) continue;
                if (_wg.fy >= windowStart && _wg.fy <= endYear) windowCidSet[_wg.cid] = true;
            }
            var consOut = C.filter(function(c) { return c.cid !== null && (c.cid in giftCidSet) && (c.cid in windowCidSet); }).map(function(c) {
                var cid = c.cid, fgdfy;
                if (c.fgd === null) fgdfy = (cid in minFyMap) ? minFyMap[cid] : null;
                else { var fy_y = c.fgd.getUTCFullYear(), fy_m = c.fgd.getUTCMonth() + 1; fgdfy = (fyStart === 1) ? fy_y : (fy_m < fyStart ? fy_y : fy_y + 1); }
                var totalGiving = _round2(tot[cid] || 0);
                var giving = {}; for (var yi2 = 0; yi2 < years.length; yi2++) giving[years[yi2]] = _givingFor(cid, years[yi2]);
                var ret = {}, ll = {};
                for (var ri = 1; ri < years.length; ri++) {
                    var ry = years[ri], rr = _retention(giving[years[ri-1]], giving[ry], ry, fgdfy); ret[ry] = rr;
                    var llv = '';
                    if (rr.indexOf('Retained -') === 0) llv = (giving[years[ri-1]] === null || giving[ry] === null) ? '' : _round2(giving[ry] - giving[years[ri-1]]);
                    else if (rr === 'Lost') llv = (giving[years[ri-1]] === null) ? '' : _round2(-giving[years[ri-1]]);
                    else if (rr === 'Recovered') llv = (giving[ry] === null) ? '' : _round2(giving[ry]);
                    ll[ry] = llv;
                }
                var w5 = years.slice(-5);
                var consecutive = (w5.length === 5 && w5.every(function(y) { return giving[y] !== null; })) ? 'Yes' : '';
                var donorJourney = '';
                if (doDJ && djYear !== null) donorJourney = (_givingFor(cid, djYear) !== null) ? 'Yes' : '';
                var w4 = years.slice(-4), lastY = years[years.length - 1];
                // block = the 4 raw giving values for Year7:Year10, matching the template's
                // COUNTIFS(Year7:Year10, ">=500", "<"&Threshold) exactly. Lift/Loss (year-over-year
                // change) is a different metric and must NOT be mixed in here — a donor whose giving
                // merely fluctuated through this dollar range isn't the same as one who actually gave
                // at that level, and counting both inflates Major Gift Prospect / Lapsed Major Donors
                // with false positives (confirmed: was 149 vs the correct 90 on one real dataset).
                var block = [];
                for (var bi = 0; bi < w4.length; bi++) block.push(giving[w4[bi]]);
                var cntMid = 0, cntMaj = 0;
                for (var bci = 0; bci < block.length; bci++) { var bv = block[bci]; if (bv != null && bv !== '') { if (bv >= 500 && bv < threshold) cntMid++; if (bv >= threshold) cntMaj++; } }
                var y9_10 = (w4.length >= 2) ? (giving[w4[w4.length-2]] !== null || giving[w4[w4.length-1]] !== null) : (giving[lastY] !== null);
                var majorProspect = (cntMid >= 3 && y9_10) ? 'Yes' : '';
                var lapsed = (giving[lastY] !== null && giving[lastY] < threshold && cntMaj > 0) ? 'Yes' : '';
                var renewals = (giving[lastY] !== null && giving[lastY] >= threshold) ? 'Yes' : '';
                var allnb4 = w4.length > 0, wmin = Infinity, wmax = -Infinity;
                for (var wi = 0; wi < w4.length; wi++) { var wv = giving[w4[wi]]; if (wv === null) allnb4 = false; else { if (wv < wmin) wmin = wv; if (wv > wmax) wmax = wv; } }
                var midlevel = (allnb4 && wmin >= 250 && wmax < 1000) ? 'Yes' : '';
                var planned = (w5.length === 5);
                for (var pi = 0; pi < w5.length; pi++) { var pv = giving[w5[pi]]; if (pv === null || !(pv > 0)) planned = false; }
                var plannedGiving = planned ? 'Yes' : '';
                var out = c.row.slice(0, 9);
                out.push(fgdfy, totalGiving);
                for (var oi = 0; oi < years.length; oi++) { out.push(giving[years[oi]] === null ? '' : giving[years[oi]]); if (oi > 0) out.push(ret[years[oi]], ll[years[oi]]); }
                // Prospecting is a list of people to approach, so a donor marked deceased
                // carries no prospect flag - nobody should be reported as a major gift
                // prospect after they have died. Their giving is left alone on purpose: it
                // is a matter of record, and removing it would understate what the
                // organisation actually raised. Consecutive Year Donor and Donor Journey
                // Donor describe past behaviour rather than an ask, so they stand too.
                var dead = _isDeceased(c.row[9]);
                if (dead) out.push(consecutive, donorJourney, '', '', '', '', '');
                else out.push(consecutive, donorJourney, renewals, majorProspect, lapsed, midlevel, plannedGiving);
                // Reported as Yes or blank rather than echoing the cell, so it matches
                // every other flag here and says plainly why a row carries none.
                out.push(dead ? 'Yes' : '');
                if (withExtras) out.push(c.row[10] == null ? '' : c.row[10], c.row[11] == null ? '' : c.row[11]);
                return out;
            });
            var giftCols = ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift Type', 'Event', 'Spotlights', 'Gifts Per Year', 'Gift Month', 'Gift FY', 'Donor Journey Donor', 'FGD', 'National Breakdown', 'Event Revenue Type'];
            // Gifts older than the reported window are dropped from the OUTPUT only. The template
            // can only ever show `years` (10 FY max), so pre-window rows are pure file weight - on a
            // real client that was 33,684 of 44,488 rows (76%), and GenerateGivingCircles copies the
            // whole workbook through a save/reopen/save cycle before deleting Gift Data from the copy.
            // Post-window (current, incomplete FY) and blank/unparseable-date rows are kept: they are
            // recent or unclassifiable, not stale. Every aggregate above was built from the full set,
            // so Total Giving stays lifetime and the First Gift Date fallback still sees old gifts.
            var giftOut = G.map(function(g, idx) {
                var gpy = g.fy !== null ? gpyKey[g.cid + '|' + g.fy] : '';
                var month = g.date ? g.date.getUTCMonth() + 1 : '';
                var fy2 = g.fy === null ? '' : g.fy;
                var dj2 = (doDJ && (djSum[g.cid] || 0) > 0) ? 'Yes' : '';
                var fgd2;
                if (g.cid in consIdSet) fgd2 = consFgdMap[g.cid];
                else fgd2 = (g.cid in minDateMap) ? new Date(minDateMap[g.cid]) : null;
                var fgd2Serial = fgd2 ? Math.round((fgd2.getTime() - _EXCEL_EPOCH_MS) / _DAY_MS) : null;
                var t2 = consTypeMap[g.cid];
                var nat = _TYPE_MAP.hasOwnProperty(t2) ? _TYPE_MAP[t2] : 'Individuals';
                var raw = giftRows[g.src];
                // raw[6] is the kind of event revenue - gift or sponsorship -
                // which only means anything where raw[4] names an event.
                return [raw[0], raw[1], raw[2], raw[3], raw[4], raw[5], gpy, month, fy2, dj2, fgd2Serial, nat,
                        raw[4] ? (raw[6] || '') : ''];
            }).filter(function(row, idx) {
                // map is 1:1 with G, so idx still indexes G here.
                var _fy = G[idx].fy;
                return _fy === null || _fy >= windowStart;
            });
            // ---- Donor / Prospect sheet outputs ----
            // Column index helpers into a consOut row (0-based):
            //   years[0] giving  -> 11
            //   years[k] giving  -> 3k+9  (k >= 1)
            //   years[k] ret     -> 3k+10 (k >= 1)
            //   flag cols base   -> 3n+9  (n = years.length)
            //     +0 Consecutive Year Donor, +1 DJ, +2 Renewals, +3 Major Gift Prospect,
            //     +4 Lapsed Major Donors, +5 Mid-Level, +6 Planned Giving
            var _n = years.length;
            var _gIdx = function(k) { return k === 0 ? 11 : 3 * k + 9; };
            var _rIdx = function(k) { return 3 * k + 10; };
            var _fBase = 3 * _n + 9;
            var _F_CON = _fBase, _F_REN = _fBase + 2, _F_MGP = _fBase + 3,
                _F_LMD = _fBase + 4, _F_MID = _fBase + 5, _F_PLN = _fBase + 6;
            var _lK = _n - 1;
            var _endGIdx = _gIdx(_lK);
            var _endRIdx = _lK >= 1 ? _rIdx(_lK) : null;
            var _prevGIdx = _lK >= 1 ? _gIdx(_lK - 1) : null;

            var _idNameCols = ['Constituent ID', 'Constituent Name'];
            var _flagRows = function(fi) {
                return consOut.filter(function(r) { return r[fi] === 'Yes'; })
                    .map(function(r) { return [r[0], r[1]]; });
            };

            // All Donors: gave in EndYear
            var allDonorsCols = ['Constituent ID', 'Constituent Name', 'Street Address', 'City', 'State', 'Zip Code', 'Giving'];
            var allDonorsRows = consOut
                .filter(function(r) { return r[_endGIdx] !== '' && r[_endGIdx] !== null; })
                .map(function(r) { return [r[0], r[1], r[5], r[6], r[7], r[8], r[_endGIdx]]; });

            // Major Donors: gave more than the threshold in EndYear.
            //
            // Known inconsistency, left alone on purpose - see the same comment
            // in analytics_compute.js, which this mirrors. Mid-level, lapsed,
            // renewals and the deck's gift-level charts all count a gift of
            // exactly the threshold as major; this list does not.
            //
            // Changed to >= and changed back, because this is the compute the
            // live mapper runs and nothing about the current process should
            // move while the browser pipeline is being tested against it.
            var majorDonorsRows = consOut
                .filter(function(r) { return r[_endGIdx] !== '' && r[_endGIdx] !== null && r[_endGIdx] > threshold; })
                .map(function(r) { return [r[0], r[1], r[5], r[6], r[7], r[8], r[_endGIdx]]; });

            // Decreased Giving Donors
            var decreasedCols = ['Constituent ID', 'Constituent Name',
                String(endYear - 1) + ' Giving', String(endYear) + ' Giving', 'Loss'];
            var decreasedRows = (_endRIdx !== null && _prevGIdx !== null)
                ? consOut.filter(function(r) { return r[_endRIdx] === 'Retained - Decrease'; })
                    .map(function(r) {
                        var prev = r[_prevGIdx] !== '' ? r[_prevGIdx] : null;
                        var cur  = r[_endGIdx]  !== '' ? r[_endGIdx]  : null;
                        var loss = (prev !== null && cur !== null) ? _round2(cur - prev) : '';
                        return [r[0], r[1], prev !== null ? prev : '', cur !== null ? cur : '', loss];
                    })
                : [];

            // Consecutive Giving Donors: last up-to-5 years of giving
            var _c5k = [];
            for (var _k = Math.max(0, _lK - 4); _k <= _lK; _k++) _c5k.push(_k);
            var consecCols = ['Constituent ID', 'Constituent Name'].concat(
                _c5k.map(function(k) { return String(years[k]) + ' Giving'; }));
            var consecRows = consOut
                .filter(function(r) { return r[_F_CON] === 'Yes'; })
                .map(function(r) {
                    return [r[0], r[1]].concat(_c5k.map(function(k) { return r[_gIdx(k)] !== '' ? r[_gIdx(k)] : ''; }));
                });

            // All Prospects: constituents with at least one prospect flag = "Yes"
            var allProspectsCols = ['Constituent ID', 'Constituent Name',
                'Renewals', 'Major Gift Prospect', 'Lapsed Major Donors',
                'Mid-Level Giving Prospect', 'Planned Giving Prospect'];
            var allProspectsRows = consOut
                .filter(function(r) {
                    return r[_F_REN] === 'Yes' || r[_F_MGP] === 'Yes' || r[_F_LMD] === 'Yes' ||
                           r[_F_MID] === 'Yes' || r[_F_PLN] === 'Yes';
                })
                .map(function(r) {
                    return [r[0], r[1], r[_F_REN] || '', r[_F_MGP] || '', r[_F_LMD] || '',
                            r[_F_MID] || '', r[_F_PLN] || ''];
                });

            return {
                gift:                    { columns: giftCols,          rows: giftOut },
                constituent:             { columns: consCols,          rows: consOut },
                allDonors:               { columns: allDonorsCols,     rows: allDonorsRows },
                majorDonors:             { columns: allDonorsCols,     rows: majorDonorsRows },
                allProspects:            { columns: allProspectsCols,  rows: allProspectsRows },
                renewals:                { columns: _idNameCols,       rows: _flagRows(_F_REN) },
                majorGiftProspects:      { columns: _idNameCols,       rows: _flagRows(_F_MGP) },
                lapsedMajorDonors:       { columns: _idNameCols,       rows: _flagRows(_F_LMD) },
                midLevelProspects:       { columns: _idNameCols,       rows: _flagRows(_F_MID) },
                plannedGivingProspects:  { columns: _idNameCols,       rows: _flagRows(_F_PLN) },
                decreasedGivingDonors:   { columns: decreasedCols,     rows: decreasedRows },
                consecutiveGivingDonors: { columns: consecCols,        rows: consecRows },
            };
        }
        return _computeAnalytics;
    })();

    function detectIndustry() {
        console.log('=== Starting Industry Detection ===');
        
        var urlParams = new URLSearchParams(window.location.search);
        var industryParam = urlParams.get('industry');
        if (industryParam && industryParamMap[industryParam]) {
            console.log('✓ DETECTED from URL param:', industryParamMap[industryParam]);
            return industryParamMap[industryParam];
        }

        try {
            if (window.parent && window.parent !== window && window.parent.selectedIndustryKey) {
                var parentKey = window.parent.selectedIndustryKey;
                if (industryParamMap[parentKey]) {
                    console.log('✓ DETECTED from parent window:', industryParamMap[parentKey]);
                    return industryParamMap[parentKey];
                }
            }
        } catch (e) { console.log('Cannot access parent window'); }

        if (window.selectedIndustryKey && industryParamMap[window.selectedIndustryKey]) {
            console.log('✓ DETECTED from global var:', industryParamMap[window.selectedIndustryKey]);
            return industryParamMap[window.selectedIndustryKey];
        }
        
        // METHOD 4: Legacy image detection - only use if exactly ONE image is visible
        var visibleImages = [];
        for (var imageId in industryImageIds) {
            if (industryImageIds.hasOwnProperty(imageId)) {
                var img = document.getElementById(imageId);
                if (img) {
                    var style = window.getComputedStyle(img);
                    var rect = img.getBoundingClientRect();
                    if (style.display !== 'none' && style.visibility !== 'hidden' &&
                        parseFloat(style.opacity) > 0 && rect.width > 0 && rect.height > 0) {
                        visibleImages.push(industryImageIds[imageId]);
                    }
                }
            }
        }
        if (visibleImages.length === 1) {
            console.log('✓ DETECTED from single visible image:', visibleImages[0]);
            return visibleImages[0];
        } else if (visibleImages.length > 1) {
            console.log('Multiple industry images visible (' + visibleImages.length + '), skipping image detection');
        }
        
        console.log('✗ No industry detected');
        return null;
    }


    // A logo larger than this is almost certainly the wrong file.
    var LOGO_MAX_BYTES = 12 * 1024 * 1024;


    // The logo now comes from an input mapper.js renders and owns, so there is
    // nothing to hunt for: read it, or say plainly that none was chosen. The
    // capture-on-change listener is gone with it - our input is never cleared out
    // from under us the way GHL's uploader cleared its own.
    function getLogoFile() {
        var input = document.getElementById('mapper-logo');
        var file = input && input.files && input.files[0];
        if (!file) return { file: null, how: 'no logo was chosen' };
        if (file.size > LOGO_MAX_BYTES) {
            return { file: null, how: 'the chosen file is ' + Math.round(file.size / 1048576) + ' MB, too large for a logo' };
        }
        return { file: file, how: 'from the logo field' };
    }


    window.addEventListener('message', function(event) {
        var data = event.data;
        if (data && data.type === 'setIndustryType' && data.value) {
            console.log('Received industry via postMessage:', data.value);
            selectedIndustryType = data.value;
        }
        // Respond with mappingBoxLabel position for outer page scroll
        if (data && data.type === 'getMapperBoxTop') {
            var el = document.getElementById('uploadTitle') || document.getElementById('mappingBoxLabel') || document.getElementById('mappingBox');
            if (el) {
                var offsetTop = el.getBoundingClientRect().top + window.pageYOffset;
                window.parent.postMessage({ type: 'mapperBoxTop', offsetTop: offsetTop }, '*');
            }
        }
    });

    function setSpotlightConfig(industry) {
        if (industry === 'arts') {
            spotlightConfig = { type: 'giftAppeal', title: 'Map Spotlights', categories: ['Tickets', 'Season Ticket Holders', 'Skip'], completionText: 'You have successfully mapped all Gift Appeals to spotlight categories.' };
        } else if (industry === 'education') {
            spotlightConfig = { type: 'giftAppeal', title: 'Map Spotlights', categories: ['Alumni', 'Parent & Grandparent', 'Skip'], completionText: 'You have successfully mapped all Gift Appeals to spotlight categories.' };
        } else if (industry === 'communityfoundation') {
            spotlightConfig = { type: 'constituentType', title: 'Map Spotlights', categories: ['Donor', 'Fundholder', 'Skip'], completionText: 'You have successfully mapped all Constituent Types to spotlight categories.' };
        } else if (industry === 'healthcare') {
            spotlightConfig = { type: 'constituentType', title: 'Map Spotlights', categories: ['Patient', 'Physician', 'Skip'], completionText: 'You have successfully mapped all Constituent Types to spotlight categories.' };
        } else if (industry === 'associations') {
            spotlightConfig = { type: 'constituentType', title: 'Map Spotlights', categories: ['Members', 'Chapters', 'Skip'], completionText: 'You have successfully mapped all Constituent Types to spotlight categories.' };
        }
        if (spotlightConfig) console.log('✓ Spotlight config:', spotlightConfig.type, spotlightConfig.categories);
        else console.log('No spotlight config for:', industry);
    }

    function initializeStepTracker() {
        var stepTracker = document.getElementById('stepTracker');
        if (!stepTracker) return;
        var stepLabels = [];
        if (isSimpleFlow) {
            if (isStaffing && solicitors.length > 0) stepLabels.push('Solicitor Selection');
            else if (isDevelopmentAssessment && appealCategories.length > 0) stepLabels.push('Appeals Category Mapping');
            else if (isCampaignCounsel && pledgeStatuses.length > 0) stepLabels.push('Pledge Status Mapping');
            if (!constituentMappingSkipped) stepLabels.push('Constituent Type Mapping');
            if (!giftTypeMappingSkipped) stepLabels.push('Gift Type Mapping');
        } else {
            if (!specialEventSkipped) stepLabels.push('Special Event Mapping');
            if (!spotlightSkipped && spotlightConfig) stepLabels.push('Spotlight Mapping');
            if (!constituentMappingSkipped) stepLabels.push('Constituent Type Mapping');
            if (!giftTypeMappingSkipped) stepLabels.push('Gift Type Mapping');
        }
        // Last, because it is the only step that asks about people rather than
        // about the data, and because it only appears at all for a file that
        // carries the column.
        if (relationshipManagers.length) stepLabels.push('Relationship Managers');
        if (stepLabels.length === 0) { document.getElementById('stepProgress').style.display = 'none'; return; }
        var steps = stepLabels.map(function(label, i) { return { label: label, number: i + 1 }; });
        var html = '';
        for (var i = 0; i < steps.length; i++) {
            html += '<div class="step-item"><div class="step-circle">' + steps[i].number + '</div><div class="step-label">' + steps[i].label + '</div></div>';
            if (i < steps.length - 1) html += '<div class="step-connector"></div>';
        }
        stepTracker.innerHTML = html;
        var offset = 'calc(100% / ' + (steps.length * 2) + ')';
        stepTracker.style.setProperty('--tracker-offset', offset);
        document.getElementById('stepProgress').style.display = 'block';
    }

    function getStepIndex(label) {
        var tracker = document.getElementById('stepTracker');
        if (!tracker) return 0;
        var items = tracker.querySelectorAll('.step-label');
        for (var i = 0; i < items.length; i++) { if (items[i].textContent === label) return i; }
        return items.length; // past all steps → all completed
    }

    function updateStepTracker(step) {
        currentStep = step;
        var stepTracker = document.getElementById('stepTracker');
        if (!stepTracker) return;
        var items = stepTracker.querySelectorAll('.step-item');
        var circles = stepTracker.querySelectorAll('.step-circle');
        for (var i = 0; i < items.length; i++) {
            if (i === step) {
                // Current active step
                items[i].classList.add('active'); items[i].classList.remove('completed');
                circles[i].classList.add('active'); circles[i].classList.remove('completed');
                circles[i].textContent = (i+1).toString();
            } else if (i < step) {
                // Completed or skipped — both show checkmark
                items[i].classList.remove('active'); items[i].classList.add('completed');
                circles[i].classList.add('completed'); circles[i].classList.remove('active');
                circles[i].textContent = '✓';
            } else {
                // Future step — neutral
                items[i].classList.remove('active','completed');
                circles[i].classList.remove('active','completed');
                circles[i].textContent = (i+1).toString();
            }
        }
    }

    function waitForElement(selector, callback) {
        var interval = setInterval(function() {
            var el = document.querySelector(selector);
            if (el) { clearInterval(interval); callback(el); }
        }, 100);
    }

    function init() {
        renderShell();
        // Start fetching the pinned build straight away, so it is almost always
        // already in place by the time someone has filled the form and chosen a
        // file. Nothing waits on it here; the upload and submit paths do.
        xlsxReady().catch(function(err) {
            console.error('mapper.js: XLSX preload failed -', err && err.message ? err.message : err);
        });
        // Check URL params on load - if industry param exists, detect and set field
        var urlParams = new URLSearchParams(window.location.search);
        var industryParam = urlParams.get('industry');
        if (industryParam && industryParamMap[industryParam]) {
            var detected = industryParamMap[industryParam];
            selectedIndustryType = industryDisplayLabels[detected] || null;
            console.log('✓ Industry from URL on init:', detected, '(' + selectedIndustryType + ')');
            if (!isSimpleFlow) setSpotlightConfig(detected);
        }

        // Hide custom submit button until all mapping is complete
        waitForElement('#customSubmitBtn', function(btn) {
            btn.parentElement.style.display = 'none';
        });


        // Block native form submission if no file has been uploaded and processed
        waitForElement('form', function(form) {
            form.addEventListener('submit', function(e) {
                if (!workbook) {
                    e.preventDefault();
                    e.stopPropagation();
                    alert('Please upload and process your Client Data file before submitting.');
                    return false;
                }
            }, true);
        });

        // uploadTitle pre-styled in HTML

        // uploadBox pre-styled in HTML - just attach click listener
        waitForElement('#uploadBox', function(el) {
            renderClientPanel();
            el.style.cssText += ';' + UPLOAD_BOX_CSS;
            if (el.className.indexOf('mp-upload-box') === -1) el.className += ' mp-upload-box';
            dressUploadBox(el);
            el.addEventListener('click', function() { document.getElementById('fileInput').click(); });
        });

        // uploadSection pre-styled in HTML

        // Reveal mapper-container once JS is ready, then signal parent to show iframe
        waitForElement('#mapper-container', function(mc) {
            var menuWrap = mc.closest('.menu-field-wrap');
            if (menuWrap) { menuWrap.style.paddingLeft = '0'; menuWrap.style.paddingRight = '0'; }
            mc.style.visibility = 'visible';
            mc.style.padding = '0px 0px';
            mc.style.width = '713px';
            // Signal parent page that mapper is ready to be shown
            if (window.parent && window.parent !== window) {
                window.parent.postMessage({ type: 'mapperReady', mapperVersion: MAPPER_VERSION }, '*');
            }
        });

        // Listened to at once when the input is already on the page, which it
        // always is once the shell is drawn. waitForElement's first look is a
        // tenth of a second away, and a file chosen inside that gap was never
        // read: the run sat at the upload with nothing said. No client can
        // choose a file that fast through the picker, but a test can, and on a
        // slow CI runner it did (OPEN_ITEMS.md, the hang on CI).
        var fileInputNow = document.getElementById('fileInput');
        if (fileInputNow) fileInputNow.addEventListener('change', handleFileUpload);
        else waitForElement('#fileInput', function(el) { el.addEventListener('change', handleFileUpload); });

        // Create Download Template button AFTER the upload box, before the note
        waitForElement('#uploadNote', function(noteEl) {
            var downloadContainer = document.createElement('div');
            downloadContainer.id = 'download-container';
            downloadContainer.style.cssText = 'padding:0;display:flex;justify-content:center;align-items:center;margin-top:10px;margin-bottom:0;';
            var downloadBtn = document.createElement('button');
            downloadBtn.textContent = 'Download Template File';
            downloadBtn.type = 'button';
            downloadBtn.style.cssText = 'background-color:#ffffff;color:' + themeColor + ';font-family:Roboto,sans-serif;font-size:14px;font-weight:600;padding:10px 30px;border:2px solid ' + themeColor + ';border-radius:8px;cursor:pointer;display:inline-block;transition:transform 0.3s ease;';
            downloadBtn.onmouseover = function() { this.style.transform = 'translateY(-5px)'; };
            downloadBtn.onmouseout = function() { this.style.transform = 'translateY(0)'; };
            downloadBtn.addEventListener('click', function() {
                var tUrl = templateUrl();
                var filename = 'Data Upload Template.xlsx';
                fetch(tUrl)
                    .then(function(response) { return response.blob(); })
                    .then(function(blob) {
                        var link = document.createElement('a');
                        link.href = URL.createObjectURL(blob);
                        link.download = filename;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        URL.revokeObjectURL(link.href);
                    })
                    .catch(function() {
                        var link = document.createElement('a');
                        link.href = tUrl;
                        link.download = filename;
                        link.click();
                    });
            });
            downloadContainer.appendChild(downloadBtn);
            noteEl.parentNode.insertBefore(downloadContainer, noteEl);
            // Update note text
            noteEl.innerHTML = 'Note: the Client Data file <strong>must</strong> use the designated template.<br>Use the link above to download the template.';
        });
        waitForElement('#categoryInput', function(el) { el.addEventListener('keypress', function(e) { if (e.key === 'Enter') addCategory(); }); });
        waitForElement('#addCategoryBtn', function(el) { el.addEventListener('click', addCategory); });
        waitForElement('#startMappingBtn', function(el) {
            el.addEventListener('click', startMapping);
            // Move skip button into the same flex row as this button
            var skipBtn = document.getElementById('skipSpecialEventBtn');
            if (skipBtn && el.parentNode) {
                el.parentNode.appendChild(skipBtn);
                skipBtn.style.cssText = 'display:inline-block;padding:12px 32px;border-radius:8px;background:white;color:' + themeColor + ';border:1px solid ' + themeColor + ';font-size:15px;font-weight:400;cursor:pointer;font-family:Roboto,sans-serif;';
            }
        });
        waitForElement('#skipSpecialEventBtn', function(el) {
            el.addEventListener('click', function() {
                document.getElementById('categorySetup').style.display = 'none';
                specialEventSkipped = true;
                // Let the destination function set the tracker state correctly
                if (spotlightConfig) { startSpotlightMapping(); }
                else { startConstituentMapping(); }
            });
        });
        waitForElement('#startConstituentMappingBtn', function(el) { el.addEventListener('click', startConstituentMapping); });
        waitForElement('#skipSpotlightBtn', function(el) {
            el.addEventListener('click', function() {
                spotlightSkipped = true;
                document.getElementById('spotlightMappingSection').style.display = 'none';
                var ssw = document.getElementById('spotlightSkipWrapper'); if (ssw) ssw.style.display = 'none';
                startConstituentMapping();
            });
        });
        waitForElement('#startGiftTypeMappingBtn', function(el) { el.addEventListener('click', startGiftTypeMapping); });
        waitForElement('#categoriesList', function(el) { el.addEventListener('click', function(e) { if (e.target.tagName === 'BUTTON') removeCategory(parseInt(e.target.getAttribute('data-index'))); }); });

        // Wrap mapping sections in a bordered box with a label
        waitForElement('#categorySetup', function(catSetup) {
            var parent = catSetup.parentNode;
            // Create label
            var label = document.createElement('div');
            label.id = 'mappingBoxLabel';
            label.textContent = 'Client Data File Mapping';
            // Matches the panel's section headings, so the page reads as four
            // sections rather than three and a caption.
            label.style.cssText = 'margin:30px 0 16px;color:#2c3345;text-align:left;'
                + 'font-size:17px;font-weight:600;display:none;';
            // Create wrapper box
            var box = document.createElement('div');
            box.id = 'mappingBox';
            box.style.cssText = 'border:none;padding:0;background:#fff;width:100%;'
                + 'box-sizing:border-box;display:none;';
            // Insert label and box before categorySetup
            parent.insertBefore(label, catSetup);
            parent.insertBefore(box, catSetup);
            // Inject tooltip CSS for pledge status buttons
            if (!document.getElementById('pledge-tooltip-style')) {
                var tipStyle = document.createElement('style');
                tipStyle.id = 'pledge-tooltip-style';
                tipStyle.textContent = '.info-icon-wrap{display:inline-block;cursor:help;color:#aaa;font-size:13px;vertical-align:middle;margin-left:5px;user-select:none;}.info-icon-wrap:hover{color:#555;}#pledgeInfoPopup{display:none;position:fixed;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 40px);background:rgba(30,30,30,0.95);color:#fff;font-family:Roboto,sans-serif;font-size:12px;font-weight:400;padding:10px 14px;border-radius:8px;z-index:9999;pointer-events:none;line-height:1.6;text-align:left;box-shadow:0 4px 12px rgba(0,0,0,0.3);}.info-popup-item{margin-bottom:5px;}.info-popup-item:last-child{margin-bottom:0;}.info-popup-label{font-weight:700;}';
                document.head.appendChild(tipStyle);
            }

            // Create pledge status mapping section dynamically (Campaign Counsel only)
            var pledgeSection = document.createElement('div');
            pledgeSection.id = 'pledgeStatusMappingSection';
            pledgeSection.style.display = 'none';
            pledgeSection.innerHTML = '<h2>Pledge Status Mapping</h2>'
                + '<div class="progress-container" style="margin-top:16px;margin-bottom:16px;">'
                + '<div style="background:#eee;border-radius:99px;height:24px;overflow:hidden;margin-bottom:8px;">'
                + '<div id="pledgeStatusProgressBar" style="height:100%;border-radius:99px;background:' + themeColor + ';width:0%;transition:width 0.3s;display:flex;align-items:center;justify-content:center;">'
                + '<span id="pledgeStatusProgressBarText" style="font-size:12px;font-weight:600;color:#fff;white-space:nowrap;"></span>'
                + '</div>'
                + '</div>'
                + '<div style="text-align:center;font-size:14px;font-weight:600;color:' + themeColor + ';margin-top:6px;"><span id="pledgeStatusProgressText">0 of 0 Pledge Statuses Mapped</span></div>'
                + '</div>'
                + '<div id="pledgeStatusMappingContainer"></div>'
                + '<div id="pledgeStatusCompletionCard" class="completion-card" style="display:none;">'
                + '<div style="font-size:1.4rem;font-weight:700;color:#111827;margin-bottom:14px;">🎉 Pledge Status Mapping Complete!</div>'
                + '<p>You\'ve successfully mapped all Pledge Statuses.</p>'
                + '<p style="margin-bottom:24px;">Click below to continue to Constituent Type mapping.</p>'
                + '<button id="startConstituentFromPledgeBtn" type="button" style="background-color:' + themeColor + ';color:#fff;font-family:Roboto,sans-serif;font-size:15px;font-weight:600;padding:12px 40px;border:none;border-radius:8px;cursor:pointer;">Continue to Constituent Mapping ➡</button>'
                + '</div>';
            parent.insertBefore(pledgeSection, catSetup);

            // Create appeal category mapping section dynamically (DA only)
            var appealCatSection = document.createElement('div');
            appealCatSection.id = 'appealCategoryMappingSection';
            appealCatSection.style.display = 'none';
            appealCatSection.innerHTML = '<h2>Appeals Category Mapping</h2>'
                + '<div class="progress-container" style="margin-top:16px;margin-bottom:16px;">'
                + '<div style="background:#eee;border-radius:99px;height:24px;overflow:hidden;margin-bottom:8px;">'
                + '<div id="appealCategoryProgressBar" style="height:100%;border-radius:99px;background:' + themeColor + ';width:0%;transition:width 0.3s;display:flex;align-items:center;justify-content:center;">'
                + '<span id="appealCategoryProgressBarText" style="font-size:12px;font-weight:600;color:#fff;white-space:nowrap;"></span>'
                + '</div>'
                + '</div>'
                + '<div style="text-align:center;font-size:14px;font-weight:600;color:' + themeColor + ';margin-top:6px;"><span id="appealCategoryProgressText">0 of 0 Appeals Mapped</span></div>'
                + '</div>'
                + '<div id="appealCategoryMappingContainer"></div>'
                + '<div id="appealCategoryCompletionCard" class="completion-card" style="display:none;">'
                + '<div style="font-size:1.4rem;font-weight:700;color:#111827;margin-bottom:14px;">🎉 Appeals Mapping Complete!</div>'
                + '<p>You\'ve successfully mapped all Gift Appeals to categories.</p>'
                + '<p style="margin-bottom:24px;">Click below to continue to Constituent Type mapping.</p>'
                + '<button id="startConstituentFromAppealBtn" type="button" style="background-color:' + themeColor + ';color:#fff;font-family:Roboto,sans-serif;font-size:15px;font-weight:600;padding:12px 40px;border:none;border-radius:8px;cursor:pointer;">Continue to Constituent Mapping ➡</button>'
                + '</div>';
            parent.insertBefore(appealCatSection, catSetup);

            // Create solicitor selection section dynamically (staffing only)
            var solicitorSection = document.createElement('div');
            solicitorSection.id = 'solicitorSelectionSection';
            solicitorSection.style.display = 'none';
            solicitorSection.innerHTML = '<h2 style="text-align:center;margin-bottom:10px;">Solicitor Selection</h2>'
                + '<div style="text-align:center;margin-bottom:20px;color:#666;font-weight:600;">Review your solicitors below and deselect any who are no longer active.</div>'
                + '<div id="solicitorButtonsContainer" class="category-buttons allow-wrap" style="justify-content:center;gap:10px;"></div>'
                + '<div style="text-align:center;margin-top:25px;">'
                + '<button id="solicitorDoneBtn" type="button" style="background-color:' + themeColor + ';color:white;font-family:Roboto,sans-serif;font-size:15px;font-weight:600;padding:12px 40px;border:none;border-radius:8px;cursor:pointer;">Continue to Constituent Mapping ➡</button>'
                + '</div>';
            parent.insertBefore(solicitorSection, catSetup);

            // The relationship managers in the file, for the same question the
            // solicitor step asks: who is still doing this? A name left
            // selected stays in the cells that hold it; one deselected is
            // cleared from them, so the donors it was against stop counting as
            // being in a portfolio and the manager stops counting too.
            var managerSection = document.createElement('div');
            managerSection.id = 'managerSelectionSection';
            managerSection.style.display = 'none';
            managerSection.innerHTML = '<h2 style="text-align:center;margin-bottom:10px;">Relationship Managers</h2>'
                + '<div style="text-align:center;margin-bottom:6px;color:#666;font-weight:600;">Deselect anyone who no longer carries a portfolio.</div>'
                + '<div style="text-align:center;margin-bottom:20px;color:#888;font-size:13px;">Their name is cleared from the file, and the donors against it are no longer counted as being in a portfolio.</div>'
                + '<div id="managerButtonsContainer" class="category-buttons allow-wrap" style="justify-content:center;gap:10px;"></div>'
                + '<div style="text-align:center;margin-top:25px;">'
                + '<button id="managerDoneBtn" type="button" style="background-color:' + themeColor + ';color:white;font-family:Roboto,sans-serif;font-size:15px;font-weight:600;padding:12px 40px;border:none;border-radius:8px;cursor:pointer;">Continue ➡</button>'
                + '</div>';
            parent.insertBefore(managerSection, catSetup);

            // Move all mapping sections into the box
            var sections = ['categorySetup', 'mappingSection', 'spotlightMappingSection', 'pledgeStatusMappingSection', 'appealCategoryMappingSection', 'solicitorSelectionSection', 'managerSelectionSection', 'constituentMappingSection', 'giftTypeMappingSection', 'stepProgress'];
            sections.forEach(function(id) {
                var el = document.getElementById(id);
                if (el) box.appendChild(el);
            });

            // Inject unified "All Done" card into giftTypeMappingSection
            var giftTypeSec = document.getElementById('giftTypeMappingSection');
            if (giftTypeSec) {
                var allDoneCard = document.createElement('div');
                allDoneCard.id = 'allDoneCard';
                allDoneCard.className = 'completion-card';
                allDoneCard.style.display = 'none';
                var _months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
                var _monthOpts = _months.map(function(m){ return '<option value="' + m + '">' + m + '</option>'; }).join('');
                var _inp = 'width:100%;padding:9px 12px;border:1.5px solid #d1d5db;border-radius:8px;font-size:0.9rem;box-sizing:border-box;outline:none;';
                var _lbl = 'display:block;font-size:0.82rem;font-weight:600;color:#374151;margin-bottom:4px;';
                var _req = '<span style="color:#ef4444;">*</span>';
                var _chk = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" '
                    + 'stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                    + '<path d="m5 12 5 5L20 7"></path></svg>';
                allDoneCard.innerHTML = ''
                    + '<div id="allDoneCheck" style="width:44px;height:44px;border-radius:50%;margin:0 auto 14px;'
                    +   'display:flex;align-items:center;justify-content:center;background:' + themeColor + ';">' + _chk + '</div>'
                    + '<div id="allDoneHeading" style="font-size:1.12rem;font-weight:700;color:#111827;margin-bottom:5px;">Mapping Complete</div>'
                    + '<div id="allDoneSummary" style="font-size:0.87rem;color:#6b7280;margin-bottom:2px;"></div>'
                    + '<div id="allDoneError" style="display:none;margin-top:14px;padding:10px 14px;'
                    +   'background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;color:#b91c1c;'
                    +   'font-size:0.87rem;font-weight:500;text-align:left;"></div>'
                    ;
                giftTypeSec.appendChild(allDoneCard);
            }
        });

        waitForElement('#customSubmitBtn', function(btn) {
            btn.addEventListener('click', function() {
                // Validate submission fields
                var clientName  = (document.getElementById('mapper-client-name')             || {}).value || '';
                var firstName   = (document.getElementById('mapper-first-name')              || {}).value || '';
                var lastName    = (document.getElementById('mapper-last-name')               || {}).value || '';
                var contactName = (firstName.trim() + ' ' + lastName.trim()).trim();
                var email       = (document.getElementById('mapper-email')                   || {}).value || '';
                var fyMonth     = (document.getElementById('mapper-fy-start-month')          || {}).value || '';
                var threshold   = thresholdValue();
                var boardMembers = (document.getElementById('mapper-board-members')          || {}).value || '';
                var expenses    = moneyValue('mapper-fundraising-expenses');

                // These come from the panel at the top of the page, not from anything
                // on this card - so name what is missing and point back up there.
                var missing = [];
                if (!clientName.trim())  missing.push('Client Name');
                if (!firstName.trim() || !lastName.trim()) missing.push('First and Last Name');
                if (!email.trim() || email.indexOf('@') < 0) missing.push('Email');
                if (!fyMonth)            missing.push('Fiscal Year Start Month');
                if (isNaN(threshold) || threshold <= 0) missing.push('Major Giving Threshold');
                if (missing.length) {
                    showAllDoneError('Almost there — please complete ' + listToSentence(missing)
                        + ' at the top of this page, then submit again.');
                    return;
                }
                if (!isEmailDomainAllowed(email)) { showAllDoneError(emailGateMessage()); return; }
                // A cloud deck needs enough fiscal years that have ended: see
                // CLOUD_MIN_FULL_FY.
                if (CLOUD_DECK) {
                    var shortBy = historyShortfall(fyMonth);
                    if (shortBy) { showAllDoneError(shortBy); return; }
                }
                if (!PA_TRIGGER_URL) { showAllDoneError('Submission endpoint not configured. Please contact support.'); return; }
                showAllDoneError('');

                var originalHTML = btn.innerHTML;
                btn.disabled = true;
                if (!document.getElementById('mapper-spinner-style')) {
                    var spinStyle = document.createElement('style');
                    spinStyle.id = 'mapper-spinner-style';
                    spinStyle.textContent = '@keyframes mapperSpin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }';
                    document.head.appendChild(spinStyle);
                }
                // "Working" rather than "Uploading": nothing is uploaded for the first
                // several seconds, and on a large file the compute below is most of the
                // wait. The status line underneath says which part it is actually on.
                btn.innerHTML = '<div style="display:inline-flex;align-items:center;gap:10px;"><div style="width:20px;height:20px;border:3px solid rgba(255,255,255,0.3);border-top:3px solid #ffffff;border-radius:50%;animation:mapperSpin 0.8s linear infinite;"></div><span>Working...</span></div>';
                MapperDiag.start();
                MapperStatus.set('Checking Your Entries');

                // One id on both requests, so the archived upload can be matched to the
                // analysis it belongs to. The two flows run independently and stamp their
                // own timestamps, which would otherwise differ by however long the build
                // took - on a large file, minutes.
                var submissionId = String(Date.now()) + '-'
                    + Math.random().toString(36).slice(2, 8);
                MapperDiag.step('Submission id', submissionId);

                // Fired now, not after the build. The bytes are already on disk, so this
                // uploads while generateExcelBlob is still computing and packaging - the
                // slowest part of the submission - rather than adding to it.
                var runMeta = {
                    submissionId: submissionId,
                    clientName: clientName,
                    email: email,
                    formSource: isSW ? 'SW' : isAlford ? 'Alford' : isHF ? 'HeyFundraiser' : 'Databasey',
                    analysisType: isStaffing ? 'Interim Staffing'
                        : isDevelopmentAssessment ? 'Development Assessment'
                        : isCampaignCounsel ? 'Campaign Counsel' : 'Analytics'
                };
                var originalSent = sendOriginalWorkbook(runMeta);
                if (CLOUD_DECK) runMonitor('run', { submissionId: submissionId, clientName: clientName.trim(),
                    email: email.trim(), analysisType: runMeta.analysisType,
                    archiveFolder: archiveFolder({ analysisType: runMeta.analysisType, formSource: runMeta.formSource,
                        clientName: clientName.trim(), submissionId: submissionId }) }, MapperDiag.report);

                setTimeout(function() {
                    MapperDiag.step('Building the data file', 'computing and packaging - the slow step on large files');
                    MapperStatus.set('Uploading Client Data File');
                    var blob;
                    try {
                        blob = generateExcelBlob();
                    } catch (buildErr) {
                        MapperDiag.fail('Building the file failed', buildErr && buildErr.message ? buildErr.message : String(buildErr));
                        btn.disabled = false; btn.innerHTML = originalHTML;
                        return;
                    }
                    if (!blob) { MapperDiag.fail('Mapping steps are incomplete', 'finish every mapping step, then submit'); btn.disabled = false; btn.innerHTML = originalHTML; return; }
                    MapperDiag.step('Data file built', (blob.size / 1048576).toFixed(1) + ' MB');

                    // Every brand now names itself. HF used to arrive as 'Databasey' because
                    // it runs through the same downstream pipeline and macro template, but
                    // that left HF submissions indistinguishable from Databasey's own. The
                    // flow needs a branch for 'HeyFundraiser' that does whatever it does for
                    // 'Databasey', or HF submissions will fall through it.
                    // Databasey remains the fallback for a URL that matches no brand.
                    var formSource   = isSW ? 'SW' : isAlford ? 'Alford'
                                     : isHF ? 'HeyFundraiser' : 'Databasey';
                    var analysisType = isStaffing ? 'Interim Staffing' : (isDevelopmentAssessment ? 'Development Assessment' : (isCampaignCounsel ? 'Campaign Counsel' : 'Analytics'));
                    var logoLookup = getLogoFile();
                    var logoFile   = logoLookup.file;
                    if (logoFile) {
                        MapperDiag.step('Logo found', logoFile.name + ' — '
                            + Math.round(logoFile.size / 1024) + ' KB, via ' + logoLookup.how);
                    } else {
                        MapperDiag.warn('No logo attached', logoLookup.how
                            + ' — submitting without one');
                    }
                    // Queued together so they read in sequence. The logo line is
                    // skipped when there is no logo rather than claiming one was sent.
                    if (logoFile) MapperStatus.set('Uploading Client Logo');
                    MapperStatus.set('Reviewing Client Data File');

                    // The Alford pilot. Runs before the upload rather than after,
                    // because the upload ends by navigating to the confirmation
                    // page, and navigating cancels a download that has not started.
                    // Nothing here can stop the submission: a failure is reported
                    // and the run carries on, since the existing pipeline will
                    // produce these files anyway.
                    var cloudDeck = Promise.resolve();
                    if (CLOUD_DECK) {
                        cloudDeck = buildCloudDeliverables({
                            clientName: clientName.trim(),
                            returnContact: contactName.trim(),
                            returnEmail: email.trim(),
                            fyStartMonth: fyMonth,
                            threshold: threshold,
                            boardMemberNumber: boardMembers ? Number(boardMembers) : '',
                            fundraisingExpenses: isNaN(expenses) ? '' : expenses,
                            // The same identity the uploaded file is archived
                            // under, so a run's files sit together.
                            archiveMeta: {
                                submissionId: submissionId,
                                clientName: clientName.trim(),
                                email: email.trim(),
                                formSource: formSource,
                                analysisType: analysisType
                            },
                            logoFile: logoFile
                        });
                    }

                    // The end of a pilot run: the files are on the page, the
                    // archive has its copies, and there is nothing to send.
                    function handOverWithoutSubmitting() {
                        // The processed data file was built for the analytics
                        // flow and now has nowhere to go. It is the sheet the
                        // whole deck was computed from, so it goes to the
                        // archive rather than being dropped on the floor -
                        // "we stopped sending it" should not quietly mean "it
                        // no longer exists anywhere".
                        if (blob) {
                            archiveDeliverables({
                                submissionId: submissionId, clientName: clientName.trim(),
                                email: email.trim(), formSource: formSource, analysisType: analysisType
                            }, [{ name: clientName.trim().replace(/[\\/:*?"<>|]/g, '-') + ' Data File.xlsx',
                                  bytes: blob }]);
                        }
                        MapperDiag.ok('Finished', 'your files are below - nothing was sent to the analytics flow');
                        runMonitor('finished', 'handed', pendingDeliverables.out.files, blob);
                        // After finished, as the receiver takes a record only
                        // for a run it has seen end well. Never on the fallback
                        // to the analytics flow, which does not come here.
                        try { runMonitor('benchmark', benchmarkRecord(pendingDeliverables.out)); } catch (e) {}
                        MapperDiag.persist();
                        MapperStatus.done('Ready to download');
                        btn.disabled = true;
                        btn.innerHTML = 'Finished';
                        showDeliverables(pendingDeliverables.out, pendingDeliverables.client);
                    }

                    function submitPayload(logoBase64, logoFilename) {
                        var reader = new FileReader();
                        MapperDiag.step('Encoding for upload', 'base64 - roughly a third larger than the file');
                        reader.readAsDataURL(blob);
                        reader.onloadend = function() {
                            var base64 = reader.result.split(',')[1];
                            MapperDiag.step('Encoded', (base64.length / 1048576).toFixed(1) + ' MB to send'
                                + (logoBase64 ? ', logo ' + Math.round(logoBase64.length / 1024) + ' KB'
                                              : ', no logo'));
                            var payload = {
                                company_name:              clientName.trim(),
                                full_name:                 contactName.trim(),
                                email:                     email.trim(),
                                'Fiscal Year Start Month': fyMonth,
                                'Major Giving Threshold':  threshold,
                                '# of Board Members':      boardMembers || '',
                                'Fundraising Expenses':    isNaN(expenses) ? '' : expenses,
                                'Industry Type':           selectedIndustryType || '',
                                form_source:               formSource,
                                analysis_type:             analysisType,
                                // Matches the x-submission-id header on the archived
                                // upload, so the two can be paired later.
                                submission_id:             submissionId,
                                file_content:              base64,
                                logo_content:              logoBase64 || '',
                                logo_filename:             logoFilename || ''
                            };
                            MapperDiag.step('Uploading', 'sending to the processing service');
                            MapperStatus.set('Formatting Client Data File');
                            fetch(PA_TRIGGER_URL, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(payload)
                            })
                            .then(function(res) {
                                if (res.ok || res.status === 202) {
                                    // mapper.js runs inside an iframe on the brand page, so
                                    // window.location would navigate the frame and render the
                                    // confirmation page *inside* the host page - Databasey
                                    // branding embedded in an SW layout. Navigate the top frame.
                                    var goToConfirmation = function() {
                                        // Navigating cancels anything still in flight, so give
                                        // the archive upload a chance to finish first. It has
                                        // been running since the button was pressed and is
                                        // normally long done; the cap is there so a stalled
                                        // archive cannot strand someone on a spinner.
                                        var go = function() {
                                            try { window.top.location.href = 'https://getdatabasey.com/submitted'; }
                                            catch (e) { window.location.href = 'https://getdatabasey.com/submitted'; }
                                        };
                                        var done = false;
                                        var once = function() { if (!done) { done = true; go(); } };
                                        setTimeout(once, 45000);
                                        originalSent.then(once, once);
                                    };
                                    // A pilot run always waits, warning or not. Its
                                    // whole point is being read and compared against
                                    // what the flow produced, and a clean run would
                                    // otherwise redirect in 2.5 seconds and take the
                                    // timings, the map centre and the file sizes with
                                    // it. The report is in sessionStorage either way,
                                    // but needing the console to read your own test is
                                    // a poor way to run one.
                                    // A run that built files stays where it is:
                                    // the files are on this page and nowhere
                                    // else, and the confirmation page would take
                                    // them with it. The submission still went -
                                    // it carries the client's uploaded file to
                                    // the archive - there is just nothing left
                                    // to send anybody to.
                                    var handing = !!pendingDeliverables;
                                    var held = MapperDiag.hasWarnings() || CLOUD_DECK;
                                    MapperDiag.ok('Submitted successfully',
                                        handing ? 'your files are below'
                                        : held ? 'with notes - see below' : 'redirecting');
                                    MapperDiag.persist();
                                    runMonitor('finished', 'submitted');
                                    MapperStatus.done(handing ? 'Ready to download' : 'Submitted');
                                    if (handing) {
                                        // The panel stays shut: on a cloud run
                                        // only a stopping error opens it, and
                                        // fail() does that itself. The files
                                        // are the message, not the timings.
                                        // The button was left spinning because
                                        // the page used to navigate away from
                                        // it. Staying put means it sits there
                                        // reading "Working..." over a finished
                                        // run, with the files listed below it.
                                        btn.disabled = true;
                                        btn.innerHTML = 'Submitted';
                                        showDeliverables(pendingDeliverables.out, pendingDeliverables.client);
                                    } else if (held) MapperDiag.holdForContinue(goToConfirmation);
                                    else setTimeout(goToConfirmation, 2500);
                                } else {
                                    throw new Error('Server returned ' + res.status);
                                }
                            })
                            .catch(function(err) {
                                console.error('PA submit error:', err);
                                MapperDiag.fail('Upload failed', err && err.message ? err.message : String(err));
                                btn.disabled = false;
                                btn.innerHTML = originalHTML;
                                // The files are built and in hand either way.
                                // They used to download themselves the moment
                                // they existed, so a failed submission never
                                // cost anybody their deck; listing them instead
                                // quietly made them hostage to it. The
                                // submission is the archive copy and the record
                                // that a run happened - worth saying loudly
                                // when it fails, but not worth withholding an
                                // hour of somebody's work over.
                                if (pendingDeliverables) {
                                    showDeliverables(pendingDeliverables.out, pendingDeliverables.client);
                                }
                                // Short, because the panel below now says what
                                // to do about it and offers the button to do it.
                                alert('Submission failed.'
                                    + (pendingDeliverables ? ' Your files were still built and are on the page below.' : '')
                                    + '\n\nThere are details and a "Send diagnostics" button under the form.');
                            });
                        };
                        reader.onerror = function() {
                            MapperDiag.fail('Could not encode the file for upload', 'the browser may have run out of memory');
                            btn.disabled = false;
                            btn.innerHTML = originalHTML;
                            alert('Failed to prepare file for upload. Please try again.');
                        };
                    }

                    // The pilot build is waited on, not raced: it hands the
                    // user files, and the submission used to navigate away.
                    cloudDeck.then(function (built) {
                        // Held until the all-done card is on screen, which is
                        // where the files are listed.
                        if (built && built.files && built.files.length) {
                            pendingDeliverables = { out: built, client: clientName.trim() };
                        }
                        // A pilot run does not post to the analytics flow.
                        //
                        // That flow exists to build the deck and send it on,
                        // and this run has already built one - a different
                        // one, from a different template, which is the whole
                        // point. Posting anyway would have the client receive
                        // two decks that disagree, and it was only ever on so
                        // the two could be compared while the new one was
                        // being written.
                        //
                        // The archive flow is untouched: the uploaded file and
                        // the deliverables still go, because keeping a copy is
                        // a separate job from producing one.
                        if (CLOUD_DECK && pendingDeliverables) { handOverWithoutSubmitting(); return; }
                        if (logoFile) {
                            var logoReader = new FileReader();
                            logoReader.readAsDataURL(logoFile);
                            logoReader.onloadend = function() {
                                submitPayload(logoReader.result.split(',')[1], logoFile.name);
                            };
                            logoReader.onerror = function() {
                                MapperDiag.warn('Logo could not be read', 'submitting without it');
                                submitPayload('', '');
                            };
                        } else {
                            submitPayload('', '');
                        }
                    });
                }, 50);
            });
        });

        document.addEventListener('click', function(e) {
            if (e.target.classList.contains('solicitor-toggle-btn')) {
                var sol = e.target.getAttribute('data-solicitor');
                selectedSolicitors[sol] = !selectedSolicitors[sol];
                if (selectedSolicitors[sol]) {
                    e.target.style.background = themeColor; e.target.style.color = 'white'; e.target.style.borderColor = themeColor;
                } else {
                    e.target.style.background = 'white'; e.target.style.color = themeColor; e.target.style.borderColor = themeColor;
                }
            } else if (e.target.classList.contains('manager-toggle-btn')) {
                var mgr = e.target.getAttribute('data-manager');
                activeManagers[mgr] = !activeManagers[mgr];
                if (activeManagers[mgr]) {
                    e.target.style.background = themeColor; e.target.style.color = 'white'; e.target.style.borderColor = themeColor;
                } else {
                    e.target.style.background = 'white'; e.target.style.color = themeColor; e.target.style.borderColor = themeColor;
                }
                updateManagerCount();
            } else if (e.target.closest && e.target.closest('.category-btn')) {
                // The button, not whatever inside it was clicked. The pilot's
                // event grid labels each button with its kind in a span of its
                // own - "Gift", "Sponsorship" - and that word sits in the middle
                // of the button, exactly where a person clicks. Reading the
                // span's attributes found none, so the click did nothing and
                // the appeal stayed unmapped. A button with no span inside
                // resolves to itself, so every other step is unchanged.
                var btnEl = e.target.closest('.category-btn');
                var appeal = btnEl.getAttribute('data-appeal');
                var cat = btnEl.getAttribute('data-category');
                var type = btnEl.getAttribute('data-mapping-type');
                if (type === 'event') selectCategory(appeal, cat);
                else if (type === 'spotlight') selectSpotlight(appeal, cat);
                else if (type === 'appealcategory') selectAppealCategory(appeal, cat);
                else if (type === 'pledgestatus') selectPledgeStatus(appeal, cat);
                else if (type === 'constituent') selectConstituentType(appeal, cat);
                else if (type === 'gifttype') selectGiftType(appeal, cat);
            } else if (e.target.classList.contains('nav-btn')) {
                var action = e.target.getAttribute('data-action');
                var navType = e.target.getAttribute('data-mapping-type');
                if (navType === 'event') { if (action === 'previous') previousAppeal(); else if (action === 'next') nextAppeal(); }
                else if (navType === 'spotlight') { if (action === 'previous') previousSpotlight(); else if (action === 'next') nextSpotlight(); }
                else if (navType === 'appealcategory') { if (action === 'previous') previousAppealCategory(); else if (action === 'next') nextAppealCategory(); }
                else if (navType === 'pledgestatus') { if (action === 'previous') previousPledgeStatus(); else if (action === 'next') nextPledgeStatus(); }
                else if (navType === 'constituent') { if (action === 'previous') previousConstituentType(); else if (action === 'next') nextConstituentType(); }
                else if (navType === 'gifttype') { if (action === 'previous') previousGiftType(); else if (action === 'next') nextGiftType(); }
            }
        });

        waitForElement('#solicitorDoneBtn', function(btn) {
            btn.addEventListener('click', function() {
                solicitorSelectionDone = true;
                document.getElementById('solicitorSelectionSection').style.display = 'none';
                startConstituentMapping();
            });
        });

        waitForElement('#managerDoneBtn', function(btn) {
            btn.addEventListener('click', function() {
                managerSelectionDone = true;
                var sec = document.getElementById('managerSelectionSection');
                if (sec) sec.style.display = 'none';
                showAllDoneCard();
            });
        });

        waitForElement('#startConstituentFromAppealBtn', function(btn) {
            btn.addEventListener('click', startConstituentMapping);
        });

        waitForElement('#startConstituentFromPledgeBtn', function(btn) {
            btn.addEventListener('click', startConstituentMapping);
        });
    }

    // The same screen as the solicitor step, for the Relationship Manager
    // column. Every path to the end of the mapping funnels through
    // showAllDoneCard, which hands over to this first where there is anything
    // to ask - so there is one place that decides, rather than a branch at the
    // end of each mapping step.
    function startManagerSelection() {
        updateStepTracker(getStepIndex('Relationship Managers'));
        ['mappingSection','spotlightMappingSection','pledgeStatusMappingSection','appealCategoryMappingSection',
         'solicitorSelectionSection','constituentMappingSection','giftTypeMappingSection'].forEach(function(id) {
            var el = document.getElementById(id); if (el) el.style.display = 'none';
        });
        var section = document.getElementById('managerSelectionSection');
        if (section) section.style.display = 'block';
        var container = document.getElementById('managerButtonsContainer');
        if (!container) return;
        var html = '';
        for (var i = 0; i < relationshipManagers.length; i++) {
            var n = relationshipManagers[i], on = activeManagers[n] !== false;
            html += '<button class="category-btn manager-toggle-btn" data-manager="' + escapeAttr(n) + '"'
                 + ' style="background:' + (on ? themeColor : 'white') + ';color:' + (on ? 'white' : themeColor)
                 + ';border-color:' + themeColor + ';">' + escapeHtml(n) + '</button>';
        }
        container.innerHTML = html;
        updateManagerCount();
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    // What the deck will report, said out loud while they choose, so a slip is
    // visible here rather than on slide 4.
    function updateManagerCount() {
        var el = document.getElementById('managerDoneBtn');
        if (!el) return;
        var n = 0;
        for (var i = 0; i < relationshipManagers.length; i++) {
            if (activeManagers[relationshipManagers[i]] !== false) n++;
        }
        el.textContent = n === 0 ? 'Continue with no relationship managers ➡'
                       : 'Continue with ' + n + ' relationship manager' + (n === 1 ? '' : 's') + ' ➡';
    }

    function escapeHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function escapeAttr(s) {
        return escapeHtml(s).replace(/"/g, '&quot;');
    }

    function startSolicitorSelection() {
        updateStepTracker(getStepIndex('Solicitor Selection'));
        var section = document.getElementById('solicitorSelectionSection');
        if (section) section.style.display = 'block';
        var container = document.getElementById('solicitorButtonsContainer');
        if (!container) return;
        var html = '';
        for (var i = 0; i < solicitors.length; i++) {
            html += '<button class="category-btn solicitor-toggle-btn" data-solicitor="' + solicitors[i] + '" style="background:' + themeColor + ';color:white;border-color:' + themeColor + ';">' + solicitors[i] + '</button>';
        }
        container.innerHTML = html;
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function isExcelDateVal(v) {
        if (typeof v === 'number' && v > 0 && isFinite(v)) return true;
        if (v instanceof Date) return !isNaN(v.getTime());
        if (typeof v === 'string' && v.trim() !== '') return !isNaN(new Date(v).getTime());
        return false;
    }

    // The earliest and latest gift dates of the file that was read, for the
    // cloud run's check at submit - the fiscal year start month that check
    // needs is entered after the upload.
    var uploadGiftSpan = null;

    // The fewest full fiscal years a cloud deck is built from: two, because
    // retention compares one year's donors with the year before's. Both decks
    // hold to "start at the client's first year" at two, and firstyear.js
    // builds both brands there; a brand added to the cloud deck does too
    // before this applies to it.
    var CLOUD_MIN_FULL_FY = 2;

    // How many full fiscal years a file's gifts cover, from its first gift to
    // the last fiscal year that has ended, which is where a cloud run's
    // figures stop. A date's fiscal year never runs backwards, so the
    // earliest and latest gifts are all it takes.
    function fullFiscalYears(span, fyMonth, today) {
        var months = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
                      'august', 'september', 'october', 'november', 'december'];
        var fyStart = months.indexOf(String(fyMonth).trim().toLowerCase()) + 1 || Number(fyMonth) || 1;
        function fyOf(d) { var m = d.getUTCMonth() + 1, y = d.getUTCFullYear();
                           return fyStart === 1 ? y : (m >= fyStart ? y + 1 : y); }
        var t = today || new Date();
        var lastFull = fyOf(t) - 1;
        if (!span) return { count: 0, first: null, last: lastFull };
        var first = fyOf(new Date(span.min));
        var last = Math.min(fyOf(new Date(span.max)), lastFull);
        return { count: Math.max(0, last - first + 1), first: first, last: last };
    }

    function fyLabel(y) { return 'FY' + String(y).slice(-2); }

    // What a cloud run says when the file read has too little history for
    // CLOUD_MIN_FULL_FY, or '' when it has enough. The same words at upload,
    // when the fiscal year start month is already chosen, and at submit,
    // which also catches a month chosen or changed after the upload.
    function historyShortfall(fyMonth) {
        var full = fullFiscalYears(uploadGiftSpan, fyMonth, new Date());
        if (full.count >= CLOUD_MIN_FULL_FY) return '';
        var words = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
        var need = words[CLOUD_MIN_FULL_FY] || String(CLOUD_MIN_FULL_FY);
        var found = full.count === 0
            ? 'This file has no gifts from a fiscal year that has ended.'
            : 'This file has ' + (words[full.count] || full.count) + ' full fiscal year'
              + (full.count === 1 ? '' : 's') + ' of gifts, '
              + (full.count === 1 ? fyLabel(full.last) : fyLabel(full.first) + ' to ' + fyLabel(full.last)) + '.';
        return found + ' The analytics need at least ' + need + ' full fiscal years'
            + (full.count === 0 ? '' : ', ' + fyLabel(full.last - CLOUD_MIN_FULL_FY + 1) + ' to ' + fyLabel(full.last))
            + '. Please upload a file with more history.';
    }

    function validateWorkbook(wb, giftJson, constJson) {
        var errors = [];
        uploadGiftSpan = null;
        var giftHeaders = (XLSX.utils.sheet_to_json(wb.Sheets['Gift Data'], { header: 1 })[0]) || [];
        ['Constituent ID', 'Gift Date', 'Gift Amount'].forEach(function(col) {
            if (giftHeaders.indexOf(col) === -1) errors.push('Gift Data sheet is missing required column: "' + col + '"');
        });
        var constHeaders = (XLSX.utils.sheet_to_json(wb.Sheets['Constituent Data'], { header: 1 })[0]) || [];
        ['Constituent ID', 'Constituent Type'].forEach(function(col) {
            if (constHeaders.indexOf(col) === -1) errors.push('Constituent Data sheet is missing required column: "' + col + '"');
        });
        if (errors.length > 0) return errors;

        if (giftJson.length > 0) {
            var validCID = 0, validDate = 0, validAmt = 0;
            for (var i = 0; i < giftJson.length; i++) {
                var r = giftJson[i];
                var cid = r['Constituent ID'];
                if (cid !== undefined && cid !== null && cid.toString().trim() !== '') validCID++;
                if (isExcelDateVal(r['Gift Date'])) validDate++;
                if (typeof r['Gift Amount'] === 'number' && !isNaN(r['Gift Amount'])) validAmt++;
            }
            if (validCID === 0)  errors.push('Gift Data — Constituent ID column appears to be entirely blank');
            if (validDate === 0) errors.push('Gift Data — Gift Date column contains no valid dates');
            if (validAmt === 0)  errors.push('Gift Data — Gift Amount column contains no valid numbers');
        }
        if (constJson.length > 0) {
            var validConstCID = 0, validConstType = 0;
            for (var j = 0; j < constJson.length; j++) {
                var cr = constJson[j];
                if (cr['Constituent ID'] && cr['Constituent ID'].toString().trim() !== '') validConstCID++;
                if (cr['Constituent Type'] && cr['Constituent Type'].toString().trim() !== '') validConstType++;
            }
            if (validConstCID === 0)  errors.push('Constituent Data — Constituent ID column appears to be entirely blank');
            if (validConstType === 0) errors.push('Constituent Data — Constituent Type column appears to be entirely blank');
        }
        // 6-year minimum data range check (all non-SW brands). A cloud run
        // does not ask for six: its charts start at the client's first year.
        // Its own minimum, CLOUD_MIN_FULL_FY, counts full fiscal years, which
        // needs the fiscal year start month - entered after the upload - so
        // it is checked at submit.
        if (!isSW && giftJson.length > 0) {
            var minTs = Infinity, maxTs = -Infinity;
            for (var k = 0; k < giftJson.length; k++) {
                var dv = giftJson[k]['Gift Date'], d = null;
                if (typeof dv === 'number' && dv > 0) d = new Date((dv - 25569) * 86400000);
                else if (typeof dv === 'string' && dv.trim() !== '') { var pd = new Date(dv); if (!isNaN(pd.getTime())) d = pd; }
                else if (dv instanceof Date && !isNaN(dv.getTime())) d = dv;
                if (d) { var t = d.getTime(); if (t < minTs) minTs = t; if (t > maxTs) maxTs = t; }
                // The cloud run's span leaves out dates before 1901, which are
                // placeholders rather than gifts: the compute sets them aside too.
                if (d && d.getUTCFullYear() > 1900) {
                    if (!uploadGiftSpan) uploadGiftSpan = { min: t, max: t };
                    else { if (t < uploadGiftSpan.min) uploadGiftSpan.min = t; if (t > uploadGiftSpan.max) uploadGiftSpan.max = t; }
                }
            }
            if (!CLOUD_DECK && minTs !== Infinity && (new Date(maxTs).getFullYear() - new Date(minTs).getFullYear()) < 5) {
                errors.push('Gift Data must contain at least 6 years of history — found data from '
                    + new Date(minTs).getFullYear() + ' to ' + new Date(maxTs).getFullYear());
            }
            // A cloud run counts full fiscal years here too when the month is
            // already chosen, so a file that is too short is turned away
            // before the mapping steps rather than at submit.
            var monthNow = CLOUD_DECK && (document.getElementById('mapper-fy-start-month') || {}).value;
            if (monthNow) { var shortBy = historyShortfall(monthNow); if (shortBy) errors.push(shortBy); }
        }
        return errors;
    }

    function showUploadValidationError(errors) {
        // The file is done with, so the "Still working" note five seconds into a
        // read must not appear under what to fix, or stay there if it already has.
        clearSlowWatch();
        workbook = null;
        var fi = document.getElementById('fileInput'); if (fi) fi.value = '';
        var dn = document.getElementById('uploadNote'); if (dn) dn.style.display = '';
        var dd = document.getElementById('download-container'); if (dd) dd.style.display = 'flex';
        var uploadBox = document.getElementById('uploadBox');
        uploadBox.style.cursor = 'pointer';
        uploadBox.style.border = '1px solid #f87171';
        var html = '<div style="display:flex;flex-direction:column;align-items:center;padding:10px 16px 14px;">'
            + uploadIconSvg
            + '<div style="margin-top:8px;font-size:13px;font-weight:600;color:#b91c1c;">Please fix the following issues and re-upload:</div>'
            + '<ul style="margin:6px 0 0 0;padding-left:18px;font-size:13px;color:#b91c1c;line-height:1.7;text-align:left;">';
        errors.forEach(function(e) { html += '<li>' + e + '</li>'; });
        html += '</ul></div>';
        uploadBox.innerHTML = html;
    }

    function handleFileUpload(e) {
        var file = e.target.files[0];
        if (!file) return;
        // Not a byte is read until the pinned build is in place and has identified
        // itself. The preload in init() means this has normally already resolved and
        // startFileUpload runs on the next tick; if it has not, the file waits rather
        // than being parsed by whatever the page happened to load.
        xlsxReady().then(function() { startFileUpload(file); }, xlsxLoadFailed);
    }

    function startFileUpload(file) {
        uploadedFile = file;
        startSlowWatch();
        var detected = detectIndustry();
        if (detected) { if (!isSimpleFlow) setSpotlightConfig(detected); var lbl = industryDisplayLabels[detected]; if (lbl) selectedIndustryType = lbl; }

        // Show loading state
        var uploadBox = document.getElementById('uploadBox');
        uploadBox.style.border = '1px solid #ACACACFF';
        uploadBox.style.cursor = 'default';
        // The same card it will show when finished, so the box does not change
        // shape when the file lands - the phase sits where the name will be, and
        // the bar is already in place.
        markUploadBox(uploadBox, true);
        uploadBox.innerHTML = uploadCardHtml({
            visual: dataFileIconLoading(), pct: 0, clearable: false,
            titleId: 'mapperReadStatus', detailId: 'mapperReadDetail',
            fillId: 'mapperReadFill', pctId: 'mapperReadPct'
        });
        uploadBox.querySelector('#mapperReadStatus').textContent = 'Reading Your File…';
        uploadBox.querySelector('#mapperReadDetail').textContent = file.name;
        // Inject spinner keyframes if not already present
        if (!document.getElementById('mapper-spinner-style')) {
            var spinStyle = document.createElement('style');
            spinStyle.id = 'mapper-spinner-style';
            spinStyle.textContent = '@keyframes mapperSpin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }';
            document.head.appendChild(spinStyle);
        }
        var n = document.getElementById('uploadNote'); if (n) n.style.display = 'none';
        var d = document.getElementById('download-container'); if (d) d.style.display = 'none';

        var reader = new FileReader();
        reader.onload = function(e) {
            // Parsing a large workbook used to run as one synchronous stretch - read,
            // two sheet_to_json passes, then validation - which is what produced
            // Chrome's "page unresponsive" prompt. The work itself is unavoidable, but
            // it does not have to happen without letting the page breathe. Each phase
            // gets its own turn of the event loop, so the browser stays responsive and
            // the line under the spinner keeps up with where things are.
            var giftJson = null, constJson = null;
            function say(text) {
                var el = document.getElementById('mapperReadStatus');
                if (el) el.textContent = text;
            }
            // Reading the bytes is the first fifth of the bar; the five parse phases
            // divide the rest. Both are real work, so the number is not invented.
            function setRead(n) {
                n = Math.max(0, Math.min(100, Math.round(n)));
                var fill = document.getElementById('mapperReadFill');
                var pct  = document.getElementById('mapperReadPct');
                if (fill) fill.style.width = n + '%';
                if (pct)  pct.textContent = n + '%';
            }
            function bail(err) {
                console.error('Mapper: reading the workbook failed —', err);
                clearSlowWatch();
                var uploadBox = document.getElementById('uploadBox');
                uploadBox.style.cursor = 'pointer';
                uploadBox.innerHTML = uploadIconSvg;
                var dn = document.getElementById('uploadNote'); if (dn) dn.style.display = '';
                var dd = document.getElementById('download-container'); if (dd) dd.style.display = 'flex';
                alert('Error reading file: ' + err.message);
            }
            var phases = [
                ['Reading Your File', function() {
                    // Checked again here rather than trusted from the gate above: the
                    // page's own 0.18.5 tag could in principle land after ours, and the
                    // cost of checking is nothing against parsing a file with the wrong
                    // build and shipping numbers nobody questions.
                    assertXlsx();
                    var data = new Uint8Array(e.target.result);
                    // dense stores each row as an array rather than a map of cell
                    // addresses. On a 100k-row file that is about 20% off the read -
                    // the single biggest cost of opening a file - and sheet_to_json
                    // reads either shape, so nothing downstream notices. Verified
                    // value-identical across all twelve sheets of a real data file.
                    workbook = XLSX.read(data, { type: 'array', dense: true,
                        cellFormula: false, cellHTML: false, cellNF: false });
                    if (workbook.SheetNames.indexOf('Gift Data') === -1) { alert('Error: No Gift Data sheet found!'); return false; }
                    if (workbook.SheetNames.indexOf('Constituent Data') === -1) { alert('Error: No Constituent Data sheet found!'); return false; }
                }],
                ['Reading Gift Data', function() {
                    giftJson = XLSX.utils.sheet_to_json(workbook.Sheets['Gift Data']);
                    uploadedGiftCount = giftJson.length;
                    var ua = {};
                    for (var i = 0; i < giftJson.length; i++) { if (giftJson[i]['Gift Appeal']) ua[giftJson[i]['Gift Appeal']] = true; }
                    giftAppeals = Object.keys(ua).sort();
                }],
                ['Reading Constituent Data', function() {
                    constJson = XLSX.utils.sheet_to_json(workbook.Sheets['Constituent Data'], { defval: '' });
                    uploadedConstituentCount = constJson.length;
                }],
                ['Checking Your Data', function() {
                    var valErrors = validateWorkbook(workbook, giftJson, constJson);
                    if (valErrors.length > 0) { showUploadValidationError(valErrors); return false; }
                }],
                ['Preparing Your Mapping', function() {

                    var uc = {};
                    for (var j = 0; j < constJson.length; j++) { var ct = (constJson[j]['Constituent Type'] || '').toString().trim(); if (ct) uc[ct] = true; }
                    var allConstituentTypeCount = Object.keys(uc).length;
                    constituentTypes = Object.keys(uc).sort().filter(function(ct) { return constituentCategories.indexOf(ct) === -1; });
                    constituentMappingSkipped = constituentTypes.length === 0;
                    if (isStaffing) {
                        var uSol = {};
                        for (var s = 0; s < constJson.length; s++) { var solVal = (constJson[s]['Solicitor'] || '').toString().trim(); if (solVal) uSol[solVal] = true; }
                        solicitors = Object.keys(uSol).sort();
                        selectedSolicitors = {};
                        for (var si = 0; si < solicitors.length; si++) selectedSolicitors[solicitors[si]] = true;
                    }
                    if (isCampaignCounsel) {
                        var uPS = {};
                        for (var ps = 0; ps < giftJson.length; ps++) { var psVal = (giftJson[ps]['Status'] || '').toString().trim(); if (psVal) uPS[psVal] = true; }
                        var psLabels = pledgeStatusCategories.map(function(c) { return c.label; });
                        pledgeStatuses = Object.keys(uPS).sort().filter(function(s) { return psLabels.indexOf(s) === -1; });
                        pledgeStatusMappingSkipped = pledgeStatuses.length === 0;
                    }
                    if (isDevelopmentAssessment) {
                        appealCategories = [];
                        if (workbook.SheetNames.indexOf('Appeals Data') !== -1) {
                            var appealsJson = XLSX.utils.sheet_to_json(workbook.Sheets['Appeals Data'], { defval: '' });
                            var uac = {};
                            for (var ac = 0; ac < appealsJson.length; ac++) { var acVal = (appealsJson[ac]['Appeal Category'] || '').toString().trim(); if (acVal) uac[acVal] = true; }
                            appealCategories = Object.keys(uac).sort();
                        }
                    }
                    // Only on the pilot, and only for a file that carries the
                    // column. Everything downstream of this list - the step
                    // itself, its place in the tracker, and the clearing of a
                    // stood-down manager's name - is empty when the list is,
                    // so gating it here gates all of it. A production run sees
                    // exactly the flow it always has.
                    // Alford's alone: HF's deck has no portfolio figure, so
                    // an HF run never asks which managers are current, even
                    // for a file that carries the column.
                    var uRM = {};
                    if (CLOUD_DECK && isAlford) {
                        for (var rm = 0; rm < constJson.length; rm++) {
                            var rmVal = (constJson[rm]['Relationship Manager'] || '').toString().trim();
                            if (rmVal) uRM[rmVal] = true;
                        }
                    }
                    relationshipManagers = Object.keys(uRM).sort();
                    activeManagers = {};
                    for (var ri = 0; ri < relationshipManagers.length; ri++) activeManagers[relationshipManagers[ri]] = true;
                    managerSelectionDone = relationshipManagers.length === 0;

                    var ug = {};
                    for (var g = 0; g < giftJson.length; g++) { if (giftJson[g]['Gift Type']) ug[giftJson[g]['Gift Type']] = true; }
                    var allGiftTypeCount = Object.keys(ug).length;
                    giftTypes = Object.keys(ug).sort().filter(function(gt) { return giftTypeCategories.indexOf(gt) === -1; });
                    giftTypeMappingSkipped = giftTypes.length === 0;
                    var hasBlankGiftType = !giftTypeMappingSkipped && giftJson.some(function(row) { return !row['Gift Type']; });
                    if (hasBlankGiftType) giftTypes.push('__blank__');
                    if (spotlightConfig) {
                        if (spotlightConfig.type === 'giftAppeal') spotlightSourceData = giftAppeals.slice();
                        else if (spotlightConfig.type === 'constituentType') spotlightSourceData = constituentTypes.slice();
                    }
                    if (!isSimpleFlow && giftAppeals.length === 0) {
                        specialEventSkipped = true;
                        spotlightSkipped = true;
                    }
                    initializeStepTracker(); updateStepTracker(0);
                    // Where the mapping would otherwise have been the last
                    // thing asked, the relationship managers now are, so the
                    // button says where it goes rather than promising to send.
                    var afterMapping = relationshipManagers.length
                        ? 'Continue to Relationship Managers ➡' : 'Submit ➡';
                    if (constituentMappingSkipped && giftTypeMappingSkipped) {
                        ['solicitorDoneBtn','startConstituentFromPledgeBtn','startConstituentFromAppealBtn','startConstituentMappingBtn'].forEach(function(id) {
                            var el = document.getElementById(id); if (el) el.textContent = afterMapping;
                        });
                    } else if (constituentMappingSkipped) {
                        ['solicitorDoneBtn','startConstituentFromPledgeBtn','startConstituentFromAppealBtn','startConstituentMappingBtn'].forEach(function(id) {
                            var el = document.getElementById(id); if (el) el.textContent = 'Continue to Gift Type Mapping ➡';
                        });
                    }
                    if (giftTypeMappingSkipped) {
                        var gtBtn = document.getElementById('startGiftTypeMappingBtn'); if (gtBtn) gtBtn.textContent = afterMapping;
                    }
                    // Laid out like the logo card, since they are a pair: mark on the
                    // left, name and detail stacked beside it, a full bar, and a
                    // control to swap the file out.
                    clearSlowWatch();
                    showDataFileCard(file.name, (isStaffing ? solicitors.length + ' Solicitors &middot; '
                        : isSimpleFlow ? '' : giftAppeals.length + ' Appeals &middot; ')
                        + allConstituentTypeCount + ' Constituent Types &middot; ' + allGiftTypeCount + ' Gift Types');
                    document.getElementById('fileInfo').innerHTML = '';
                    var mb = document.getElementById('mappingBox'); if (mb) mb.style.display = 'block';
                    var ml = document.getElementById('mappingBoxLabel'); if (ml) ml.style.display = 'block';
                    // Notify outer shell page to scroll mappingBox into view
                    window.parent.postMessage({ type: 'mapperBoxReady' }, '*');
                    if (isSimpleFlow) {
                        specialEventSkipped = true;
                        if (isStaffing && solicitors.length > 0) { startSolicitorSelection(); }
                        else if (isDevelopmentAssessment && appealCategories.length > 0) { startAppealCategoryMapping(); }
                        else if (isCampaignCounsel && pledgeStatuses.length > 0) { startPledgeStatusMapping(); }
                        else { startConstituentMapping(); }
                    } else {
                        if (giftAppeals.length === 0) {
                            startConstituentMapping();
                        } else {
                            document.getElementById('categorySetup').style.display = 'block';
                        }
                    }

                }]
            ];
            (function step(i) {
                if (i >= phases.length) return;
                say(phases[i][0] + '…');
                setRead(20 + (i / phases.length) * 80);
                // 16ms rather than 0, so the new label has actually painted before the
                // next blocking stretch begins.
                setTimeout(function() {
                    var ok;
                    try { ok = phases[i][1](); }
                    catch (err) { bail(err); return; }
                    if (ok === false) { clearSlowWatch(); return; }
                    setRead(20 + ((i + 1) / phases.length) * 80);
                    step(i + 1);
                }, 16);
            })(0);
        };
        // The read is genuinely measurable on a large file, so show it rather than
        // sitting at zero until parsing starts.
        reader.onprogress = function(e) {
            if (!e.lengthComputable) return;
            var fill = document.getElementById('mapperReadFill');
            var pct  = document.getElementById('mapperReadPct');
            var n = Math.round((e.loaded / e.total) * 20);
            if (fill) fill.style.width = n + '%';
            if (pct)  pct.textContent = n + '%';
        };
        reader.readAsArrayBuffer(file);
    }

    function addCategory() {
        var input = document.getElementById('categoryInput');
        var name = input.value.trim();
        if (!name) { alert('Please enter an event name'); return; }
        if (categories.length >= 3) { alert('Maximum of 3 events allowed'); return; }
        if (categories.indexOf(name) > -1) { alert('This event already exists'); return; }
        categories.push(name); updateCategoriesList(); input.value = '';
        if (categories.length >= 3) { document.getElementById('addCategoryBtn').disabled = true; document.getElementById('categoryInput').disabled = true; document.getElementById('categoryInput').placeholder = 'Maximum of 3 events reached'; }
        else input.focus();
    }

    function updateCategoriesList() {
        var html = '';
        for (var i = 0; i < categories.length; i++) html += '<div class="category-tag">' + categories[i] + ' <button data-index="' + i + '">×</button></div>';
        document.getElementById('categoriesList').innerHTML = html;
    }

    function removeCategory(index) {
        categories.splice(index, 1); updateCategoriesList();
        if (categories.length < 3) { document.getElementById('addCategoryBtn').disabled = false; document.getElementById('categoryInput').disabled = false; document.getElementById('categoryInput').placeholder = 'Enter event name (e.g., Gala, Golf Tournament, Annual Auction)'; }
    }

    function startMapping() {
        if (categories.length === 0) { alert('Please add at least one event'); return; }
        // The sector can arrive after the upload: on the local test page it is
        // recorded once the selection animation ends. Finding it here meant the
        // spotlight step ran but the step tracker, built at upload, never listed
        // it, and Industry Type went out blank. So a late find now does all that
        // finding it at upload does.
        if (!spotlightConfig) { var d = detectIndustry(); if (d) { setSpotlightConfig(d); var dl = industryDisplayLabels[d]; if (dl && !selectedIndustryType) selectedIndustryType = dl; if (spotlightConfig) { if (spotlightConfig.type === 'giftAppeal') spotlightSourceData = giftAppeals.slice(); else if (spotlightConfig.type === 'constituentType') spotlightSourceData = constituentTypes.slice(); initializeStepTracker(); } } }
        updateStepTracker(getStepIndex('Special Event Mapping')); currentIndex = 0; hasUsedPrevious = false;
        if (spotlightConfig) { document.getElementById('completionNextStep').textContent = 'Click below to continue to spotlight mapping.'; document.getElementById('completionNextButton').textContent = 'Continue to Spotlight Mapping ➝'; document.getElementById('completionNextButton').onclick = startSpotlightMapping; }
        else if (constituentMappingSkipped && giftTypeMappingSkipped) { document.getElementById('completionNextStep').textContent = 'Click below to submit.'; document.getElementById('completionNextButton').textContent = 'Submit ➝'; document.getElementById('completionNextButton').onclick = startGiftTypeMapping; }
        else if (constituentMappingSkipped) { document.getElementById('completionNextStep').textContent = 'Click below to continue to Gift Type mapping.'; document.getElementById('completionNextButton').textContent = 'Continue to Gift Type Mapping ➝'; document.getElementById('completionNextButton').onclick = startGiftTypeMapping; }
        else if (giftTypeMappingSkipped) { document.getElementById('completionNextStep').textContent = 'Click below to continue to Constituent Type mapping.'; document.getElementById('completionNextButton').textContent = 'Continue to Constituent Mapping ➝'; document.getElementById('completionNextButton').onclick = startConstituentMapping; }
        else { document.getElementById('completionNextStep').textContent = 'Click below to continue to Constituent Type mapping.'; document.getElementById('completionNextButton').textContent = 'Continue to Constituent Mapping ➝'; document.getElementById('completionNextButton').onclick = startConstituentMapping; }
        document.getElementById('mappingSection').style.display = 'block'; showCurrentAppeal(); updateProgress();
        document.getElementById('categorySetup').style.display = 'none';
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentAppeal() {
        var container = document.getElementById('mappingContainer');
        if (currentIndex >= giftAppeals.length) { container.innerHTML = ''; document.getElementById('completionCard').style.display = 'block'; document.getElementById('spotlightMappingSection').style.display = 'none'; document.getElementById('constituentMappingSection').style.display = 'none'; document.querySelector('#mappingSection .progress-container').style.display = 'none'; document.querySelector('#mappingSection h2').style.display = 'none'; return; }
        var appeal = giftAppeals[currentIndex]; var cm = mappings[appeal] || null;
        // With the revenue split there are two buttons an event, and a single
        // row of six reads as six unrelated choices. Laid out as a grid
        // instead - an event to a column, gift revenue above sponsorship - so
        // the pairing is visible and the column headings do the explaining.
        var split = CLOUD_DECK && categories.length > 0;
        var html = '<div class="mapping-card"><div class="appeal-label">Gift Appeal ' + (currentIndex+1) + ' of ' + giftAppeals.length + '</div><div class="appeal-name">' + appeal + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select an event:</div>'
            + '<div class="category-buttons' + (split ? ' event-grid' : '') + '"'
            + (split ? ' style="grid-template-columns:repeat(' + categories.length + ',1fr);"' : '') + '>';
        // An event's revenue is stacked two ways on the 2.0 deck, so each event
        // offers two buttons - its gift revenue and its sponsorship revenue -
        // keyed by the event's position rather than its name, so an event
        // somebody calls "Gala - Gift" cannot be read as one half of another.
        //
        // Only on the pilot path. Every other run keeps the single button an
        // event has always had: the split means nothing to a deck that does
        // not stack it, and it would be two more decisions per appeal for
        // every consultant on every client to no end.
        function eventBtn(i, kind, label) {
            return '<button class="category-btn" data-appeal="' + appeal
                 + '" data-category="e' + i + ':' + kind + '" data-mapping-type="event">'
                 + label + '</button>';
        }
        if (!split) {
            for (var i = 0; i < categories.length; i++) {
                html += eventBtn(i, '', categories[i]);
            }
        } else {
            // Rows of a kind rather than pairs of an event, so the grid reads
            // down the columns: every gift button on one line, every
            // sponsorship button under it.
            for (var k = 0; k < EVENT_REVENUE_KINDS.length; k++) {
                for (var e = 0; e < categories.length; e++) {
                    html += eventBtn(e, EVENT_REVENUE_KINDS[k],
                        categories[e] + '<span class="btn-kind">' + EVENT_REVENUE_KINDS[k] + '</span>');
                }
            }
        }
        var skipBtn = '<button class="category-btn non-event-btn" data-appeal="' + appeal + '" data-category="Skip" data-mapping-type="event">Skip</button>';
        // In the grid, Skip belongs with the navigation rather than as a
        // seventh cell: it is not one of the events, and a cell of its own
        // would stretch the grid to carry it.
        html += (split ? '' : skipBtn) + '</div>';
        html += '<div class="navigation-buttons"><div class="nav-left">'
             + '<button class="nav-btn" data-action="previous" data-mapping-type="event"' + (currentIndex === 0 ? ' disabled' : '') + '>← Previous</button>'
             + (split ? skipBtn : '')
             + '</div><button class="nav-btn" id="nextBtn" data-action="next" data-mapping-type="event"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#nextBtn'); if (nb && hasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectCategory(appeal, category) {
        var prevValue = mappings[appeal] || null;
        mappings[appeal] = category; updateProgress();
        var btns = document.querySelectorAll('#mappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { var bc = btns[i].getAttribute('data-category'); if (bc === category) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#nextBtn'); if (nb && hasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        // The advance is pinned to the card that was clicked. Unpinned, two
        // clicks inside the delay each moved on a card, so the card between
        // was never shown and its appeal mapped to nothing. The same guard is
        // on every mapping step below.
        var at = currentIndex;
        setTimeout(function() { if (currentIndex !== at) return; if (!hasUsedPrevious || (hasUsedPrevious && prevValue !== null && prevValue !== category)) nextAppeal(); }, 500);
    }

    function nextAppeal() { if (currentIndex < giftAppeals.length) { currentIndex++; hasUsedPrevious = false; showCurrentAppeal(); updateProgress(); } }
    function previousAppeal() { if (currentIndex > 0) { currentIndex--; hasUsedPrevious = true; showCurrentAppeal(); updateProgress(); } }

    function updateProgress() {
        var mapped = Object.keys(mappings).length; var total = giftAppeals.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('progressBar').style.width = pct + '%';
        document.getElementById('progressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('progressText').textContent = mapped + ' of ' + total + ' appeals mapped';
    }

    function startSpotlightMapping() {
        updateStepTracker(getStepIndex('Spotlight Mapping')); spotlightCurrentIndex = 0; spotlightHasUsedPrevious = false;
        document.getElementById('spotlightMappingTitle').textContent = spotlightConfig.title;
        document.getElementById('spotlightCompletionText').textContent = spotlightConfig.completionText;
        document.getElementById('spotlightMappingSection').style.display = 'block'; showCurrentSpotlight(); updateSpotlightProgress();
        var ssw = document.getElementById('spotlightSkipWrapper'); if (ssw) ssw.style.display = 'block';
        document.getElementById('mappingSection').style.display = 'none';
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentSpotlight() {
        var container = document.getElementById('spotlightMappingContainer');
        if (spotlightCurrentIndex >= spotlightSourceData.length) { container.innerHTML = ''; document.getElementById('spotlightCompletionCard').style.display = 'block'; document.querySelector('#spotlightMappingSection .progress-container').style.display = 'none'; document.querySelector('#spotlightMappingSection h2').style.display = 'none'; return; }
        var sv = spotlightSourceData[spotlightCurrentIndex]; var cm = spotlightMappings[sv] || null;
        var lt = spotlightConfig.type === 'giftAppeal' ? 'Gift Appeal' : 'Constituent Type';
        var html = '<div class="mapping-card"><div class="appeal-label">' + lt + ' ' + (spotlightCurrentIndex+1) + ' of ' + spotlightSourceData.length + '</div><div class="appeal-name">' + sv + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select a spotlight category:</div><div class="category-buttons">';
        for (var i = 0; i < spotlightConfig.categories.length; i++) { if (spotlightConfig.categories[i] !== 'Skip') html += '<button class="category-btn" data-appeal="' + sv + '" data-category="' + spotlightConfig.categories[i] + '" data-mapping-type="spotlight">' + spotlightConfig.categories[i] + '</button>'; }
        html += '<button class="category-btn non-event-btn" data-appeal="' + sv + '" data-category="Skip" data-mapping-type="spotlight">Skip</button></div>';
        html += '<div class="navigation-buttons"><button class="nav-btn" data-action="previous" data-mapping-type="spotlight"' + (spotlightCurrentIndex === 0 ? ' disabled' : '') + '>← Previous</button><button class="nav-btn" id="spotlightNextBtn" data-action="next" data-mapping-type="spotlight"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#spotlightNextBtn'); if (nb && spotlightHasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectSpotlight(sv, category) {
        var prevValue = spotlightMappings[sv] || null;
        spotlightMappings[sv] = category; updateSpotlightProgress();
        var btns = document.querySelectorAll('#spotlightMappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { var bc = btns[i].getAttribute('data-category'); if (bc === category) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#spotlightNextBtn'); if (nb && spotlightHasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        var at = spotlightCurrentIndex;
        setTimeout(function() { if (spotlightCurrentIndex !== at) return; if (!spotlightHasUsedPrevious || (spotlightHasUsedPrevious && prevValue !== null && prevValue !== category)) nextSpotlight(); }, 500);
    }

    function nextSpotlight() { if (spotlightCurrentIndex < spotlightSourceData.length) { spotlightCurrentIndex++; spotlightHasUsedPrevious = false; showCurrentSpotlight(); updateSpotlightProgress(); } }
    function previousSpotlight() { if (spotlightCurrentIndex > 0) { spotlightCurrentIndex--; spotlightHasUsedPrevious = true; showCurrentSpotlight(); updateSpotlightProgress(); } }

    function updateSpotlightProgress() {
        var mapped = Object.keys(spotlightMappings).length; var total = spotlightSourceData.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('spotlightProgressBar').style.width = pct + '%';
        document.getElementById('spotlightProgressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('spotlightProgressText').textContent = mapped + ' of ' + total + ' mapped';
    }

    function startPledgeStatusMapping() {
        if (pledgeStatusMappingSkipped) { startConstituentMapping(); return; }
        updateStepTracker(getStepIndex('Pledge Status Mapping')); pledgeStatusCurrentIndex = 0; pledgeStatusHasUsedPrevious = false;
        document.getElementById('pledgeStatusMappingSection').style.display = 'block';
        showCurrentPledgeStatus(); updatePledgeStatusProgress();
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentPledgeStatus() {
        var container = document.getElementById('pledgeStatusMappingContainer');
        if (pledgeStatusCurrentIndex >= pledgeStatuses.length) {
            container.innerHTML = '';
            // If nothing else to map, go straight to submit state instead of showing an intermediate button
            if (constituentMappingSkipped && giftTypeMappingSkipped) { startGiftTypeMapping(); return; }
            var nextLabel = constituentMappingSkipped ? 'Gift Type Mapping' : 'Constituent Type Mapping';
            var psCard = document.getElementById('pledgeStatusCompletionCard');
            var psBtnEl = document.getElementById('startConstituentFromPledgeBtn');
            if (psCard) { var psParts = psCard.querySelectorAll('p'); if (psParts.length >= 2) psParts[1].textContent = 'Click below to continue to ' + nextLabel + '.'; }
            if (psBtnEl) psBtnEl.textContent = 'Continue to ' + nextLabel + ' ➡';
            psCard.style.display = 'block';
            document.querySelector('#pledgeStatusMappingSection .progress-container').style.display = 'none';
            document.querySelector('#pledgeStatusMappingSection h2').style.display = 'none';
            return;
        }
        var status = pledgeStatuses[pledgeStatusCurrentIndex]; var cm = pledgeStatusMappings[status] || null;
        if (!document.getElementById('pledgeInfoPopup')) {
            var popupDiv = document.createElement('div');
            popupDiv.id = 'pledgeInfoPopup';
            for (var p = 0; p < pledgeStatusCategories.length; p++) { popupDiv.innerHTML += '<div class="info-popup-item"><span class="info-popup-label">' + pledgeStatusCategories[p].label + '</span> — ' + pledgeStatusCategories[p].desc + '</div>'; }
            document.body.appendChild(popupDiv);
        }
        var popupHtml = '<span class="info-icon-wrap" onmouseenter="var el=document.getElementById(\'pledgeInfoPopup\');el.style.display=\'block\';var r=this.getBoundingClientRect();var t=r.top-el.offsetHeight-10;el.style.top=Math.max(10,t)+\'px\';" onmouseleave="document.getElementById(\'pledgeInfoPopup\').style.display=\'none\';">ⓘ</span>';
        var html = '<div class="mapping-card"><div class="appeal-label">Pledge Status ' + (pledgeStatusCurrentIndex+1) + ' of ' + pledgeStatuses.length + '</div><div class="appeal-name">' + status + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select a pledge status category:' + popupHtml + '</div><div class="category-buttons allow-wrap" style="justify-content:center;">';
        for (var i = 0; i < pledgeStatusCategories.length; i++) {
            html += '<button class="category-btn" data-appeal="' + status + '" data-category="' + pledgeStatusCategories[i].label + '" data-mapping-type="pledgestatus">' + pledgeStatusCategories[i].label + '</button>';
        }
        html += '</div><div class="navigation-buttons"><button class="nav-btn" data-action="previous" data-mapping-type="pledgestatus"' + (pledgeStatusCurrentIndex === 0 ? ' disabled' : '') + '>← Previous</button><button class="nav-btn" id="pledgeStatusNextBtn" data-action="next" data-mapping-type="pledgestatus"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#pledgeStatusNextBtn'); if (nb && pledgeStatusHasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectPledgeStatus(status, category) {
        var prevValue = pledgeStatusMappings[status] || null;
        pledgeStatusMappings[status] = category; updatePledgeStatusProgress();
        var btns = document.querySelectorAll('#pledgeStatusMappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { if (btns[i].getAttribute('data-category') === category) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#pledgeStatusNextBtn'); if (nb && pledgeStatusHasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        var at = pledgeStatusCurrentIndex;
        setTimeout(function() { if (pledgeStatusCurrentIndex !== at) return; if (!pledgeStatusHasUsedPrevious || (pledgeStatusHasUsedPrevious && prevValue !== null && prevValue !== category)) nextPledgeStatus(); }, 500);
    }

    function nextPledgeStatus() { if (pledgeStatusCurrentIndex < pledgeStatuses.length) { pledgeStatusCurrentIndex++; pledgeStatusHasUsedPrevious = false; showCurrentPledgeStatus(); updatePledgeStatusProgress(); } }
    function previousPledgeStatus() { if (pledgeStatusCurrentIndex > 0) { pledgeStatusCurrentIndex--; pledgeStatusHasUsedPrevious = true; showCurrentPledgeStatus(); updatePledgeStatusProgress(); } }

    function updatePledgeStatusProgress() {
        var mapped = Object.keys(pledgeStatusMappings).length; var total = pledgeStatuses.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('pledgeStatusProgressBar').style.width = pct + '%';
        document.getElementById('pledgeStatusProgressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('pledgeStatusProgressText').textContent = mapped + ' of ' + total + ' Pledge Statuses Mapped';
    }

    function startAppealCategoryMapping() {
        updateStepTracker(getStepIndex('Appeals Category Mapping')); appealCategoryCurrentIndex = 0; appealCategoryHasUsedPrevious = false;
        document.getElementById('appealCategoryMappingSection').style.display = 'block';
        showCurrentAppealCategory(); updateAppealCategoryProgress();
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentAppealCategory() {
        var container = document.getElementById('appealCategoryMappingContainer');
        if (appealCategoryCurrentIndex >= giftAppeals.length) {
            container.innerHTML = '';
            if (constituentMappingSkipped && giftTypeMappingSkipped) { startGiftTypeMapping(); return; }
            var nextLabel = constituentMappingSkipped ? 'Gift Type Mapping' : 'Constituent Type Mapping';
            var acCard = document.getElementById('appealCategoryCompletionCard');
            var acBtnEl = document.getElementById('startConstituentFromAppealBtn');
            if (acCard) { var acParts = acCard.querySelectorAll('p'); if (acParts.length >= 2) acParts[1].textContent = 'Click below to continue to ' + nextLabel + '.'; }
            if (acBtnEl) acBtnEl.textContent = 'Continue to ' + nextLabel + ' ➡';
            acCard.style.display = 'block';
            document.querySelector('#appealCategoryMappingSection .progress-container').style.display = 'none';
            document.querySelector('#appealCategoryMappingSection h2').style.display = 'none';
            return;
        }
        var appeal = giftAppeals[appealCategoryCurrentIndex]; var cm = appealCategoryMappings[appeal] || null;
        var html = '<div class="mapping-card"><div class="appeal-label">Gift Appeal ' + (appealCategoryCurrentIndex+1) + ' of ' + giftAppeals.length + '</div><div class="appeal-name">' + appeal + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select an appeal category:</div><div class="category-buttons allow-wrap">';
        for (var i = 0; i < appealCategories.length; i++) html += '<button class="category-btn" data-appeal="' + appeal + '" data-category="' + appealCategories[i] + '" data-mapping-type="appealcategory">' + appealCategories[i] + '</button>';
        html += '<button class="category-btn non-event-btn" data-appeal="' + appeal + '" data-category="Skip" data-mapping-type="appealcategory">Skip</button></div>';
        html += '<div class="navigation-buttons"><button class="nav-btn" data-action="previous" data-mapping-type="appealcategory"' + (appealCategoryCurrentIndex === 0 ? ' disabled' : '') + '>← Previous</button><button class="nav-btn" id="appealCategoryNextBtn" data-action="next" data-mapping-type="appealcategory"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#appealCategoryNextBtn'); if (nb && appealCategoryHasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectAppealCategory(appeal, category) {
        var prevValue = appealCategoryMappings[appeal] || null;
        appealCategoryMappings[appeal] = category; updateAppealCategoryProgress();
        var btns = document.querySelectorAll('#appealCategoryMappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { var bc = btns[i].getAttribute('data-category'); if (bc === category) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#appealCategoryNextBtn'); if (nb && appealCategoryHasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        var at = appealCategoryCurrentIndex;
        setTimeout(function() { if (appealCategoryCurrentIndex !== at) return; if (!appealCategoryHasUsedPrevious || (appealCategoryHasUsedPrevious && prevValue !== null && prevValue !== category)) nextAppealCategory(); }, 500);
    }

    function nextAppealCategory() { if (appealCategoryCurrentIndex < giftAppeals.length) { appealCategoryCurrentIndex++; appealCategoryHasUsedPrevious = false; showCurrentAppealCategory(); updateAppealCategoryProgress(); } }
    function previousAppealCategory() { if (appealCategoryCurrentIndex > 0) { appealCategoryCurrentIndex--; appealCategoryHasUsedPrevious = true; showCurrentAppealCategory(); updateAppealCategoryProgress(); } }

    function updateAppealCategoryProgress() {
        var mapped = Object.keys(appealCategoryMappings).length; var total = giftAppeals.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('appealCategoryProgressBar').style.width = pct + '%';
        document.getElementById('appealCategoryProgressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('appealCategoryProgressText').textContent = mapped + ' of ' + total + ' Appeals Mapped';
    }

    function startConstituentMapping() {
        if (constituentMappingSkipped) { startGiftTypeMapping(); return; }
        updateStepTracker(getStepIndex('Constituent Type Mapping')); constituentCurrentIndex = 0; constituentHasUsedPrevious = false;
        document.getElementById('constituentMappingSection').style.display = 'block'; showCurrentConstituentType(); updateConstituentProgress();
        ['mappingSection','spotlightMappingSection','pledgeStatusMappingSection','appealCategoryMappingSection','solicitorSelectionSection','managerSelectionSection'].forEach(function(id){var el=document.getElementById(id);if(el)el.style.display='none';});
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentConstituentType() {
        var container = document.getElementById('constituentMappingContainer');
        if (constituentCurrentIndex >= constituentTypes.length) { container.innerHTML = ''; if (giftTypeMappingSkipped) { startGiftTypeMapping(); return; } updateStepTracker(getStepIndex('Gift Type Mapping')); document.getElementById('constituentCompletionCard').style.display = 'block'; document.querySelector('#constituentMappingSection .progress-container').style.display = 'none'; document.querySelector('#constituentMappingSection h2').style.display = 'none'; return; }
        var ct = constituentTypes[constituentCurrentIndex]; var cm = constituentMappings[ct] || null;
        var html = '<div class="mapping-card"><div class="appeal-label">Constituent Type ' + (constituentCurrentIndex+1) + ' of ' + constituentTypes.length + '</div><div class="appeal-name">' + ct + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select a constituent type:</div><div class="category-buttons allow-wrap">';
        for (var i = 0; i < constituentCategories.length; i++) html += '<button class="category-btn" data-appeal="' + ct + '" data-category="' + constituentCategories[i] + '" data-mapping-type="constituent">' + constituentCategories[i] + '</button>';
        html += '</div><div class="navigation-buttons"><button class="nav-btn" data-action="previous" data-mapping-type="constituent"' + (constituentCurrentIndex === 0 ? ' disabled' : '') + '>← Previous</button><button class="nav-btn" id="constituentNextBtn" data-action="next" data-mapping-type="constituent"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#constituentNextBtn'); if (nb && constituentHasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectConstituentType(origType, mappedType) {
        var prevValue = constituentMappings[origType] || null;
        constituentMappings[origType] = mappedType; updateConstituentProgress();
        var btns = document.querySelectorAll('#constituentMappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { if (btns[i].getAttribute('data-category') === mappedType) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#constituentNextBtn'); if (nb && constituentHasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        var at = constituentCurrentIndex;
        setTimeout(function() { if (constituentCurrentIndex !== at) return; if (!constituentHasUsedPrevious || (constituentHasUsedPrevious && prevValue !== null && prevValue !== mappedType)) nextConstituentType(); }, 500);
    }

    function nextConstituentType() { if (constituentCurrentIndex < constituentTypes.length) { constituentCurrentIndex++; constituentHasUsedPrevious = false; showCurrentConstituentType(); updateConstituentProgress(); } }
    function previousConstituentType() { if (constituentCurrentIndex > 0) { constituentCurrentIndex--; constituentHasUsedPrevious = true; showCurrentConstituentType(); updateConstituentProgress(); } }

    function updateConstituentProgress() {
        var mapped = Object.keys(constituentMappings).length; var total = constituentTypes.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('constituentProgressBar').style.width = pct + '%';
        document.getElementById('constituentProgressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('constituentProgressText').textContent = mapped + ' of ' + total + ' constituent types mapped';
    }


    function listToSentence(items) {
        if (items.length === 1) return items[0];
        if (items.length === 2) return items[0] + ' and ' + items[1];
        return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
    }

    // Shown in the card rather than an alert: an alert has to be dismissed before
    // the form it is talking about can be reached, and it does not survive long
    // enough to read while scrolling back up.
    function showAllDoneError(message) {
        var el = document.getElementById('allDoneError');
        if (!el) { if (message) alert(message); return; }
        el.textContent = message || '';
        el.style.display = message ? 'block' : 'none';
        if (message) {
            try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        }
    }

    // ── THE MAPPER'S OWN UI ───────────────────────────────────────────────────
    // This markup used to live in a custom-code block inside each brand's GHL form,
    // which meant one copy per brand and per variant, each free to drift - the
    // theme colour in them was a hard-coded literal rather than the brand's. It is
    // rendered here instead, so there is one copy and it is version-controlled.
    //
    // Rendering is skipped when the page already carries the shell, so this file
    // works unchanged on the existing GHL-form pages and on a standalone page.
    function shellStyles() {
        return [
        '#mapper-container{--theme-color:' + themeColor + ';--theme-color-hover:' + themeColorHover + ';',
        '  font-family:"Segoe UI",Tahoma,Geneva,Verdana,sans-serif;padding:0 20px;',
        '  color:var(--theme-color);max-width:1200px;margin:0 auto;}',
        '#mapper-container *{margin:0;padding:0;box-sizing:border-box;}',
        '#customSubmitBtn{display:none;}',

        '#mapper-container .step-progress{display:none;padding:20px;margin:20px 0;}',
        // Sized for five steps, not four. Relationship Managers made it five,
        // and the labels were being broken inside words - "Constituen t Type
        // Mapping" - because each step had about sixty pixels to write in.
        // The items take the width and the connectors take what is left,
        // rather than every one of the nine sharing equally.
        '#mapper-container .step-tracker{display:flex;flex-direction:row;justify-content:center;',
        '  align-items:flex-start;max-width:700px;margin:0 auto;}',
        '#mapper-container .step-item{display:flex;flex-direction:column;align-items:center;',
        '  flex:1 1 104px;min-width:0;}',
        '#mapper-container .step-circle{width:40px;height:40px;border-radius:50%;background:#e0e0e0;',
        '  border:3px solid #e0e0e0;display:flex;align-items:center;justify-content:center;font-weight:bold;',
        '  font-size:1em;color:#999;transition:all .3s ease;z-index:2;position:relative;flex-shrink:0;}',
        '#mapper-container .step-circle.active{background:var(--theme-color);border-color:var(--theme-color);',
        '  color:#fff;box-shadow:0 2px 8px ' + themeColorShadow + ';}',
        '#mapper-container .step-circle.completed{background:var(--theme-color);border-color:var(--theme-color);color:#fff;}',
        // overflow-wrap, not word-break: word-break splits inside a word even
        // where there is a space to wrap at, which is what put the "t" of
        // "Constituent" on its own line.
        '#mapper-container .step-label{margin-top:8px;font-size:.72em;text-align:center;color:#666;',
        '  font-weight:600;line-height:1.25;overflow-wrap:break-word;hyphens:auto;}',
        '#mapper-container .step-item.active .step-label{color:var(--theme-color);font-weight:700;}',
        '#mapper-container .step-connector{flex:0 1 32px;height:3px;background:#e0e0e0;',
        '  margin-top:20px;min-width:8px;}',
        '@media (max-width:500px){',
        '  #mapper-container .step-tracker{flex-direction:column;align-items:flex-start;max-width:200px;padding-left:4px;}',
        '  #mapper-container .step-item{flex-direction:row;align-items:center;flex:none;width:100%;gap:12px;padding:4px 0;}',
        '  #mapper-container .step-label{margin-top:0;text-align:left;}',
        '  #mapper-container .step-connector{width:3px;height:24px;min-width:unset;margin-top:0;margin-left:18px;flex:none;}}',

        // Both upload boxes carry .mp-upload-box, so they hover the same way: the
        // edge darkens and nothing fills. A tint on one of a matched pair was the
        // difference showing.
        '.mp-upload-box:hover{border-color:#8f8f8f;}',
        '.mp-upload-box.mp-has-file:hover{border-color:#ACACACFF;}',
        '#mapper-container .upload-section{text-align:center;padding:0;margin:0;}',
        '#mapper-container .upload-section h2{margin-top:30px;}',
        '#mapper-container .upload-section input[type="file"]{display:none;}',
        '#mapper-container .upload-btn{background:var(--theme-color);color:#fff;padding:15px 40px;font-size:1.1em;',
        '  border:none;border-radius:6px;cursor:pointer;transition:all .2s;font-weight:600;}',
        '#mapper-container .upload-btn:hover{background:var(--theme-color-hover);}',
        '#mapper-container .file-info{margin-top:15px;color:var(--theme-color);font-weight:600;}',
        '#mapper-container .upload-note{margin:10px auto 0;max-width:400px;color:#666;font-size:.9em;text-align:center;}',
        '#mapper-container .upload-note strong{font-weight:700;color:#333;}',

        '#mapper-container .category-setup{display:none;animation:mapperFadeIn .5s ease;margin-bottom:20px;padding:0;}',
        '@keyframes mapperFadeIn{from{opacity:0;transform:translateY(-10px);}to{opacity:1;transform:translateY(0);}}',
        '#mapper-container .category-input{display:flex;gap:10px;margin-bottom:20px;}',
        '#mapper-container .category-input input{flex:1;padding:12px;border:2px solid #e0e0e0;border-radius:6px;font-size:1em;}',
        '#mapper-container .category-input button{padding:12px 25px;background:var(--theme-color);color:#fff;',
        '  border:none;border-radius:6px;cursor:pointer;font-weight:600;transition:background .2s;}',
        '#mapper-container .category-input button:hover{background:var(--theme-color-hover);}',
        '#mapper-container .category-input button:disabled{background:#999;cursor:not-allowed;}',
        '#mapper-container .categories-list{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px;}',
        '#mapper-container .category-tag{background:var(--theme-color);color:#fff;padding:8px 15px;border-radius:20px;',
        '  display:flex;align-items:center;gap:8px;font-weight:500;}',
        '#mapper-container .category-tag button{background:rgba(255,255,255,.3);border:none;color:#fff;',
        '  border-radius:50%;width:20px;height:20px;cursor:pointer;font-weight:bold;line-height:1;}',
        '#mapper-container .continue-button-wrapper{display:flex;justify-content:center;align-items:center;',
        '  gap:12px;margin-top:20px;flex-wrap:wrap;}',
        '#mapper-container .skip-btn{background:transparent;color:#999;border:2px solid #ddd;border-radius:8px;',
        '  padding:12px 24px;font-size:14px;font-weight:600;cursor:pointer;transition:color .2s,border-color .2s;}',
        '#mapper-container .skip-btn:hover{color:#666;border-color:#bbb;}',

        '#mapper-container .mapping-section,#mapper-container .spotlight-mapping-section,',
        '#mapper-container .constituent-mapping-section,#mapper-container .gift-type-mapping-section,',
        '#mapper-container .pledge-status-mapping-section,#mapper-container .appeal-category-mapping-section,',
        '#mapper-container .solicitor-selection-section{display:none;animation:mapperFadeIn .5s ease;}',

        '#mapper-container .progress-container{margin-bottom:20px;}',
        '#mapper-container .progress-bar-wrapper{background:#e0e0e0;border-radius:50px;height:30px;overflow:hidden;',
        '  margin-bottom:10px;box-shadow:inset 0 2px 4px rgba(0,0,0,.1);}',
        '#mapper-container .progress-bar-fill{height:100%;background:var(--theme-color);border-radius:50px;',
        '  transition:width .3s ease;display:flex;align-items:center;justify-content:center;color:#fff;',
        '  font-weight:600;font-size:.9em;}',
        '#mapper-container .progress-text{text-align:center;color:var(--theme-color);font-weight:600;font-size:1.1em;}',

        '#mapper-container .mapping-card{background:#f8f9fa;padding:30px;border-radius:12px;margin-bottom:20px;',
        '  border:2px solid var(--theme-color);box-shadow:0 2px 8px ' + themeColorLight + ';}',
        '#mapper-container .appeal-label{font-size:.9em;color:#666;margin-bottom:10px;text-transform:uppercase;',
        '  letter-spacing:1px;font-weight:600;}',
        '#mapper-container .appeal-name{font-size:1.8em;font-weight:700;color:#333;margin-bottom:20px;',
        '  text-align:center;padding:15px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.05);}',
        '#mapper-container .category-buttons{display:flex;justify-content:center;gap:15px;margin-top:15px;',
        '  align-items:stretch;flex-wrap:nowrap;}',
        '#mapper-container .category-buttons.allow-wrap{flex-wrap:wrap;justify-content:center;}',
        '#mapper-container .category-btn{padding:15px;font-size:1em;border:2px solid var(--theme-color);',
        '  border-radius:6px;cursor:pointer;font-weight:600;transition:all .2s ease;background:#fff;',
        '  color:var(--theme-color);flex:1 1 0;}',
        '#mapper-container .category-buttons.allow-wrap .category-btn{flex:0 1 auto;min-width:180px;max-width:200px;}',
        // Skip sits on its own sizing rather than stretching with the categories, but
        // it takes the brand colour like any other choice. It used to be grey, which
        // read as a way out rather than as one of the answers - and on these steps it
        // is often the right answer.
        '#mapper-container .category-btn.non-event-btn{flex:0 0 auto;width:auto;padding:15px 30px;}',
        // An event to a column, its two kinds of revenue one above the other.
        '#mapper-container .category-buttons.event-grid{display:grid;gap:12px;flex-wrap:initial;}',
        '#mapper-container .event-grid .category-btn{flex:initial;display:flex;flex-direction:column;',
        '  align-items:center;justify-content:center;gap:2px;padding:12px 10px;line-height:1.25;}',
        '#mapper-container .event-grid .btn-kind{font-weight:400;font-size:.85em;opacity:.75;}',
        // Skip sits beside Previous there, so the two ways out of a card are
        // together instead of one being a seventh event.
        '#mapper-container .nav-left{display:flex;gap:10px;align-items:center;}',
        '#mapper-container .nav-left .category-btn.non-event-btn{padding:12px 25px;}',
        '#mapper-container .category-btn:hover{background:var(--theme-color);color:#fff;transform:translateY(-2px);',
        '  box-shadow:0 4px 12px ' + themeColorShadow + ';}',
        '#mapper-container .category-btn:active{transform:translateY(0);}',

        '#mapper-container .navigation-buttons{display:flex;justify-content:space-between;margin-top:20px;gap:10px;}',
        '#mapper-container .nav-btn{padding:12px 25px;border:2px solid var(--theme-color);border-radius:6px;',
        '  cursor:pointer;font-weight:600;transition:all .2s;background:#fff;color:var(--theme-color);font-size:1em;}',
        '#mapper-container .nav-btn:hover:not(:disabled){background:var(--theme-color);color:#fff;}',
        '#mapper-container .nav-btn:disabled{opacity:.3;cursor:not-allowed;}',

        '#mapper-container .completion-card{display:none;background:#fff;color:var(--theme-color);padding:40px;',
        '  border-radius:12px;text-align:center;margin-bottom:20px;border:2px solid var(--theme-color);}',
        '#mapper-container .completion-card h2{font-size:2.5em;margin-bottom:15px;}',
        '#mapper-container .completion-card p{font-size:1.2em;color:#666;}',

        '@media (max-width:768px){',
        '  #mapper-container .category-input{flex-direction:column;}',
        '  #mapper-container .category-buttons{flex-wrap:wrap;}',
        '  #mapper-container .step-tracker{flex-direction:column;gap:20px;}',
        '  #mapper-container .step-connector{display:none;}}'
        ].join('\n');
    }

    // One mapping stage. Every flow below is the same four parts - a heading, a
    // progress bar, a completion card and a container - so they are built from one
    // description rather than six near-identical blocks of markup.
    function shellStage(o) {
        return ''
        + '<div class="' + o.cls + '" id="' + o.id + '">'
        +   '<h2 style="margin-bottom:20px;color:var(--theme-color);"' + (o.titleId ? ' id="' + o.titleId + '"' : '') + '>'
        +     (o.title || '') + '</h2>'
        +   '<div class="progress-container"><div class="progress-bar-wrapper">'
        +     '<div class="progress-bar-fill" id="' + o.bar + '" style="width:0%;">'
        +       '<span id="' + o.barText + '"></span></div></div>'
        +     '<div class="progress-text" id="' + o.text + '">0 of 0 mapped</div></div>'
        +   '<div class="completion-card" id="' + o.card + '">'
        +     '<h2>🎉 ' + o.cardTitle + '</h2>'
        +     '<p' + (o.cardTextId ? ' id="' + o.cardTextId + '"' : '') + '>' + (o.cardText || '') + '</p>'
        +     (o.cardNextId ? '<p style="margin-top:10px;" id="' + o.cardNextId + '"></p>' : '')
        +     (o.cardNote ? '<p style="margin-top:10px;">' + o.cardNote + '</p>' : '')
        +     (o.btnId ? '<div class="continue-button-wrapper" style="margin-top:20px;">'
        +                  '<button class="upload-btn" id="' + o.btnId + '">' + o.btnText + '</button></div>' : '')
        +   '</div>'
        +   '<div id="' + o.container + '"></div>'
        +   (o.skipId ? '<div id="' + o.skipWrapId + '" style="text-align:center;margin-top:16px;display:none;">'
        +                 '<button class="skip-btn" id="' + o.skipId + '">Skip Mapping</button></div>' : '')
        + '</div>';
    }

    function shellMarkup() {
        return ''
        + '<div id="mapperClientDetails"></div>'

        + '<div class="upload-section" id="uploadSection" style="text-align:left;padding:0;margin:0;">'
        +   '<h2 id="uploadTitle" style="margin-bottom:10px;margin-top:0;color:#2c3345;text-align:left;'
        +     'font-family:Inter,sans-serif;font-size:14px;font-weight:500;">Client Data File Upload</h2>'
        +   '<input type="file" id="fileInput" accept=".xlsx,.xls">'
        +   '<div id="uploadBox" class="mp-upload-box" style="' + UPLOAD_BOX_CSS + '"></div>'
        +   '<div class="file-info" id="fileInfo"></div>'
        +   '<div class="upload-note" id="uploadNote">Note: the Client Data file <strong>must</strong> use the '
        +     'designated template.<br>Click the link at the top of the page to download the template.</div>'
        + '</div>'

        + '<div class="category-setup" id="categorySetup">'
        +   '<h2 style="margin-bottom:5px;color:var(--theme-color);text-align:center;">Define Your Special Events</h2>'
        +   '<div style="text-align:center;color:#999;font-size:.85em;margin-bottom:20px;">(Maximum 3)</div>'
        +   '<div class="category-input">'
        +     '<input type="text" id="categoryInput" placeholder="Enter event name (e.g., Gala, Golf Tournament, Annual Auction)">'
        +     '<button id="addCategoryBtn">+ Add Event</button></div>'
        +   '<div class="categories-list" id="categoriesList"></div>'
        +   '<div class="continue-button-wrapper">'
        +     '<button class="upload-btn" id="startMappingBtn">Continue to Mapping ➝</button></div>'
        +   '<div id="specialEventSkipWrapper" style="text-align:center;margin-top:16px;">'
        +     '<button class="skip-btn" id="skipSpecialEventBtn">Skip Mapping</button></div>'
        + '</div>'

        + shellStage({ cls:'mapping-section', id:'mappingSection', title:'Map Gift Appeals to Events',
            bar:'progressBar', barText:'progressBarText', text:'progressText',
            card:'completionCard', cardTitle:'Step 1 Complete!',
            cardText:"You've successfully mapped all Gift Appeals to events.",
            cardNextId:'completionNextStep', btnId:'completionNextButton', btnText:'Continue ➝',
            container:'mappingContainer' })

        + shellStage({ cls:'spotlight-mapping-section', id:'spotlightMappingSection', titleId:'spotlightMappingTitle',
            bar:'spotlightProgressBar', barText:'spotlightProgressBarText', text:'spotlightProgressText',
            card:'spotlightCompletionCard', cardTitle:'Step 2 Complete!', cardTextId:'spotlightCompletionText',
            cardNote:'Click below to continue to Constituent Type mapping.',
            btnId:'startConstituentMappingBtn', btnText:'Continue to Constituent Mapping ➝',
            container:'spotlightMappingContainer', skipId:'skipSpotlightBtn', skipWrapId:'spotlightSkipWrapper' })

        + shellStage({ cls:'pledge-status-mapping-section', id:'pledgeStatusMappingSection', title:'Map Pledge Statuses',
            bar:'pledgeStatusProgressBar', barText:'pledgeStatusProgressBarText', text:'pledgeStatusProgressText',
            card:'pledgeStatusCompletionCard', cardTitle:'Pledge Status Mapping Complete!',
            cardText:"You've successfully mapped all Pledge Statuses.",
            cardNote:'Click below to continue to Constituent Type mapping.',
            btnId:'startConstituentFromPledgeBtn', btnText:'Continue to Constituent Mapping ➝',
            container:'pledgeStatusMappingContainer' })

        + shellStage({ cls:'appeal-category-mapping-section', id:'appealCategoryMappingSection', title:'Map Appeal Categories',
            bar:'appealCategoryProgressBar', barText:'appealCategoryProgressBarText', text:'appealCategoryProgressText',
            card:'appealCategoryCompletionCard', cardTitle:'Appeals Mapping Complete!',
            cardText:"You've successfully mapped all Appeal Categories.",
            cardNote:'Click below to continue to Constituent Type mapping.',
            btnId:'startConstituentFromAppealBtn', btnText:'Continue to Constituent Mapping ➝',
            container:'appealCategoryMappingContainer' })

        + '<div class="solicitor-selection-section" id="solicitorSelectionSection">'
        +   '<h2 style="margin-bottom:20px;color:var(--theme-color);">Select Solicitors</h2>'
        +   '<div id="solicitorButtonsContainer"></div>'
        +   '<div class="continue-button-wrapper">'
        +     '<button class="upload-btn" id="solicitorDoneBtn">Continue ➝</button></div>'
        + '</div>'

        + shellStage({ cls:'constituent-mapping-section', id:'constituentMappingSection', title:'Map Constituent Types',
            bar:'constituentProgressBar', barText:'constituentProgressBarText', text:'constituentProgressText',
            card:'constituentCompletionCard', cardTitle:'Constituent Mapping Complete!',
            cardText:"You've successfully mapped all Constituent Types.",
            cardNote:'Click below to continue to Gift Type mapping.',
            btnId:'startGiftTypeMappingBtn', btnText:'Continue to Gift Type Mapping ➝',
            container:'constituentMappingContainer' })

        + shellStage({ cls:'gift-type-mapping-section', id:'giftTypeMappingSection', title:'Map Gift Types',
            bar:'giftTypeProgressBar', barText:'giftTypeProgressBarText', text:'giftTypeProgressText',
            card:'giftTypeCompletionCard', cardTitle:'All Done!',
            cardText:"You've successfully mapped all Gift Types.",
            cardNote:'Your data is ready to submit.',
            container:'giftTypeMappingContainer' })

        + '<div class="step-progress" id="stepProgress"><div class="step-tracker" id="stepTracker"></div></div>'

        + '<div style="text-align:center;margin-top:20px;">'
        +   '<button type="button" id="customSubmitBtn" style="background:' + themeColor + ';color:#fff;'
        +     'padding:15px 40px;font-size:1.1em;border:none;border-radius:6px;cursor:pointer;font-weight:600;'
        +     'width:50%;margin:0 auto;display:inline-block;">Submit</button></div>';
    }

    function renderShell() {
        // The GHL-form pages already carry this markup in a custom-code block.
        // Leave them alone; only build it where it is missing.
        if (document.getElementById('uploadBox')) return false;

        var root = document.getElementById('mapper-root')
                || document.getElementById('mapper-container');
        if (!root) {
            root = document.createElement('div');
            root.id = 'mapper-container';
            document.body.appendChild(root);
        }
        root.id = 'mapper-container';

        if (!document.getElementById('mapper-shell-style')) {
            var st = document.createElement('style');
            st.id = 'mapper-shell-style';
            st.textContent = shellStyles();
            (document.head || document.documentElement).appendChild(st);
        }
        root.innerHTML = shellMarkup();
        console.log('Mapper.js: rendered its own UI shell');
        return true;
    }

    // The one card both upload boxes use, in every state they have. Everything that
    // differs between them is an argument.
    function uploadCardHtml(o) {
        var trash = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            + 'stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14">'
            + '</path></svg>';
        return ''
        + '<div class="mp-card">'
        +   '<span class="mp-card-visual">' + (o.visual || '') + '</span>'
        +   '<span class="mp-card-meta">'
        +     '<b' + (o.titleId ? ' id="' + o.titleId + '"' : '') + '></b>'
        +     '<span class="mp-card-detail"' + (o.detailId ? ' id="' + o.detailId + '"' : '') + '></span>'
        +     '<span class="mp-card-bar">'
        +       '<span class="mp-card-track"><i' + (o.fillId ? ' id="' + o.fillId + '"' : '')
        +         ' style="width:' + (o.pct || 0) + '%;"></i></span>'
        +       '<span class="mp-card-pct"' + (o.pctId ? ' id="' + o.pctId + '"' : '') + '>'
        +         (o.pct || 0) + '%</span>'
        +     '</span>'
        +   '</span>'
        // The button keeps its space even when there is nothing to remove yet, so
        // the bar does not shift sideways when the card changes state.
        +   '<button type="button" class="mp-card-clear"' + (o.clearId ? ' id="' + o.clearId + '"' : '')
        +     (o.clearable ? '' : ' hidden') + ' aria-label="' + (o.clearLabel || 'Remove') + '">'
        +     trash + '</button>'
        + '</div>';
    }

    // Both boxes need mp-upload-box for the shared border, hover and - since the
    // alignment fix - the padding that keeps their two cards on the same grid.
    // Set it here rather than trusting whoever built the element to have done it.
    function markUploadBox(el, hasFile) {
        if (!el) return;
        var cls = String(el.className).replace(/\bmp-upload-box\b|\bmp-has-file\b/g, '').trim();
        el.className = (cls + ' mp-upload-box' + (hasFile ? ' mp-has-file' : '')).trim();
    }

    // The client-data box's icon: a spreadsheet, drawn as a sheet rather than as a
    // web table - uniform cells edge to edge, a row-number gutter and lettered
    // columns, with the header distinguished by a fill instead of its own bar.
    // Two states, so the box says what it is doing rather than only that it is busy.
    function sheetGrid() {
        var K = 'fill="none" stroke="currentColor" stroke-linecap="square" stroke-linejoin="miter"';
        return '<rect x="3" y="3.5" width="18" height="17" rx="1" ' + K + ' stroke-width="1.4"></rect>'
             + '<path d="M3 7.5h18M6.5 3.5v17" ' + K + ' stroke-width="1"></path>'
             + '<path d="M3 11.8h18M3 16.1h18" ' + K + ' stroke-width="1"></path>'
             + '<path d="M12 7.5v13M16.5 7.5v13" ' + K + ' stroke-width="1"></path>'
             + '<path d="M3.4 4h17.2v3.1H3.4z" fill="currentColor" opacity=".16" stroke="none"></path>'
             + '<path d="M3.4 7.5h3.1v12.6H3.4z" fill="currentColor" opacity=".1" stroke="none"></path>';
    }

    function dataFileIconLoading() {
        return '<svg width="86" height="86" viewBox="0 0 24 24" aria-hidden="true" style="color:'
             + themeColor + ';">' + sheetGrid()
             + '<rect class="mp-cell mp-cell1" x="7.1" y="8.1" width="4.3" height="3" fill="currentColor" opacity=".5" stroke="none"></rect>'
             + '<rect class="mp-cell mp-cell2" x="12.6" y="12.4" width="3.3" height="3" fill="currentColor" opacity=".34" stroke="none"></rect>'
             + '<rect class="mp-cell mp-cell3" x="17.1" y="16.7" width="3.3" height="3" fill="currentColor" opacity=".22" stroke="none"></rect>'
             + '</svg>';
    }

    function dataFileIconDone() {
        return '<svg width="86" height="86" viewBox="0 0 24 24" aria-hidden="true" style="color:'
             + themeColor + ';">' + sheetGrid()
             + '<g class="mp-pop">'
             +   '<circle cx="17" cy="17" r="4.4" fill="#fff" stroke="currentColor" stroke-width="1.2"></circle>'
             +   '<path d="m15.2 17 1.4 1.5 2.7-3.2" fill="none" stroke="currentColor" stroke-width="1.4" '
             +     'stroke-linecap="round" stroke-linejoin="round"></path>'
             + '</g></svg>';
    }

    // The client-data box once a file is in, mirroring the logo card. Kept next to
    // the reset it depends on, because the two have to agree about what "empty"
    // means or the box ends up half-populated.
    function showDataFileCard(name, detail) {
        var box = document.getElementById('uploadBox');
        if (!box) return;
        markUploadBox(box, true);
        box.style.cursor = 'default';
        box.innerHTML = uploadCardHtml({
            visual: dataFileIconDone(), pct: 100, clearable: true,
            titleId: 'mapperDataName', detailId: 'mapperDataDetail',
            clearId: 'mapperDataClear', clearLabel: 'Remove this file'
        });
        box.querySelector('#mapperDataName').textContent = name;
        box.querySelector('#mapperDataDetail').innerHTML = detail;
        box.querySelector('#mapperDataClear').addEventListener('click', function(e) {
            e.stopPropagation();
            resetDataFile();
        });
    }

    // Putting the file back means putting the whole flow back: every list derived
    // from it, every section it revealed, and the mapping choices made against it.
    // Anything left behind would be mapped against a file that is no longer there.
    function resetDataFile() {
        workbook = null;
        giftAppeals = []; constituentTypes = []; giftTypes = [];
        pledgeStatuses = []; appealCategories = []; solicitors = [];
        categories = []; mappings = {}; spotlightMappings = {}; constituentMappings = {};
        giftTypeMappings = {}; pledgeStatusMappings = {}; appealCategoryMappings = {};
        selectedSolicitors = {}; spotlightSourceData = [];
        relationshipManagers = []; activeManagers = {}; managerSelectionDone = false;
        pendingDeliverables = null;
        var _files = document.getElementById('mapperFiles');
        if (_files && _files.parentNode) _files.parentNode.removeChild(_files);
        currentIndex = 0; spotlightCurrentIndex = 0; constituentCurrentIndex = 0;
        giftTypeCurrentIndex = 0; pledgeStatusCurrentIndex = 0; appealCategoryCurrentIndex = 0;
        uploadedGiftCount = 0; uploadedConstituentCount = 0;

        ['mappingSection','spotlightMappingSection','constituentMappingSection','giftTypeMappingSection',
         'pledgeStatusMappingSection','appealCategoryMappingSection','solicitorSelectionSection',
         'managerSelectionSection',
         'categorySetup','allDoneCard','mappingBox','mappingBoxLabel','stepProgress'].forEach(function(id) {
            var el = document.getElementById(id); if (el) el.style.display = 'none';
        });
        ['mappingContainer','spotlightMappingContainer','constituentMappingContainer',
         'giftTypeMappingContainer','pledgeStatusMappingContainer','appealCategoryMappingContainer',
         'categoriesList','fileInfo'].forEach(function(id) {
            var el = document.getElementById(id); if (el) el.innerHTML = '';
        });
        var csBtn = document.getElementById('customSubmitBtn');
        if (csBtn && csBtn.parentElement) csBtn.parentElement.style.display = 'none';

        var fi = document.getElementById('fileInput'); if (fi) fi.value = '';
        var note = document.getElementById('uploadNote'); if (note) note.style.display = '';
        var dl = document.getElementById('download-container'); if (dl) dl.style.display = 'flex';
        clearSlowWatch();

        var box = document.getElementById('uploadBox');
        if (box) {
            markUploadBox(box, false);
            box.style.cursor = 'pointer';
            box.style.border = '1px solid #ACACACFF';
            box.innerHTML = '';
            dressUploadBox(box);
        }
    }

    // A warning tied to file size fires on a fast machine that would never have
    // needed it - the AAS file is 8.5MB and loads in about three seconds on a good
    // laptop. Tie it to the clock instead: if the read is still going after five
    // seconds it is genuinely slow here, whatever the file weighs, and that is the
    // only case worth interrupting for.
    var SLOW_READ_MS = 5000;
    var _slowTimer = null;

    function slowNoteEl(create) {
        var note = document.getElementById('mapperSlowNote');
        if (note || !create) return note;
        var box = document.getElementById('uploadBox');
        if (!box || !box.parentNode) return null;
        note = document.createElement('div');
        note.id = 'mapperSlowNote';
        // The page's own palette rather than a warning colour: this is a note about
        // timing, not a problem, and amber made it read as one.
        note.style.cssText = 'margin-top:10px;padding:10px 14px;border-radius:8px;'
            + 'background:#f8f9fa;border:1px solid #e3e7ec;border-left:3px solid ' + themeColor + ';'
            + 'color:#4b5563;font-size:0.85rem;line-height:1.45;text-align:left;';
        box.parentNode.insertBefore(note, box.nextSibling);
        return note;
    }

    function startSlowWatch() {
        clearSlowWatch();
        _slowTimer = setTimeout(function() {
            var note = slowNoteEl(true);
            if (!note) return;
            note.textContent = 'Still working — a large file can take a minute or two to '
                + 'read and prepare. Please keep this page open.';
            note.style.display = 'block';
        }, SLOW_READ_MS);
    }

    function clearSlowWatch() {
        if (_slowTimer) { clearTimeout(_slowTimer); _slowTimer = null; }
        var note = slowNoteEl(false);
        if (note) note.style.display = 'none';
    }

    // Both upload boxes are ours, so they come from one definition rather than two
    // that drift. This is the client-data box's finished appearance - the styles
    // init() applies to it and the badge icon it ends up with.
    var UPLOAD_BOX_CSS = 'border:1px solid #ACACACFF;border-radius:8px;min-height:112px;'
        + 'background:#fff;cursor:pointer;text-align:center;display:flex;flex-direction:column;'
        + 'align-items:center;justify-content:center;width:100%;box-sizing:border-box;'
        + 'transition:border-color .15s ease,background .15s ease;';

    function dressUploadBox(el) {
        if (!el || el.querySelector('.mp-upload-icon')) return;
        var kids = Array.prototype.slice.call(el.children);
        for (var k = 0; k < kids.length; k++) if (kids[k].tagName !== 'INPUT') el.removeChild(kids[k]);
        var wrap = document.createElement('div');
        wrap.className = 'mp-upload-icon';
        wrap.style.cssText = 'display:flex;align-items:center;justify-content:center;'
            + 'padding:14px 0;pointer-events:none;';
        wrap.innerHTML = uploadIconSvg;
        el.insertBefore(wrap, el.firstChild);
    }

    // The client details, rendered and owned by mapper.js. They used to be GHL form
    // fields that this file read, restyled and fought with; nothing on the page is a
    // form control we do not own any more.
    //
    // Laid out to match the form these replace: two titled sections, bold labels,
    // an envelope in the email field and a $ in the threshold, and the month picker
    // and logo box behaving the way the originals did rather than the way the
    // browser's defaults do.
    //
    // Placement: the page marks the spot with <div id="mapperClientDetails"></div>.
    // Without it the panel goes in above the upload box.
    function clientPanelStyles() {
        return [
        '#mapperClientPanel{max-width:760px;margin:0 auto 26px;text-align:left;}',
        '#mapperClientPanel .mp-sec{font-size:17px;font-weight:600;color:#2c3345;margin:24px 0 12px;}',
        '#mapperClientPanel .mp-sec:first-child{margin-top:0;}',
        '#mapperClientPanel .mp-f{margin-bottom:12px;min-width:0;}',
        '#mapperClientPanel label{display:block;font-size:13.5px;font-weight:700;color:#2c3345;margin-bottom:5px;}',
        '#mapperClientPanel label i{color:#b0b7c2;font-style:normal;font-weight:600;}',
        // A grid row already spaces its columns, so the fields inside one carry no
        // bottom margin of their own - the row's own margin is the gap to the next.
        '#mapperClientPanel .mp-row2{display:grid;grid-template-columns:1fr 1fr;gap:14px;}',
        '#mapperClientPanel .mp-row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:14px;}',
        '#mapperClientPanel .mp-row4{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;}',
        '#mapperClientPanel .mp-row2 .mp-f,#mapperClientPanel .mp-row3 .mp-f,',
        '#mapperClientPanel .mp-row4 .mp-f{margin-bottom:0;}',
        '#mapperClientPanel .mp-row2,#mapperClientPanel .mp-row3,',
        '#mapperClientPanel .mp-row4{margin-bottom:12px;}',
        // Four boxes to a row leaves each about a hundred and sixty pixels, so
        // the labels are given a line to wrap into rather than being clipped,
        // and the row keeps a common height whether or not one of them wraps.
        '#mapperClientPanel .mp-row4 .mp-f > label{min-height:2.4em;display:block;}',
        // Three across is too tight for these labels on a narrow screen; two, then one.
        '@media(max-width:720px){#mapperClientPanel .mp-row3,#mapperClientPanel .mp-row4{',
        '  grid-template-columns:1fr 1fr;row-gap:12px;}',
        '  #mapperClientPanel .mp-row4 .mp-f > label{min-height:0;}}',
        '@media(max-width:560px){#mapperClientPanel .mp-row2,#mapperClientPanel .mp-row3,',
        '#mapperClientPanel .mp-row4{grid-template-columns:1fr;row-gap:12px;}}',
        '#mapperClientPanel input[type="text"],#mapperClientPanel input[type="email"],',
        '#mapperClientPanel input[type="number"],#mapperClientPanel .mp-select{',
        '  width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid #d0d5dd;',
        '  border-radius:8px;font-size:14px;font-family:inherit;line-height:1.45;color:#12181f;',
        '  background:#fff;outline:none;transition:border-color .15s ease,box-shadow .15s ease;}',
        // A third of the row is narrower than the longest hints, so trim rather
        // than cut a word in half at the border.
        '#mapperClientPanel input[type="text"],#mapperClientPanel input[type="email"],',
        '#mapperClientPanel input[type="number"]{text-overflow:ellipsis;}',
        '#mapperClientPanel input::placeholder{color:#98a2b3;opacity:1;}',
        '#mapperClientPanel input:hover,#mapperClientPanel .mp-select:hover{border-color:#98a2b3;}',
        '#mapperClientPanel input:focus,#mapperClientPanel .mp-select.mp-open{',
        '  border-color:' + themeColor + ';box-shadow:0 0 0 3px ' + themeColorLight + ';}',
        // Number fields carry a spinner that crowds the text; the value is typed.
        '#mapperClientPanel input[type="number"]{-moz-appearance:textfield;}',
        '#mapperClientPanel input[type="number"]::-webkit-outer-spin-button,',
        '#mapperClientPanel input[type="number"]::-webkit-inner-spin-button{',
        '  -webkit-appearance:none;margin:0;}',

        '#mapperClientPanel .mp-holder{position:relative;}',
        '#mapperClientPanel .mp-affix{position:absolute;left:13px;top:50%;transform:translateY(-50%);',
        '  color:#98a2b3;display:flex;align-items:center;pointer-events:none;font-size:14px;}',
        '#mapperClientPanel input.mp-pad{padding-left:38px;}',

        // A dropdown of our own. A native <select> cannot colour its own option
        // highlight, so the month list lost the brand colour the original had.
        '#mapperClientPanel .mp-select{display:flex;align-items:center;justify-content:space-between;',
        '  cursor:pointer;user-select:none;}',
        '#mapperClientPanel .mp-val{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '#mapperClientPanel .mp-val.mp-ph{color:#98a2b3;}',
        '#mapperClientPanel .mp-caret{flex:none;margin-left:8px;color:#98a2b3;display:flex;}',
        '#mapperClientPanel .mp-options{position:absolute;z-index:60;left:0;right:0;top:calc(100% + 4px);',
        '  background:#fff;border:1px solid #e5e7eb;border-radius:8px;',
        '  box-shadow:0 10px 24px rgba(17,24,39,.10);max-height:220px;overflow-y:auto;display:none;}',
        '#mapperClientPanel .mp-options.mp-open{display:block;}',
        '#mapperClientPanel .mp-opt{padding:9px 14px;font-size:14px;cursor:pointer;color:#12181f;}',
        '#mapperClientPanel .mp-opt:hover,#mapperClientPanel .mp-opt.mp-hi{',
        '  background:' + themeColor + ';color:#fff;}',
        '#mapperClientPanel select.mp-hidden{position:absolute;opacity:0;pointer-events:none;height:0;width:0;}',

        // The logo box is the client-data upload box: same border, radius, height
        // and icon, so the two read as one pair of controls.
        '#mapperClientPanel #mapper-logo{display:none;}',
        '#mapperClientPanel .mp-logo-box{' + UPLOAD_BOX_CSS + '}',
        // Both boxes, not just the logo's. The client-data box carries padding:0
        // inline from UPLOAD_BOX_CSS so its icon centres while empty, and inline
        // beats a stylesheet - which left its card flush to the border while the
        // logo's was inset by 16px, so the text, the bars and the bins all sat
        // slightly apart. !important is what reaches past the inline rule.
        '#mapperClientPanel .mp-upload-box.mp-has-file{cursor:default;padding:8px 16px!important;}',
        // The client-data box sits in this section too, so its own heading becomes a
        // field label like the logo's and the two read as one pair.
        '#mapperClientPanel #uploadSection{margin:0;}',
        '#mapperClientPanel #uploadTitle{font-size:13.5px!important;font-weight:700!important;',
        '  color:#2c3345!important;margin:0 0 6px!important;font-family:inherit!important;}',
        '#mapperClientPanel .upload-note{margin-top:10px;}',
        // One card, used by both boxes and by the data box's loading state. They
        // match because they are the same markup, not because two copies agree.
        '#mapperClientPanel .mp-card{display:flex;align-items:center;gap:16px;width:100%;text-align:left;}',
        '#mapperClientPanel .mp-card-visual{flex:none;width:200px;display:flex;align-items:center;',
        '  justify-content:center;}',
        '@media(max-width:560px){#mapperClientPanel .mp-card-visual{width:104px;}}',
        '#mapperClientPanel .mp-card-meta{min-width:0;flex:1;}',
        '#mapperClientPanel .mp-card-meta b{display:block;font-size:14px;font-weight:600;color:#12181f;',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '#mapperClientPanel .mp-card-detail{display:block;font-size:12.5px;color:#6b7280;min-height:17px;}',
        '#mapperClientPanel .mp-card-bar{display:flex;align-items:center;gap:9px;margin-top:8px;}',
        '#mapperClientPanel .mp-card-track{flex:1;height:5px;border-radius:3px;background:#e5e7eb;overflow:hidden;}',
        '#mapperClientPanel .mp-card-track i{display:block;height:100%;width:0;border-radius:3px;',
        '  background:' + themeColor + ';transition:width .4s ease;}',
        '#mapperClientPanel .mp-card-pct{font-size:11px;color:#6b7280;flex:none;min-width:32px;',
        '  text-align:right;font-variant-numeric:tabular-nums;}',
        '#mapperClientPanel .mp-card-clear{border:0;background:transparent;cursor:pointer;color:#9ca3af;',
        '  padding:6px;line-height:0;flex:none;}',
        '#mapperClientPanel .mp-card-clear:hover{color:#b91c1c;}',
        '@keyframes mapperCellIn{0%{opacity:0}18%{opacity:1}100%{opacity:1}}',
        '@keyframes mapperPopIn{0%{transform:scale(.6);opacity:0}70%{transform:scale(1.06);opacity:1}'
        + '100%{transform:scale(1);opacity:1}}',
        '.mp-cell1{animation:mapperCellIn 2s ease-out infinite;}',
        '.mp-cell2{animation:mapperCellIn 2s ease-out .22s infinite;}',
        '.mp-cell3{animation:mapperCellIn 2s ease-out .44s infinite;}',
        '.mp-pop{animation:mapperPopIn .5s cubic-bezier(.34,1.4,.64,1) both;transform-origin:17px 17px;}',
        '@media(prefers-reduced-motion:reduce){.mp-cell1,.mp-cell2,.mp-cell3,.mp-pop{animation:none!important;}}',
        '#mapperClientPanel .mp-card-clear[hidden]{visibility:hidden;display:block;}',
        '#mapperClientPanel .mp-logo-card{display:flex;align-items:center;gap:14px;width:100%;text-align:left;}',
        // Height-constrained with the width left to follow. A square box letterboxes
        // a wide lockup - most logos are wider than they are tall, so the image ended
        // up sized to the width of the square and a third of its height.
        '#mapperClientPanel .mp-card-visual img{height:94px;width:auto;max-width:100%;',
        '  object-fit:contain;border-radius:4px;background:#fff;}',
        '#mapperClientPanel .mp-logo-meta{min-width:0;flex:1;}',
        '#mapperClientPanel .mp-logo-meta b{display:block;font-size:13px;font-weight:600;color:#12181f;',
        '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '#mapperClientPanel .mp-logo-meta span{font-size:12px;color:#6b7280;}',
        '#mapperClientPanel .mp-logo-bar{display:flex;align-items:center;gap:9px;margin-top:7px;}',
        '#mapperClientPanel .mp-logo-track{flex:1;height:5px;border-radius:3px;background:#e5e7eb;overflow:hidden;}',
        '#mapperClientPanel .mp-logo-track i{display:block;height:100%;width:0;border-radius:3px;',
        '  background:' + themeColor + ';transition:width .45s ease;}',
        '#mapperClientPanel .mp-logo-pct{font-size:11px;color:#6b7280;flex:none;min-width:30px;',
        '  text-align:right;font-variant-numeric:tabular-nums;}',
        '#mapperClientPanel .mp-logo-clear{border:0;background:transparent;cursor:pointer;color:#9ca3af;',
        '  padding:6px;line-height:0;flex:none;}',
        '#mapperClientPanel .mp-logo-clear:hover{color:#b91c1c;}'
        ].join('\n');
    }

    function renderClientPanel() {
        if (document.getElementById('mapper-client-name')) return;   // already built
        var slot = document.getElementById('mapperClientDetails');
        var uploadBox = document.getElementById('uploadBox');
        if (!slot && !uploadBox) return;

        var req = ' <i>*</i>';
        var envelope = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            + 'stroke-width="1.8" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"></rect>'
            + '<path d="m2 7 10 6 10-6"></path></svg>';
        var caret = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            + 'stroke-width="2.4" aria-hidden="true"><path d="m5 8 7 8 7-8"></path></svg>';
        var months = ['January','February','March','April','May','June',
                      'July','August','September','October','November','December'];

        var panel = document.createElement('div');
        panel.id = 'mapperClientPanel';
        panel.innerHTML = ''
            + '<div class="mp-sec">Internal Contact Information</div>'
            + '<div class="mp-row2">'
            +   '<div class="mp-f"><label for="mapper-first-name">First Name' + req + '</label>'
            +     '<input id="mapper-first-name" type="text" placeholder="Enter First Name"></div>'
            +   '<div class="mp-f"><label for="mapper-last-name">Last Name' + req + '</label>'
            +     '<input id="mapper-last-name" type="text" placeholder="Enter Last Name"></div>'
            + '</div>'
            + '<div class="mp-f"><label for="mapper-email">Email' + req + '</label>'
            +   '<div class="mp-holder"><span class="mp-affix">' + envelope + '</span>'
            +   '<input id="mapper-email" type="email" class="mp-pad" placeholder="Enter Email"></div></div>'

            + '<div class="mp-sec">Client Information</div>'
            + '<div class="mp-f"><label for="mapper-client-name">Client Name' + req + '</label>'
            +   '<input id="mapper-client-name" type="text" placeholder="Enter Client Name"></div>'
            // Four across where the pilot adds a fourth, three otherwise.
            // The boxes have the room: the longest thing anyone types in any
            // of them is a formatted amount.
            + '<div class="' + (CLOUD_DECK ? 'mp-row4' : 'mp-row3') + '">'
            +   '<div class="mp-f"><label for="mapper-board-members"># of Board Members</label>'
            +     '<input id="mapper-board-members" type="number" min="0" placeholder="Enter Number"></div>'
            +   '<div class="mp-f"><label id="mapper-fy-label">Fiscal Year Start Month' + req + '</label>'
            +     '<div class="mp-holder">'
            +       '<div class="mp-select" id="mapper-fy-display" tabindex="0" role="combobox"'
            +         ' aria-expanded="false" aria-haspopup="listbox" aria-labelledby="mapper-fy-label">'
            +         '<span class="mp-val mp-ph">Select Month</span>'
            +         '<span class="mp-caret">' + caret + '</span></div>'
            +       '<div class="mp-options" id="mapper-fy-options" role="listbox">'
            +         months.map(function(m) {
                        return '<div class="mp-opt" role="option" data-v="' + m + '">' + m + '</div>'; }).join('')
            +       '</div>'
            +       '<select id="mapper-fy-start-month" class="mp-hidden" tabindex="-1" aria-hidden="true">'
            +         '<option value=""></option>'
            +         months.map(function(m) { return '<option value="' + m + '">' + m + '</option>'; }).join('')
            +       '</select>'
            +     '</div></div>'
            +   '<div class="mp-f"><label for="mapper-major-giving-threshold">Major Giving Threshold' + req + '</label>'
            +     '<div class="mp-holder"><span class="mp-affix">$</span>'
            +     '<input id="mapper-major-giving-threshold" type="text" inputmode="numeric"'
            +       ' autocomplete="off" class="mp-pad" placeholder="Enter Amount"></div></div>'
            // Only on the pilot. It drives one figure in Beyond the Totals on
            // slide 4, which no other flow draws, and a consultant running a
            // Schultz & Williams analysis has no reason to be asked what the
            // client spent on fundraising.
            //
            // There was a box for the number of relationship managers here
            // too. It is gone: the count is the names left standing after the
            // Relationship Managers step, which is the same question answered
            // against the file rather than from memory.
            + (CLOUD_DECK
                ? '<div class="mp-f"><label for="mapper-fundraising-expenses">Fundraising Expenses</label>'
                +   '<div class="mp-holder"><span class="mp-affix">$</span>'
                +   '<input id="mapper-fundraising-expenses" type="text" inputmode="numeric"'
                +     ' autocomplete="off" class="mp-pad" placeholder="Enter Amount"></div></div>'
                : '')
            + '</div>'
            + '<div class="mp-sec">File Uploads</div>'
            + '<div class="mp-f"><label for="mapper-logo">Client Logo File Upload</label>'
            +   '<input id="mapper-logo" type="file" accept="image/png,image/jpeg,image/jpg,image/svg+xml">'
            +   '<div class="mp-logo-box mp-upload-box" id="mapper-logo-box" role="button" tabindex="0"></div></div>';

        if (slot) slot.appendChild(panel);
        else uploadBox.parentNode.insertBefore(panel, uploadBox);

        if (!document.getElementById('mapper-panel-style')) {
            var st = document.createElement('style');
            st.id = 'mapper-panel-style';
            st.textContent = clientPanelStyles();
            (document.head || document.documentElement).appendChild(st);
        }
        // The client-data upload belongs in this section beside the logo. It is part
        // of the shell rather than the panel, so move it in rather than duplicate it.
        var section = document.getElementById('uploadSection');
        if (section) panel.appendChild(section);

        wireMonthPicker();
        wireThresholdField();
        wireLogoBox();
    }

    // The threshold reads back as a number, whatever the box is showing. It is a
    // text field so it can carry commas, which means every reader has to go
    // through here: parseFloat('1,000') is 1, and a threshold of 1 would mark
    // very nearly every donor in the file a major donor without anything looking
    // wrong. Returns NaN when the box is empty or holds no digits.
    function thresholdValue() { return moneyValue('mapper-major-giving-threshold'); }

    function moneyValue(id) {
        var el = document.getElementById(id);
        if (!el) return NaN;
        var digits = String(el.value || '').replace(/[^0-9.]/g, '');
        if (!digits) return NaN;
        return parseFloat(digits);
    }

    // Group the digits as they are typed. The caret is the fiddly part: rewriting
    // the value moves it to the end, so count the digits to its left, reformat,
    // then put it back after that many digits - it stays put on an edit in the
    // middle and rides along when a comma appears to its left.
    function wireThresholdField() {
        wireMoneyField('mapper-major-giving-threshold');
        wireMoneyField('mapper-fundraising-expenses');
    }

    function wireMoneyField(id) {
        var el = document.getElementById(id);
        if (!el) return;

        function group(whole) {
            return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        }
        function format() {
            var before = el.value;
            var caret  = el.selectionStart;
            var digitsLeft = (before.slice(0, caret).match(/[0-9]/g) || []).length;

            // One leading run of digits, at most one decimal point, nothing else.
            var cleaned = before.replace(/[^0-9.]/g, '');
            var dot = cleaned.indexOf('.');
            var whole = dot < 0 ? cleaned : cleaned.slice(0, dot);
            var frac  = dot < 0 ? ''      : cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2);
            whole = whole.replace(/^0+(?=\d)/, '');

            var after = group(whole) + (dot < 0 ? '' : '.' + frac);
            if (after === before) return;
            el.value = after;

            // Walk forward past that many digits; commas the grouping added are
            // stepped over rather than counted.
            var pos = 0, seen = 0;
            while (pos < after.length && seen < digitsLeft) {
                if (/[0-9]/.test(after.charAt(pos))) seen++;
                pos++;
            }
            if (el.setSelectionRange) el.setSelectionRange(pos, pos);
        }

        el.addEventListener('input', format);
        // A pasted "$1,000.00" or "1 000" lands here before anything reads it.
        el.addEventListener('blur', format);
    }

    // The visible list sets a real <select>, so everything downstream keeps reading
    // one ordinary form value.
    function wireMonthPicker() {
        var display = document.getElementById('mapper-fy-display');
        var list    = document.getElementById('mapper-fy-options');
        var select  = document.getElementById('mapper-fy-start-month');
        if (!display || !list || !select) return;
        var val = display.querySelector('.mp-val');

        function close() {
            list.classList.remove('mp-open');
            display.classList.remove('mp-open');
            display.setAttribute('aria-expanded', 'false');
        }
        function open() {
            list.classList.add('mp-open');
            display.classList.add('mp-open');
            display.setAttribute('aria-expanded', 'true');
            var hi = list.querySelector('.mp-hi');
            if (hi && hi.scrollIntoView) hi.scrollIntoView({ block: 'nearest' });
        }
        function choose(month) {
            select.value = month;
            val.textContent = month;
            val.classList.remove('mp-ph');
            var opts = list.querySelectorAll('.mp-opt');
            for (var i = 0; i < opts.length; i++) {
                opts[i].classList.toggle('mp-hi', opts[i].getAttribute('data-v') === month);
            }
            select.dispatchEvent(new Event('change', { bubbles: true }));
            close();
        }

        display.addEventListener('click', function() {
            list.classList.contains('mp-open') ? close() : open();
        });
        display.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); open(); }
            else if (e.key === 'Escape') close();
        });
        list.addEventListener('click', function(e) {
            var opt = e.target.closest('.mp-opt');
            if (opt) choose(opt.getAttribute('data-v'));
        });
        document.addEventListener('click', function(e) {
            if (!display.contains(e.target) && !list.contains(e.target)) close();
        });
    }

    function wireLogoBox() {
        var input = document.getElementById('mapper-logo');
        var box   = document.getElementById('mapper-logo-box');
        if (!input || !box) return;

        function reset() {
            box.innerHTML = '';
            markUploadBox(box, false);
            dressUploadBox(box);
        }
        reset();
        function show(file) {
            var size = file.size < 1048576
                ? Math.round(file.size / 1024) + ' kB'
                : (file.size / 1048576).toFixed(2) + ' MB';
            // Straight into the box: a wrapper around the card would sit between it
            // and the box's own flex layout, and the two boxes would stop matching.
            markUploadBox(box, true);
            box.innerHTML = uploadCardHtml({
                visual: '<img alt="">', pct: 0, clearable: true,
                titleId: 'mapperLogoName', detailId: 'mapperLogoSize',
                fillId: 'mapperLogoFill', pctId: 'mapperLogoPct',
                clearId: 'mapperLogoClear', clearLabel: 'Remove logo'
            });
            var card = box;
            card.querySelector('#mapperLogoName').textContent = file.name;
            card.querySelector('#mapperLogoSize').textContent = size;

            // Read it here rather than at submit: the thumbnail is the confirmation
            // that the right file was picked, and the file object is already in hand.
            // The bar is the read's own progress rather than a decoration - though a
            // logo is small enough that it usually arrives in one event, so it is
            // the transition that makes the travel visible.
            var fill = card.querySelector('#mapperLogoFill');
            var pct  = card.querySelector('#mapperLogoPct');
            function setPct(n) {
                n = Math.max(0, Math.min(100, Math.round(n)));
                fill.style.width = n + '%';
                pct.textContent = n + '%';
            }
            var reader = new FileReader();
            reader.onprogress = function(e) {
                if (e.lengthComputable) setPct((e.loaded / e.total) * 100);
            };
            reader.onload = function() {
                card.querySelector('img').src = reader.result;
                setTimeout(function() { setPct(100); }, 120);
            };
            reader.onerror = function() {
                pct.textContent = 'failed';
                fill.style.background = '#b91c1c';
                setPct(100);
            };
            card.querySelector('#mapperLogoClear').addEventListener('click', function(e) {
                e.stopPropagation();
                input.value = '';
                reset();
            });


            // Start the read only once the bar is on the page and has been laid out.
            // A width set on a detached element, or in the same frame it was inserted,
            // has nothing to transition from - the bar would snap to full instead of
            // travelling, which is the whole point of showing it.
            void fill.offsetWidth;
            reader.readAsDataURL(file);
        }

        box.addEventListener('click', function(e) {
            if (e.target.closest('.mp-logo-clear') || e.target.closest('.mp-logo-card')) return;
            input.click();
        });
        box.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
        });
        input.addEventListener('change', function() {
            var f = input.files && input.files[0];
            if (f) show(f); else reset();
        });
    }

    function showAllDoneCard() {
        // One question still to ask. Every mapping step ends here, so this is
        // the only place that has to know.
        if (!managerSelectionDone && relationshipManagers.length) { startManagerSelection(); return; }
        ['mappingSection','spotlightMappingSection','pledgeStatusMappingSection','appealCategoryMappingSection','solicitorSelectionSection','managerSelectionSection','constituentMappingSection'].forEach(function(id){var el=document.getElementById(id);if(el)el.style.display='none';});
        var gts = document.getElementById('giftTypeMappingSection'); if (gts) gts.style.display = 'block';
        var h2 = gts ? gts.querySelector('h2') : null; if (h2) h2.style.display = 'none';
        var pc = gts ? gts.querySelector('.progress-container') : null; if (pc) pc.style.display = 'none';
        var gtc = document.getElementById('giftTypeCompletionCard'); if (gtc) gtc.style.display = 'none';
        var gtContainer = document.getElementById('giftTypeMappingContainer'); if (gtContainer) gtContainer.innerHTML = '';
        var adc = document.getElementById('allDoneCard');
        if (adc) {
            var sum = document.getElementById('allDoneSummary');
            if (sum) {
                // One line of context, so the last screen before an irreversible step
                // is not purely decorative. Counts come from the parse; if for any
                // reason they are missing, say nothing rather than "0 gifts".
                var g = uploadedGiftCount, c = uploadedConstituentCount;
                sum.textContent = (g && c)
                    ? (g.toLocaleString() + ' gifts and ' + c.toLocaleString() + ' constituents, ready to send.')
                    : 'Ready to send.';
            }
            adc.style.display = 'block';
        }
        var csBtn = document.getElementById('customSubmitBtn');
        if (csBtn) {
            // The button is near-black by default, which matches nothing else on the
            // page - every mapping button above it is already themed.
            csBtn.style.setProperty('background', themeColor, 'important');
            csBtn.style.setProperty('border-color', themeColor, 'important');
            // Move it inside the card, centred at the foot of it, so the card reads as
            // one object rather than a message with a button loose underneath. The
            // status line and the diagnostics panel both anchor to this button, so
            // they follow it in and sit inside the card too.
            if (adc && !adc.contains(csBtn)) {
                var wasIn = csBtn.parentElement;
                var holder = document.createElement('div');
                holder.id = 'allDoneSubmitHolder';
                holder.style.cssText = 'margin-top:22px;text-align:center;';
                adc.appendChild(holder);
                holder.appendChild(csBtn);
                if (wasIn && !wasIn.children.length) wasIn.style.display = 'none';
            } else if (csBtn.parentElement) {
                csBtn.parentElement.style.display = '';
            }
        }
        updateStepTracker(99);
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function startGiftTypeMapping() {
        if (giftTypeMappingSkipped) {
            showAllDoneCard(); return;
        }
        updateStepTracker(getStepIndex('Gift Type Mapping')); giftTypeCurrentIndex = 0; giftTypeHasUsedPrevious = false;
        document.getElementById('giftTypeMappingSection').style.display = 'block'; showCurrentGiftType(); updateGiftTypeProgress();
        ['mappingSection','spotlightMappingSection','pledgeStatusMappingSection','appealCategoryMappingSection','solicitorSelectionSection','managerSelectionSection','constituentMappingSection'].forEach(function(id){var el=document.getElementById(id);if(el)el.style.display='none';});
        setTimeout(function() { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
    }

    function showCurrentGiftType() {
        var container = document.getElementById('giftTypeMappingContainer');
        if (giftTypeCurrentIndex >= giftTypes.length) {
            showAllDoneCard(); return;
        }
        var gt = giftTypes[giftTypeCurrentIndex]; var cm = giftTypeMappings[gt] || null;
        var gtLabel = gt === '__blank__' ? 'Gift Type Not Specified' : gt;
        var html = '<div class="mapping-card"><div class="appeal-label">Gift Type ' + (giftTypeCurrentIndex+1) + ' of ' + giftTypes.length + '</div><div class="appeal-name">' + gtLabel + '</div><div style="text-align:center;margin-bottom:15px;color:#666;font-weight:600;">Select a gift type:</div><div class="category-buttons">';
        for (var i = 0; i < giftTypeCategories.length; i++) html += '<button class="category-btn" data-appeal="' + gt + '" data-category="' + giftTypeCategories[i] + '" data-mapping-type="gifttype">' + giftTypeCategories[i] + '</button>';
        html += '<button class="category-btn non-event-btn" data-appeal="' + gt + '" data-category="Skip" data-mapping-type="gifttype">Skip</button></div>';
        html += '<div class="navigation-buttons"><button class="nav-btn" data-action="previous" data-mapping-type="gifttype"' + (giftTypeCurrentIndex === 0 ? ' disabled' : '') + '>← Previous</button><button class="nav-btn" id="giftTypeNextBtn" data-action="next" data-mapping-type="gifttype"' + (!cm ? ' disabled' : '') + ' style="display:none;">Next →</button></div></div>';
        container.innerHTML = html;
        if (cm) { var btns = container.querySelectorAll('.category-btn'); for (var j = 0; j < btns.length; j++) { if (btns[j].getAttribute('data-category') === cm) { btns[j].style.background = themeColor; btns[j].style.color = 'white'; btns[j].style.borderColor = themeColor; } } }
        var nb = container.querySelector('#giftTypeNextBtn'); if (nb && giftTypeHasUsedPrevious && cm) nb.style.display = 'block';
    }

    function selectGiftType(origType, mappedType) {
        var prevValue = giftTypeMappings[origType] || null;
        giftTypeMappings[origType] = mappedType; updateGiftTypeProgress();
        var btns = document.querySelectorAll('#giftTypeMappingContainer .category-btn');
        for (var i = 0; i < btns.length; i++) { var bc = btns[i].getAttribute('data-category'); if (bc === mappedType) { btns[i].style.background = themeColor; btns[i].style.color = 'white'; btns[i].style.borderColor = themeColor; } else { btns[i].style.background = 'white'; btns[i].style.color = themeColor; btns[i].style.borderColor = themeColor; } }
        var nb = document.querySelector('#giftTypeNextBtn'); if (nb && giftTypeHasUsedPrevious) { nb.disabled = false; nb.style.display = 'block'; }
        var at = giftTypeCurrentIndex;
        setTimeout(function() { if (giftTypeCurrentIndex !== at) return; if (!giftTypeHasUsedPrevious || (giftTypeHasUsedPrevious && prevValue !== null && prevValue !== mappedType)) nextGiftType(); }, 500);
    }

    function nextGiftType() { if (giftTypeCurrentIndex < giftTypes.length) { giftTypeCurrentIndex++; giftTypeHasUsedPrevious = false; showCurrentGiftType(); updateGiftTypeProgress(); } }
    function previousGiftType() { if (giftTypeCurrentIndex > 0) { giftTypeCurrentIndex--; giftTypeHasUsedPrevious = true; showCurrentGiftType(); updateGiftTypeProgress(); } }

    function updateGiftTypeProgress() {
        var mapped = Object.keys(giftTypeMappings).length; var total = giftTypes.length;
        var pct = total > 0 ? Math.round((mapped/total)*100) : 0;
        document.getElementById('giftTypeProgressBar').style.width = pct + '%';
        document.getElementById('giftTypeProgressBarText').textContent = pct === 0 ? '' : pct + '%';
        document.getElementById('giftTypeProgressText').textContent = mapped + ' of ' + total + ' gift types mapped';
    }

    // ---- the Alford pilot ---------------------------------------------------
    // Builds the deck and the two workbooks here, from the tables the upload was
    // built from, and hands them straight to the user. The pipeline module and
    // everything it needs are loaded on demand, so this costs nothing on a run
    // that does not use it.
    function downloadBytes(bytes, filename) {
        var url = URL.createObjectURL(new Blob([bytes]));
        var a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        // Revoked late: Safari has been known to cancel a download whose object
        // URL is released in the same tick as the click.
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }

    // ---- handing the files over -------------------------------------------
    // What a finished run leaves on the screen: every file it built, with its
    // size, a button each and one for all of them together. Nothing downloads
    // on its own.
    //
    // They live in this tab and nowhere else until somebody saves them, which
    // the panel says out loud - the submission carries the client's uploaded
    // file to the archive, not these.
    function showDeliverables(out, clientName) {
        var card = document.getElementById('allDoneCard');
        if (!card || !out || !out.files || !out.files.length) return;

        var old = document.getElementById('mapperFiles');
        if (old) old.parentNode.removeChild(old);

        // How long it took, said once, here - the reel's clock goes with the
        // reel.
        var took = CloudProgress ? CloudProgress.elapsed() : null;
        var tookText = took === null ? '' : (took >= 60
            ? Math.floor(took / 60) + ' min ' + Math.round(took % 60) + ' s'
            : Math.max(1, Math.round(took)) + ' s');

        var wrap = document.createElement('section');
        wrap.id = 'mapperFiles';
        wrap.setAttribute('aria-labelledby', 'mapperFilesTitle');
        // Most people want everything, so the zip is the answer and each file
        // on its own steps back to a small link. A file is named by what it is
        // for; its file name and size are the small print under that.
        var rows = out.files.map(function (f, i) {
            var ext = (String(f.name).split('.').pop() || '').toUpperCase();
            return '<li class="mf-row">'
                 + '<span class="mf-doc" aria-hidden="true"><span>' + escapeHtml(ext) + '</span></span>'
                 + '<span class="mf-meta"><span class="mf-what">' + escapeHtml(f.what) + '</span>'
                 + '<span class="mf-small"><span class="mf-name">' + escapeHtml(f.name) + '</span>, '
                 + sizeOf(f.bytes) + '</span></span>'
                 + '<button type="button" class="mf-btn" data-file="' + i + '" aria-label="Download just '
                 + escapeHtml(f.name) + '">Just this one</button>'
                 + '</li>';
        }).join('');
        wrap.innerHTML = '<span class="mf-tick" aria-hidden="true"></span>'
            + '<h3 class="mf-title" id="mapperFilesTitle">Your files are ready</h3>'
            + (tookText ? '<p class="mf-sub">Built in ' + tookText + '.</p>' : '')
            + '<button type="button" class="mf-btn-all" data-file="all">'
            + '<span class="mf-all-main">Download all ' + out.files.length + ' files</span>'
            + '<span class="mf-all-sub">Everything in one .zip</span></button>'
            + '<ul class="mf-list">' + rows + '</ul>'
            + '<p class="mf-keep" role="note">These files are only on this page. '
            + 'Download them before you close it.</p>'
            + videoLinks();

        wrap.addEventListener('click', function (e) {
            var btn = e.target.closest ? e.target.closest('[data-file]') : null;
            if (!btn) return;
            var which = btn.getAttribute('data-file');
            if (which === 'all') return downloadAll(out, clientName, btn);
            var f = out.files[Number(which)];
            if (f) downloadBytes(f.bytes, f.name);
        });
        if (!document.getElementById('mapper-files-style')) {
            var st = document.createElement('style');
            st.id = 'mapper-files-style';
            st.textContent = deliverableStyles();
            (document.head || document.documentElement).appendChild(st);
        }
        // The reel folds away first, then the files rise into its place: one
        // moment that says the run has finished, rather than a full bar left
        // standing over the downloads.
        var put = function () {
            card.appendChild(wrap);
            setTimeout(function () { window.parent.postMessage({ type: 'scrollToMapperBottom' }, '*'); }, 100);
        };
        if (CloudProgress) CloudProgress.collapse().then(put); else put();
    }

    // HF's walkthrough videos, under the files. A video with no url is left
    // out; with neither, the section is not drawn at all.
    function videoLinks() {
        if (!isHF) return '';
        var live = HF_VIDEOS.filter(function (v) { return v && v.url && String(v.url).trim(); });
        if (!live.length) return '';
        return '<div class="mf-videos"><div class="mf-head">Videos from Mary</div>'
            + live.map(function (v) {
                return '<div class="mf-video"><a href="' + escapeHtml(String(v.url).trim())
                     + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(v.label) + '</a></div>';
            }).join('') + '</div>';
    }

    function sizeOf(bytes) {
        var n = bytes && bytes.length ? bytes.length : 0;
        return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
             : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' bytes';
    }

    // One zip of the lot. fflate is already in the page - the pipeline loads it
    // to read and write every Office file - so this needs nothing new.
    //
    // A .pptx and an .xlsx are zips already: storing them rather than
    // compressing them again saves seconds on a large deck and costs nothing
    // in size. The interactive map is 20-odd megabytes of HTML and does
    // compress, so that one is squeezed.
    function downloadAll(out, clientName, btn) {
        var fflate = window.fflate;
        if (!fflate || !fflate.zipSync) {
            // Rather than fail silently, give them the files one at a time.
            out.files.forEach(function (f) { downloadBytes(f.bytes, f.name); });
            return;
        }
        var was = btn.innerHTML;
        btn.textContent = 'Zipping...';
        btn.disabled = true;
        // Let the button repaint before the main thread goes away.
        setTimeout(function () {
            try {
                var entries = {};
                out.files.forEach(function (f) {
                    var packed = /\.(pptx|xlsx|docx|zip)$/i.test(f.name);
                    entries[f.name] = [f.bytes, { level: packed ? 0 : 6 }];
                });
                var zip = fflate.zipSync(entries);
                downloadBytes(zip, (clientName || 'Analytics') + ' Files.zip');
            } catch (err) {
                MapperDiag.warn('Could not zip the files',
                    (err && err.message ? err.message : String(err)) + ' - download them one at a time');
            }
            btn.innerHTML = was;
            btn.disabled = false;
        }, 30);
    }

    // The brand colour at a given strength, for tints that stay on brand.
    function tint(alpha) {
        var h = String(themeColor).replace('#', '');
        if (h.length === 3) h = h.replace(/./g, '$&$&');
        var n = parseInt(h, 16);
        return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + alpha + ')';
    }

    function deliverableStyles() {
        var c = themeColor;
        return [
            '#mapperFiles{margin-top:26px;text-align:center;color:#1f2933;}',
            '#mapperFiles *{box-sizing:border-box;}',
            '@keyframes mapperFilesIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}',
            '#mapperFiles{animation:mapperFilesIn .5s cubic-bezier(.2,.8,.2,1) both;}',
            // A drawn check in a ring, what happened, how long it took.
            '#mapperFiles .mf-tick{display:block;width:56px;height:56px;margin:0 auto 12px;border-radius:50%;',
            '  border:3px solid ' + c + ';position:relative;}',
            '#mapperFiles .mf-tick::after{content:"";position:absolute;left:19px;top:9px;width:11px;height:21px;',
            '  border:solid ' + c + ';border-width:0 3.5px 3.5px 0;transform:rotate(45deg);}',
            '#mapperFiles .mf-title{margin:0;font-size:22px;line-height:1.25;font-weight:700;color:#1f2933;letter-spacing:-.01em;}',
            '#mapperFiles .mf-title + .mf-sub{margin:5px 0 0;font-size:13.5px;color:#6b7280;}',
            // The answer: one solid button, everything in it.
            '#mapperFiles .mf-btn-all{display:inline-flex;flex-direction:column;align-items:center;gap:2px;margin-top:20px;',
            '  min-width:250px;background:' + c + ';color:#fff;border:0;border-radius:12px;padding:16px 44px;',
            '  font-family:inherit;font-size:17px;font-weight:700;cursor:pointer;transition:opacity .15s ease;}',
            '#mapperFiles .mf-btn-all:hover{opacity:.92;}',
            '#mapperFiles .mf-all-sub{font-size:12px;font-weight:400;opacity:.8;}',
            // What is inside, each with a quiet way to take just that one.
            '#mapperFiles .mf-list{list-style:none;margin:22px auto 0;padding:0;max-width:460px;text-align:left;',
            '  border-top:1px solid #e5e7eb;}',
            '#mapperFiles .mf-row{display:flex;align-items:center;gap:12px;padding:11px 0;margin:0;border-bottom:1px solid #e5e7eb;}',
            '#mapperFiles .mf-doc{flex:none;position:relative;width:32px;height:40px;border-radius:4px;',
            '  background:' + tint(.12) + ';color:' + c + ';display:flex;align-items:flex-end;justify-content:center;',
            '  padding-bottom:5px;clip-path:polygon(0 0,70% 0,100% 22%,100% 100%,0 100%);}',
            '#mapperFiles .mf-doc::before{content:"";position:absolute;right:0;top:0;width:30%;height:22%;',
            '  background:' + tint(.28) + ';border-bottom-left-radius:3px;}',
            '#mapperFiles .mf-doc span{font-size:8.5px;font-weight:800;letter-spacing:.02em;}',
            '#mapperFiles .mf-meta{flex:1;min-width:0;display:flex;flex-direction:column;}',
            '#mapperFiles .mf-what{font-size:14px;color:#1f2933;}',
            '#mapperFiles .mf-small{font-size:12px;color:#6b7280;margin-top:1px;',
            '  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '#mapperFiles .mf-btn{flex:none;background:none;border:0;padding:6px 2px;color:' + c + ';',
            '  font-family:inherit;font-size:12.5px;font-weight:600;cursor:pointer;',
            '  text-decoration:underline;text-underline-offset:3px;}',
            '#mapperFiles .mf-btn:hover{text-decoration-thickness:2px;}',
            '#mapperFiles .mf-btn[disabled],#mapperFiles .mf-btn-all[disabled]{opacity:.6;cursor:default;}',
            '#mapperFiles button:focus-visible{outline:3px solid ' + tint(.45) + ';outline-offset:2px;}',
            // Files closed with the page are gone, so this stays on every brand's
            // panel, but as a small gray line and not a yellow box (Duke, December
            // 2026). It and .mf-sub are named by what they follow so that they
            // outrank the shell's '#mapper-container .completion-card p', which
            // had been making both half as big again.
            '#mapperFiles .mf-list + .mf-keep{margin:14px auto 0;max-width:460px;font-size:12.5px;line-height:1.45;',
            '  color:#6b7280;}',
            '#mapperFiles .mf-videos{max-width:460px;margin:22px auto 0;padding-top:16px;border-top:1px solid #e5e7eb;text-align:left;}',
            '#mapperFiles .mf-videos .mf-head{font-size:14px;font-weight:700;color:#1f2933;margin-bottom:6px;}',
            '#mapperFiles .mf-video{padding:5px 0;font-size:14px;}',
            '#mapperFiles .mf-video a{color:' + c + ';font-weight:600;text-decoration:underline;text-underline-offset:3px;}',
            '@media(max-width:520px){#mapperFiles .mf-btn-all{display:flex;width:100%;min-width:0;padding:16px 20px;}}',
            '@media(prefers-reduced-motion:reduce){#mapperFiles{animation:none;}}',
        ].join('\n');
    }

    function loadPipeline() {
        if (window.AlfordPipeline) return Promise.resolve(window.AlfordPipeline);
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            // The build serial rides along as ?v=. The pipeline reads it back
            // off its own src and hangs it off every module and template it
            // fetches, so a push that changes the deck template or one of the
            // modules - without touching this file - is still a URL the
            // browser has never seen, rather than a 4.6MB hit in its cache.
            s.src = XLSX_URL.replace(/vendor\/.*$/, 'alford_pipeline.js')
                + '?v=' + encodeURIComponent(MAPPER_VERSION);
            s.async = false;
            s.onload = function () {
                if (window.AlfordPipeline) resolve(window.AlfordPipeline);
                else reject(new Error('alford_pipeline.js loaded but set no AlfordPipeline'));
            };
            s.onerror = function () { reject(new Error('could not load alford_pipeline.js')); };
            (document.head || document.documentElement).appendChild(s);
        });
    }

    function readLogo(file) {
        if (!file) return Promise.resolve(null);
        return new Promise(function (resolve) {
            var r = new FileReader();
            r.onloadend = function () {
                var ext = (file.name.split('.').pop() || 'png').toLowerCase();
                resolve({ bytes: new Uint8Array(r.result), ext: ext });
            };
            r.onerror = function () { resolve(null); };
            r.readAsArrayBuffer(file);
        });
    }

    function buildCloudDeliverables(opts) {
        if (!lastComputeResult) {
            MapperDiag.warn('Pilot build skipped', 'the analytics step did not run, so there is nothing to build from');
            return Promise.resolve(null);
        }
        var safe = (opts.clientName || 'Client').replace(/[\\/:*?"<>|]/g, '-').trim();
        var mapsCfg = cloudMapsConfig(opts.clientName);
        MapperDiag.step('Pilot build starting',
            'deck and workbooks, in this browser'
            + (mapsCfg ? ' - donor maps from ' + mapsCfg.url : ' - no donor maps configured'));
        MapperStatus.set('Building the Deck');

        return loadPipeline().then(function (pipeline) {
            return readLogo(opts.logoFile).then(function (logo) {
                return pipeline.build(lastComputeResult, {
                    // Which deck design to build. The real brand, not a
                    // default: a brand whose profile has not been built yet
                    // stops here with a reason, rather than quietly handing
                    // its client somebody else's deck.
                    brand: isAlford ? 'alford' : isSW ? 'sw' : isHF ? 'hf' : 'databasey',
                    fyStartMonth: opts.fyStartMonth,
                    threshold: opts.threshold,
                    clientName: opts.clientName,
                    returnContact: opts.returnContact,
                    returnEmail: opts.returnEmail,
                    boardMemberNumber: opts.boardMemberNumber,
                    fundraisingExpenses: opts.fundraisingExpenses,
                    // The order the events were typed in, so slide 18 reports
                    // the first one entered. Without this the compute falls
                    // back to gift-row order, as LoadEventData did off the raw
                    // appeals - on one test file the three sat in the data as
                    // 3, 2, 1 and the deck led with the third. Names with no
                    // gift behind them are still dropped and still take their
                    // slide with them; that filtering is the compute's.
                    //
                    // Only for the flows that rewrote the Event column from
                    // this list in the first place. The simple flows leave the
                    // client's own values in it, so the names there are not
                    // ours to put in an order.
                    eventNames: (!isSimpleFlow && categories.length)
                        ? categories.slice() : null,
                    logo: logo,
                    maps: mapsCfg,
                    // Where the client's peer group comes from (BENCHMARKING.md),
                    // and what decides it: only where this run reports to a run
                    // monitor, which a cloud run alone does. Absent, the deck
                    // gets no benchmark and nothing is fetched.
                    benchmarks: benchmarkSource()
                }, function (what, info) {
                    MapperDiag.step('Pilot build', what);
                    MapperStatus.stage(info);
                });
            });
        }).then(function (out) {
            // Handed over on the page rather than pushed at the browser.
            //
            // Four downloads firing at once is what browsers put a "allow
            // multiple downloads?" prompt in front of, and a consultant who
            // dismisses it loses files without being told which. Nothing on
            // the screen said what had been produced either. They are all in
            // memory by this point, so listing them costs nothing.
            out.files = [
                { name: safe + ' Analytics.pptx', bytes: out.deck,
                  what: 'The deck' },
                // Hey Fundraiser!'s name for it (Duke, 28 Dec 2026).
                { name: safe + (isHF ? ' Money Map.xlsx' : ' Prospecting.xlsx'), bytes: out.prospecting,
                  what: isHF ? 'Money Map' : 'Donor and prospect lists' },
                { name: safe + ' Interactive Modeling.xlsx', bytes: out.modeling,
                  what: 'Giving targets and projections' },
            ];
            if (out.interactive) {
                out.files.push({ name: 'Interactive Donor Map.html', bytes: out.interactive,
                                 what: 'Donor map, opens in a browser',
                                 // Twenty-odd megabytes of inlined tiles, and
                                 // regenerable from the same data.
                                 archive: false });
            }
            var files = out.files.length;
            // The slides that are drawn rather than filled report separately,
            // because a wrong count there is not visible in the deck without
            // counting figures by eye: a journey slide is a hundred of them
            // and a board slide is one per member.
            var _plBits = [out.log.text + ' values placed',
                           out.log.charts + ' charts filled',
                           out.log.images + ' image' + (out.log.images === 1 ? '' : 's') + ' placed'];
            if (out.log.journeyFigures) {
                _plBits.push(out.log.journeyFigures + ' journey figures over '
                    + (out.log.journeyFigures / 100) + ' slides'
                    + (out.log.journeyTrimmed ? ', ' + out.log.journeyTrimmed + ' unused timeline stops removed' : ''));
            }
            if (out.log.boardFigures) _plBits.push(out.log.boardFigures + ' board members drawn');
            if (out.log.tables) _plBits.push(out.log.tables + ' table' + (out.log.tables === 1 ? '' : 's') + ' written');
            _plBits.push(out.log.deleted + ' slide' + (out.log.deleted === 1 ? '' : 's') + ' removed');
            MapperDiag.step('Pilot build finished',
                _plBits.join(', ') + ' - ' + files + ' files ready to download');
            // Reported separately: a build that lost only its maps is a success
            // with a gap in it, and the gap is worth saying out loud.
            if (out.mapError) MapperDiag.warn('No donor maps', out.mapError);
            // Started here and not waited on: the files are handed over on the
            // page, and a slow archive must not hold that up.
            if (opts.archiveMeta) archiveDeliverables(opts.archiveMeta, out.files);
            // A shape the template no longer has is a value that went nowhere,
            // and the deck looks finished without it. PowerPoint renames shapes
            // whenever one is copied, grouped or duplicated, so a redesigned
            // deck drifts from the fill map quietly unless something says so.
            if (out.missingShapes && out.missingShapes.length) {
                MapperDiag.warn('Deck shapes not found',
                    out.missingShapes.length + ' of them, so those values are missing from the deck: '
                    + out.missingShapes.join(', '));
            }
            return out;
        }).catch(function (err) {
            // Reported, not thrown: the submission is what the client is waiting
            // on, and the existing pipeline still produces all of this.
            MapperDiag.warn('Pilot build failed',
                (err && err.message ? err.message : String(err)) + ' - the submission is unaffected');
            return null;
        });
    }

    function generateExcelBlob() {
        // The write half of the same guarantee. Reaching here means a file was parsed,
        // so the right build was present a moment ago - but the submit happens much
        // later, and the caller already turns a throw into a reported failure.
        assertXlsx();
        var eventOk = specialEventSkipped || Object.keys(mappings).length > 0;
        var spotlightOk = !spotlightConfig || spotlightSkipped || Object.keys(spotlightMappings).length > 0;
        var constituentOk = constituentMappingSkipped || Object.keys(constituentMappings).length > 0;
        var giftTypeOk = giftTypeMappingSkipped || Object.keys(giftTypeMappings).length > 0;
        var solicitorOk = !isStaffing || solicitors.length === 0 || solicitorSelectionDone;
        var appealCategoryOk = !isDevelopmentAssessment || appealCategories.length === 0 || Object.keys(appealCategoryMappings).length > 0;
        var pledgeStatusOk = !isCampaignCounsel || pledgeStatuses.length === 0 || pledgeStatusMappingSkipped || Object.keys(pledgeStatusMappings).length >= pledgeStatuses.length;
        console.log('generateExcelBlob check:', {specialEventSkipped: specialEventSkipped, eventOk: eventOk, spotlightOk: spotlightOk, constituentOk: constituentOk, giftTypeOk: giftTypeOk, solicitorOk: solicitorOk, appealCategoryOk: appealCategoryOk});
        if (!eventOk || !spotlightOk || !constituentOk || !giftTypeOk || !solicitorOk || !appealCategoryOk || !pledgeStatusOk) return null;

        var gd = XLSX.utils.sheet_to_json(workbook.Sheets['Gift Data'], { defval: '' });
        if (isDevelopmentAssessment) {
            // Replace Gift Appeal values in place with mapped Appeal Category (or blank if Skip)
            for (var i = 0; i < gd.length; i++) {
                if (appealCategories.length > 0 && Object.keys(appealCategoryMappings).length > 0) {
                    var mappedAC = appealCategoryMappings[gd[i]['Gift Appeal']];
                    if (mappedAC === 'Skip') gd[i]['Gift Appeal'] = '';
                    else if (mappedAC !== undefined) gd[i]['Gift Appeal'] = mappedAC;
                }
            }
        } else {
            if (!isSimpleFlow) {
                // The appeal was mapped to one event and one kind of revenue
                // within it. The event's name goes in Event, as it always has;
                // the kind goes beside it, because the 2.0 deck stacks gift
                // revenue and sponsorship separately and one column cannot say
                // both.
                for (var i = 0; i < gd.length; i++) {
                    var raw = specialEventSkipped ? undefined : mappings[gd[i]['Gift Appeal']];
                    var ev = '', kind = '';
                    // "e2:Sponsorship" on the pilot path, "e2:" everywhere
                    // else, and a bare event name from a session that began
                    // before this existed.
                    var m = (raw && raw !== 'Skip') ? /^e(\d+):(.*)$/.exec(raw) : null;
                    if (m) { ev = categories[Number(m[1])] || ''; kind = ev ? m[2] : ''; }
                    else if (raw && raw !== 'Skip') { ev = raw; }
                    gd[i]['Event'] = ev;
                    gd[i]['Event Revenue Type'] = kind;
                    delete gd[i]['Gift Appeal'];
                }
            }
            if (isCampaignCounsel && Object.keys(pledgeStatusMappings).length > 0) {
                for (var sc = 0; sc < gd.length; sc++) { var origStat = (gd[sc]['Status'] || '').toString().trim(); var mappedStat = pledgeStatusMappings[origStat]; if (mappedStat !== undefined) gd[sc]['Status'] = mappedStat; }
            }
        }

        if (!isSimpleFlow && spotlightConfig && !spotlightSkipped && Object.keys(spotlightMappings).length > 0) {
            if (spotlightConfig.type === 'giftAppeal') {
                // Always look up spotlight by original Gift Appeal name (row index -> appeal name)
                var origGd = XLSX.utils.sheet_to_json(workbook.Sheets['Gift Data'], { defval: '' });
                for (var j = 0; j < gd.length; j++) {
                    var ap = origGd[j] ? origGd[j]['Gift Appeal'] : null;
                    var raw = spotlightMappings[ap]; var sl = raw === 'Skip' ? '' : (raw !== undefined ? raw : ''); gd[j]['Spotlights'] = sl;
                }
            } else if (spotlightConfig.type === 'constituentType') {
                var cd = XLSX.utils.sheet_to_json(workbook.Sheets['Constituent Data'], { defval: '' });
                var csm = {}; for (var m = 0; m < cd.length; m++) { var raw = spotlightMappings[cd[m]['Constituent Type']]; csm[cd[m]['Constituent ID']] = raw === 'Skip' ? '' : (raw !== undefined ? raw : ''); }
                for (var n = 0; n < gd.length; n++) { var sv = csm[gd[n]['Constituent ID']]; gd[n]['Spotlights'] = sv !== undefined ? sv : ''; }
            }
        } else if (!isSimpleFlow) {
            for (var r = 0; r < gd.length; r++) gd[r]['Spotlights'] = '';
        }

        // Apply gift type mappings - replace Gift Type values in Gift Data.
        // Skip now writes the word 'Skip' rather than leaving the client's own wording
        // in place, so the cash-basis filter below has one value to test for instead of
        // having to know every label a client might have used for a non-gift.
        for (var gt = 0; gt < gd.length; gt++) { var ogt = (gd[gt]['Gift Type'] || '').toString().trim(); var mgt = ogt === '' ? giftTypeMappings['__blank__'] : giftTypeMappings[ogt]; gd[gt]['Gift Type'] = mgt !== undefined ? mgt : ogt; }

        // The analytics are cash basis, so only money actually received survives: Cash
        // and Pledge Payment. A pledge is a promise rather than a receipt, and counting
        // the pledge as well as the payments made against it would book the same money
        // twice. Skip is the user saying this type is not a gift at all.
        //
        // The test is on the final Gift Type, not on the mapping, because a row the file
        // already labelled 'Pledge' never reaches giftTypeMappings - types that already
        // match a standard category are filtered out of the mapping UI as nothing to
        // decide, so they carry no mapping to inspect.
        //
        // Simple flows are left alone. Campaign Counsel is built around pledges and
        // their statuses; stripping them would empty the report it exists to produce.
        if (!isSimpleFlow) {
            var hasGiftTypeData = false;
            for (var ht = 0; ht < gd.length; ht++) {
                if ((gd[ht]['Gift Type'] || '').toString().trim() !== '') { hasGiftTypeData = true; break; }
            }
            // With no gift type recorded anywhere there is nothing to judge, and every
            // row would fail the test - an empty report rather than an unfiltered one.
            if (hasGiftTypeData) {
                var keptGifts = [], droppedBy = {};
                for (var kt = 0; kt < gd.length; kt++) {
                    var fgt = (gd[kt]['Gift Type'] || '').toString().trim();
                    if (fgt === 'Cash' || fgt === 'Pledge Payment') keptGifts.push(gd[kt]);
                    else { var k = fgt || '(blank)'; droppedBy[k] = (droppedBy[k] || 0) + 1; }
                }
                var droppedCount = gd.length - keptGifts.length;
                if (droppedCount) {
                    var breakdown = Object.keys(droppedBy).sort().map(function(k) {
                        return k + ' ' + droppedBy[k];
                    }).join(', ');
                    console.log('Cash basis: removed ' + droppedCount + ' of ' + gd.length
                        + ' gifts (' + breakdown + ')');
                    MapperDiag.step('Cash basis applied', droppedCount + ' of ' + gd.length
                        + ' gifts removed — ' + breakdown);
                }
                gd = keptGifts;
            }
        }

        var sheetCD = workbook.Sheets['Constituent Data'];
        console.log('Constituent sheet !ref:', sheetCD['!ref']);
        var cd2 = XLSX.utils.sheet_to_json(sheetCD, { defval: '' });
        console.log('Constituent rows read:', cd2.length);
        console.log('Constituent mappings defined:', Object.keys(constituentMappings));
        var unmatchedTypes = {};
        for (var p = 0; p < cd2.length; p++) {
            var ot = (cd2[p]['Constituent Type'] || '').toString().trim();
            var mapped = constituentMappings[ot];
            if (mapped) {
                cd2[p]['Constituent Type'] = mapped;
            } else if (ot === '') {
                cd2[p]['Constituent Type'] = 'Individual';
            } else if (constituentCategories.indexOf(ot) === -1) {
                unmatchedTypes[ot] = true;
            }
            if (isStaffing && cd2[p].hasOwnProperty('Solicitor')) {
                var solVal = (cd2[p]['Solicitor'] || '').toString().trim();
                if (solVal && selectedSolicitors[solVal] === false) cd2[p]['Solicitor'] = '';
            }
            // A manager the consultant deselected is cleared from the cell, so
            // the name is out of the file, the donor stops counting as being
            // in a portfolio, and the manager stops counting as one. Done
            // here, before anything reads the sheet, so the data file the
            // client receives says the same as the deck.
            if (cd2[p].hasOwnProperty('Relationship Manager')) {
                var rmCell = (cd2[p]['Relationship Manager'] || '').toString().trim();
                if (rmCell && activeManagers[rmCell] === false) cd2[p]['Relationship Manager'] = '';
            }
        }
        if (Object.keys(unmatchedTypes).length > 0) console.warn('Unmatched constituent types:', Object.keys(unmatchedTypes));

        // Preserve original column order
        var origGiftHeaders = XLSX.utils.sheet_to_json(workbook.Sheets['Gift Data'], {header: 1})[0] || [];
        var origConstHeaders = XLSX.utils.sheet_to_json(workbook.Sheets['Constituent Data'], {header: 1})[0] || [];

                // Auto-add constituent records for any Constituent IDs in Gift Data missing from Constituent Data.
        // IDs are normalized (leading zeros stripped when purely numeric) before comparing, since Excel
        // frequently stores the same ID as a number in one sheet and a zero-padded string in the other
        // (e.g. 53036 vs "053036") — without this, an existing constituent with a real name/address gets
        // a second, blank placeholder row appended for them because the raw string comparison misses.
        var normId = function(v) {
            var s = (v == null ? '' : v).toString().trim();
            return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
        };
        var cdIdSet = {};
        for (var ci = 0; ci < cd2.length; ci++) cdIdSet[normId(cd2[ci]['Constituent ID'])] = true;
        var missingCids = {};
        for (var mi = 0; mi < gd.length; mi++) {
            var mcidRaw = (gd[mi]['Constituent ID'] || '').toString().trim();
            var mcidKey = normId(mcidRaw);
            if (mcidKey && !cdIdSet[mcidKey]) {
                if (!missingCids[mcidKey]) missingCids[mcidKey] = { display: mcidRaw, dates: [] };
                var gdate = gd[mi]['Gift Date'];
                if (gdate !== undefined && gdate !== '') missingCids[mcidKey].dates.push(gdate);
            }
        }
        Object.keys(missingCids).forEach(function(key) {
            var entry = missingCids[key];
            var dates = entry.dates;
            var oldest = dates.length > 0 ? dates.reduce(function(a, b) {
                var ta = typeof a === 'number' ? (a - 25569) * 86400000 : new Date(a).getTime();
                var tb = typeof b === 'number' ? (b - 25569) * 86400000 : new Date(b).getTime();
                return ta <= tb ? a : b;
            }) : '';
            var newRow = {};
            for (var h = 0; h < origConstHeaders.length; h++) newRow[origConstHeaders[h]] = '';
            newRow['Constituent ID'] = entry.display;
            newRow['Constituent Type'] = 'Individual';
            newRow['First Gift Date'] = oldest;
            cd2.push(newRow);
        });

        // UPSTREAM_COMPUTE: derive analytics columns in the mapper (Standard Variant only)
        var _ucGiftSheet = null, _ucConstSheet = null, _ucProspectSheets = null;
        if (UPSTREAM_COMPUTE && !isSimpleFlow) {
            // computeAnalytics returns '' for a blank cell, and SheetJS materializes that as a
            // full <c r="E2" t="str"><v></v></c> element - ~30 bytes of nothing per cell. null
            // is omitted from the sheet XML entirely. On a real client (Montpelier) that padding
            // was 399,555 cells / ~11MB of the 57MB of sheet XML, most of it three Gift Data
            // columns that are blank on every single row. Swap '' -> null on the way out; the
            // values are identical to Excel either way (a blank cell still satisfies ="").
            function _ucAoaSheet(columns, rows) {
                var blanked = rows.map(function(r) {
                    var o = new Array(r.length);
                    for (var i = 0; i < r.length; i++) o[i] = (r[i] === '' ? null : r[i]);
                    return o;
                });
                return XLSX.utils.aoa_to_sheet([columns].concat(blanked));
            }
            try {
                var _ucGiftRows = gd.map(function(r) {
                    return [r['Constituent ID'], r['Gift Date'], r['Gift Amount'], r['Gift Type'],
                            r['Event'] || '', r['Spotlights'] || '', r['Event Revenue Type'] || ''];
                });
                var _ucGiftIds = {};
                for (var _uci = 0; _uci < _ucGiftRows.length; _uci++) { var _ucGid = String(_ucGiftRows[_uci][0] || '').trim(); if (_ucGid) _ucGiftIds[_ucGid] = true; }
                var _ucConsRows = cd2.filter(function(r) { return _ucGiftIds[String(r['Constituent ID'] || '').trim()]; }).map(function(r) {
                    return [r['Constituent ID'], r['Constituent Name'] || r['Name'] || '', r['Constituent Type'] || '', r['First Gift Date'] || '', r['Board Member?'] || r['Board Member'] || '', r['Street Address'] || r['Street'] || '', r['City'] || '', r['State'] || '', r['Zip Code'] || r['Zip'] || '',
                        // Tenth column, read by header name like the nine before it, so it
                        // works wherever the client's file happens to put it - including
                        // last, and including not at all. The compute reads only the first
                        // nine into the output sheet, so carrying it here suppresses the
                        // prospect flags without adding a column the macro is not expecting.
                        r['Deceased?'] || r['Deceased'] || '',
                        // Eleventh and twelfth, read by header name like the ten
                        // before them, so a file that predates these columns simply
                        // carries blanks and every metric that needs them stays off
                        // the deck rather than being guessed at.
                        r['Lifetime Giving'] || r['Lifetime Giving Total'] || r['Lifetime Value'] || '',
                        r['Relationship Manager'] || r['Portfolio'] || r['In Portfolio?'] || ''];
                });
                // The compute keeps one row per Constituent ID. Say so when that
                // actually removed something, because a file with a row per
                // transaction rather than per donor looks normal until a total is
                // summed - and the client is the only one who can fix the export.
                var _ucSeen = {}, _ucDupes = 0;
                for (var _ucd = 0; _ucd < _ucConsRows.length; _ucd++) {
                    var _ucKey = String(_ucConsRows[_ucd][0] == null ? '' : _ucConsRows[_ucd][0]).trim().toLowerCase();
                    if (_ucSeen[_ucKey]) _ucDupes++; else _ucSeen[_ucKey] = true;
                }
                if (_ucDupes) {
                    MapperDiag.step('Duplicate constituents merged',
                        _ucDupes + ' of ' + _ucConsRows.length + ' rows repeated a Constituent ID - '
                        + 'kept one row each for ' + (_ucConsRows.length - _ucDupes) + ' donors');
                }
                // Both come from the panel this file renders. The fallbacks that used to
                // read GHL's multiselect and its threshold input are gone, along with
                // the hard-coded field GUIDs they searched for - and so is the silent
                // default of 10,000, which could substitute a made-up threshold for the
                // client's real one without anything being said.
                var _ucFyEl = document.getElementById('mapper-fy-start-month');
                var _ucFyMonth = (_ucFyEl && _ucFyEl.value) ? _ucFyEl.value : null;
                var _ucThreshold = thresholdValue();
                if (isNaN(_ucThreshold) || _ucThreshold <= 0) _ucThreshold = NaN;
                if (_ucFyMonth && !isNaN(_ucThreshold)) {
                    var _ucResult = computeAnalytics(_ucGiftRows, _ucConsRows, { fyStartMonth: _ucFyMonth, threshold: _ucThreshold, donorJourney: !isSW,
                        // Only the pilot's deck reads these two, so only the
                        // pilot's data file carries them.
                        includeLifetimeAndManager: CLOUD_DECK,
                        // A cloud run stops at the last full fiscal year; the
                        // analytics flow keeps the file it has always had.
                        lastFullYearOnly: CLOUD_DECK });
                    _ucGiftSheet = _ucAoaSheet(_ucResult.gift.columns, _ucResult.gift.rows);
                    _ucConstSheet = _ucAoaSheet(_ucResult.constituent.columns, _ucResult.constituent.rows);
                    // FGD is output as an integer Excel serial to avoid SheetJS timezone fractional offset.
                    // Apply a date number format so Excel renders it as a date, not a plain integer.
                    var _ucFgdCI = _ucResult.gift.columns.indexOf('FGD');
                    if (_ucFgdCI >= 0) {
                        var _ucGiftRange = XLSX.utils.decode_range(_ucGiftSheet['!ref']);
                        for (var _ucFgdR = 1; _ucFgdR <= _ucGiftRange.e.r; _ucFgdR++) {
                            var _ucFgdAddr = XLSX.utils.encode_cell({r: _ucFgdR, c: _ucFgdCI});
                            if (_ucGiftSheet[_ucFgdAddr] && _ucGiftSheet[_ucFgdAddr].v != null) {
                                _ucGiftSheet[_ucFgdAddr].z = 'm/d/yyyy';
                            }
                        }
                    }
                    lastComputeResult = _ucResult;
                    // Build donor/prospect sheets from upstream compute result
                    // Analytics sheets go to template; prospecting sheets go directly to Prospecting.xlsx
                    _ucProspectSheets = {
                        'All Donors':                _ucAoaSheet(_ucResult.allDonors.columns, _ucResult.allDonors.rows),
                        'Major Donors':              _ucAoaSheet(_ucResult.majorDonors.columns, _ucResult.majorDonors.rows),
                        'All Prospects':             _ucAoaSheet(_ucResult.allProspects.columns, _ucResult.allProspects.rows),
                        'Renewals':                  _ucAoaSheet(_ucResult.renewals.columns, _ucResult.renewals.rows),
                        'Major Gift Prospects':      _ucAoaSheet(_ucResult.majorGiftProspects.columns, _ucResult.majorGiftProspects.rows),
                        'Lapsed Major Donors':       _ucAoaSheet(_ucResult.lapsedMajorDonors.columns, _ucResult.lapsedMajorDonors.rows),
                        'Mid-Level Giving Prospects':_ucAoaSheet(_ucResult.midLevelProspects.columns, _ucResult.midLevelProspects.rows),
                        'Planned Giving Prospects':  _ucAoaSheet(_ucResult.plannedGivingProspects.columns, _ucResult.plannedGivingProspects.rows),
                        'Decreased Giving Donors':   _ucAoaSheet(_ucResult.decreasedGivingDonors.columns, _ucResult.decreasedGivingDonors.rows),
                        'Consecutive Giving Donors': _ucAoaSheet(_ucResult.consecutiveGivingDonors.columns, _ucResult.consecutiveGivingDonors.rows),
                    };
                    console.log('UPSTREAM_COMPUTE: gift rows=' + _ucResult.gift.rows.length + ' const rows=' + _ucResult.constituent.rows.length);
                    MapperDiag.step('Analytics computed', _ucResult.gift.rows.length.toLocaleString() + ' gift rows, ' + _ucResult.constituent.rows.length.toLocaleString() + ' constituents');
                } else {
                    console.warn('UPSTREAM_COMPUTE: FY Start Month not found in form, using standard output');
                    MapperDiag.warn('Fiscal Year Start Month not found', 'submitting without the computed analytics columns');
                }
            } catch(_ucErr) {
                console.error('UPSTREAM_COMPUTE error, falling back to standard output:', _ucErr);
                MapperDiag.warn('Analytics computation failed', (_ucErr && _ucErr.message ? _ucErr.message : String(_ucErr)) + ' - falling back to standard output');
            }
        }

        // Build gift data headers
        var giftHeaders = [];
        if (isSimpleFlow) {
            // Keep original column order unchanged for simple flows
            giftHeaders = origGiftHeaders.slice();
        } else {
            // Remove 'Gift Appeal', append Event and Spotlights at end
            for (var gh = 0; gh < origGiftHeaders.length; gh++) {
                if (origGiftHeaders[gh] !== 'Gift Appeal') giftHeaders.push(origGiftHeaders[gh]);
            }
            giftHeaders.push('Event');
            giftHeaders.push('Spotlights');
        }

        var wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, _ucGiftSheet || XLSX.utils.json_to_sheet(gd, {header: giftHeaders}), 'Gift Data');
        XLSX.utils.book_append_sheet(wb, _ucConstSheet || XLSX.utils.json_to_sheet(cd2, {header: origConstHeaders}), 'Constituent Data');
        // Append pre-computed prospect/donor sheets (replaces FILTER-formula versions in template)
        var _ucProspectSheetNames = ['All Donors', 'Major Donors', 'All Prospects', 'Renewals',
            'Major Gift Prospects', 'Lapsed Major Donors', 'Mid-Level Giving Prospects',
            'Planned Giving Prospects', 'Decreased Giving Donors', 'Consecutive Giving Donors'];
        if (_ucProspectSheets) {
            for (var _psi = 0; _psi < _ucProspectSheetNames.length; _psi++) {
                var _psn = _ucProspectSheetNames[_psi];
                if (_ucProspectSheets[_psn]) XLSX.utils.book_append_sheet(wb, _ucProspectSheets[_psn], _psn);
            }
        }
        for (var q = 0; q < workbook.SheetNames.length; q++) {
            var sn = workbook.SheetNames[q];
            var _isProspectSheet = _ucProspectSheets && _ucProspectSheetNames.indexOf(sn) !== -1;
            if (sn !== 'Gift Data' && sn !== 'Constituent Data' && sn !== 'Instructions' && !_isProspectSheet) {
                try {
                    var srcSheet = workbook.Sheets[sn];
                    // For CC Campaign Data, evaluate tier formulas from direct inputs
                    // (formula cells have stale cached v:0 until opened in Excel)
                    var computedCells = {};
                    if (isCampaignCounsel && sn === 'Campaign Data') {
                        var goal = srcSheet['B4'] ? (srcSheet['B4'].v || 0) : 0;
                        if (goal > 0) {
                            // B: LOOKUP(goal*mult, standard_gift_table); C: MAX(1,ROUND(goal*coeff/B,0))
                            var ltbl = [10,25,50,100,250,500,1000,2500,5000,10000,25000,50000,100000,250000,500000,1000000,2500000,5000000,10000000,25000000,50000000,100000000,250000000,500000000,1000000000];
                            function xlLookup(v){var r=ltbl[0];for(var i=0;i<ltbl.length;i++){if(ltbl[i]<=v)r=ltbl[i];else break;}return r;}
                            var bMults  = [0.15, 0.05, 0.025, 0.0125, 0.005, 0.0025, 0.001];
                            var cCoeffs = [0.13, 0.13, 0.13,  0.13,   0.13,  0.12,   0.11];
                            var bv = [], cv = [], dv = [], cumF = 0;
                            for (var ti = 0; ti < 7; ti++) {
                                var tr = ti + 7;
                                var bCell = srcSheet['B' + tr];
                                var bIsFormula = bCell && (bCell.t === 'z' || bCell.f);
                                bv[ti] = (!bIsFormula && bCell && bCell.v !== undefined) ? bCell.v : xlLookup(goal * bMults[ti]);
                                computedCells['B' + tr] = { v: bv[ti], t: 'n', z: '"$"#,##0' };
                                var cCell = srcSheet['C' + tr];
                                var cIsFormula = cCell && (cCell.t === 'z' || cCell.f);
                                cv[ti] = (!cIsFormula && cCell && typeof cCell.v === 'number') ? cCell.v : Math.max(1, Math.round(goal * cCoeffs[ti] / bv[ti]));
                                computedCells['C' + tr] = { v: cv[ti], t: 'n', z: '#,##0' };
                                dv[ti] = bv[ti] * cv[ti];
                                computedCells['D' + tr] = { v: dv[ti], t: 'n', z: '"$"#,##0' };
                                computedCells['E' + tr] = { v: dv[ti] / goal, t: 'n', z: '0%' };
                                cumF += dv[ti] / goal;
                                computedCells['F' + tr] = { v: cumF, t: 'n', z: '0%' };
                            }
                            var sumD7_13 = dv.reduce(function(s, x) { return s + x; }, 0);
                            var d14 = goal - sumD7_13;
                            computedCells['D14'] = { v: d14, t: 'n', z: '"$"#,##0' };
                            computedCells['E14'] = { v: d14 / goal, t: 'n', z: '0%' };
                            computedCells['F14'] = { v: cumF + d14 / goal, t: 'n', z: '0%' };
                            var d15 = goal;
                            computedCells['D15'] = { v: d15, t: 'n', z: '"$"#,##0' };
                            computedCells['E15'] = { v: 1, t: 'n', z: '0%' };
                        }
                    }
                    // Clone sheet as values-only: preserve t, v, z; strip f; inject computed cells
                    var valSheet = {};
                    for (var addr in srcSheet) {
                        if (addr[0] === '!') {
                            valSheet[addr] = srcSheet[addr];
                        } else if (computedCells[addr]) {
                            valSheet[addr] = computedCells[addr];
                        } else {
                            var cell = srcSheet[addr];
                            var nc = { t: cell.t };
                            if (cell.v !== undefined) nc.v = cell.v;
                            if (cell.z !== undefined) nc.z = cell.z;
                            if (cell.f && nc.v === undefined) { nc.v = ''; nc.t = 's'; }
                            valSheet[addr] = nc;
                        }
                    }
                    for (var ca in computedCells) { if (!valSheet[ca]) valSheet[ca] = computedCells[ca]; }
                    XLSX.utils.book_append_sheet(wb, valSheet, sn);
                } catch(e) { console.warn('Could not copy sheet ' + sn + ':', e); }
            }
        }

        // Trailing reference copies of the untouched, as-uploaded Gift Data / Constituent Data —
        // for manual comparison against the processed sheets above if something looks off downstream.
        // workbook.Sheets[...] is never mutated in place anywhere in this function (only the
        // sheet_to_json()-derived gd/cd2 arrays are), so these are genuinely pre-mapper snapshots.
        // Named distinctly so the macro/flow (which only ever reads 'Gift Data'/'Constituent Data'
        // by exact name) ignores them entirely — no separate submission or flow branch needed.
        // A detached, values-only copy of a parsed sheet.
        //
        // Handles both shapes SheetJS produces. A sparse sheet keys its cells by address;
        // a dense one keeps them in !data as an array of row arrays, and the upload is read
        // dense. Copying !data by reference would make this an alias rather than a copy -
        // it would strip nothing, and anything that later touched the parsed workbook would
        // rewrite the very rows these sheets exist to preserve. For a record of what was
        // uploaded, that is the one failure that matters, so the rows are copied out.
        //
        // Formulas are dropped rather than carried: cellFormula is false on read, so there
        // should be none, but this must not depend on a read option set a thousand lines
        // away. A formula cell with no cached value becomes blank rather than a stale number.
        function cloneSheetValuesOnly(srcSheet) {
            function plain(cell) {
                if (!cell) return cell;
                var nc = { t: cell.t };
                if (cell.v !== undefined) nc.v = cell.v;
                if (cell.z !== undefined) nc.z = cell.z;
                if (cell.f && nc.v === undefined) { nc.v = ''; nc.t = 's'; }
                return nc;
            }
            var out = {};
            for (var addr in srcSheet) {
                if (addr === '!data') continue;
                if (addr[0] === '!') { out[addr] = srcSheet[addr]; continue; }
                out[addr] = plain(srcSheet[addr]);
            }
            if (Array.isArray(srcSheet['!data'])) {
                var rows = srcSheet['!data'], copy = new Array(rows.length);
                for (var r = 0; r < rows.length; r++) {
                    var row = rows[r];
                    if (!row) { copy[r] = row; continue; }
                    var nr = new Array(row.length);
                    for (var c = 0; c < row.length; c++) nr[c] = plain(row[c]);
                    copy[r] = nr;
                }
                out['!data'] = copy;
            }
            return out;
        }
        // A verbatim record of what was uploaded, carried alongside the processed data.
        //
        // Nothing reads these sheets - not the PAD flow, not a macro, not the deck. They
        // exist so that when a number is questioned months later, the rows it came from can
        // be looked at as submitted, before mapping, before the cash-basis filter, before
        // any of it. The processed sheets cannot answer that question: by then gift types
        // have been rewritten, Gift Appeal has become Event, and every pledge is gone.
        //
        // It is not free. Measured on synthetic data at three scales, the two sheets add a
        // consistent ~38%: +0.6MB on a 3k-gift file, +12.9MB and about 4.7s of extra write
        // time at SW scale (102k gifts). That is the price of being able to answer the
        // question at all, and it is paid on every submission rather than only the ones
        // that later turn out to need it - a record kept only when trouble is expected is
        // not a record. Set to false to stop sending them.
        // The two ways of keeping the original are alternatives, not additions, so the
        // rows are never paid for twice: when the archive flow is configured it has the
        // whole workbook verbatim and these sheets are redundant weight on the main
        // submission. Until it is configured they stay, because some record beats none.
        // So with PA_ORIGINAL_URL empty this behaves exactly as it does today, and
        // filling it in slims the main POST by ~38% on its own.
        var INCLUDE_ORIGINAL_SHEETS = !PA_ORIGINAL_URL;
        if (INCLUDE_ORIGINAL_SHEETS) {
            if (workbook.Sheets['Gift Data']) XLSX.utils.book_append_sheet(wb, cloneSheetValuesOnly(workbook.Sheets['Gift Data']), 'Gift Data (Original)');
            if (workbook.Sheets['Constituent Data']) XLSX.utils.book_append_sheet(wb, cloneSheetValuesOnly(workbook.Sheets['Constituent Data']), 'Constituent Data (Original)');
        }

        // bookSST writes repeated strings once into a shared-string table and references them by
        // index, instead of inlining every occurrence. Excel itself writes files this way - it is
        // why the 4MB source expands to 21MB here. On Montpelier's Gift Data alone, "Cash" and
        // "Individuals" were each written out ~40,700 times.
        return new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true, bookSST: true })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
