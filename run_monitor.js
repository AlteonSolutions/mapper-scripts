/*
 * run_monitor.js – tells the run monitor what a cloud run is doing.
 *
 * Loaded by mapper.js on a cloud run only (CLOUD_DECK), and only when a
 * receiver is configured. mapper.js does not wait for it: it pushes calls onto
 * window.MapperRunMonitorQ from the moment the page loads, and this drains the
 * queue when it arrives and handles each call as it comes after that.
 *
 * The contract is monitor/EVENTS.md. Two rules matter more than the rest:
 *
 *   - Fire and forget. Nothing here may slow, change or stop a run. Every
 *     entry point is inside a try, nothing is awaited, and no answer from the
 *     receiver is read.
 *   - Operational data, plus the client name and contact email the form asked
 *     for. Never anything read from the client's file.
 */
(function () {
    'use strict';
    var Q = window.MapperRunMonitorQ;
    if (!Q || Q.__runMonitor) return;

    var URL_ = String(Q.url || '').replace(/\/+$/, '') + '/ingest';
    var BENCH_URL = URL_ + '/benchmark';
    var BRAND = Q.brand, SERIAL = Q.serial;
    var LINE_MAX = 500, REPORT_MAX = 30000;

    // MapperStatus's lines, as the stages they stand for. The rest are
    // instant or said better by the pipeline's own stages.
    var FROM_LINE = {
        'Checking Your Entries': 'entries',
        'Uploading Client Data File': 'datafile',
        'Formatting Client Data File': 'fallback'
    };
    var STAGES = { entries: 1, datafile: 1, numbers: 1, prospecting: 1, template: 1, 'template-done': 1,
                   'maps-sent': 1, 'maps-back': 1, 'maps-none': 1, deck: 1, modeling: 1, fallback: 1 };

    var run = null;   // { id, seq, t0, reporter, stage, warnings, ended }

    function cut(s, n) { s = s == null ? '' : String(s); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
    function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
    function num(x) { return (typeof x === 'number' && isFinite(x) && x >= 0) ? Math.round(x * 10) / 10 : undefined; }

    // The diagnostics report, line by line cut to size and then cut as a
    // whole. It is meant to hold counts, sizes and timings only; this is the
    // belt to that braces, so that one long error message cannot carry a
    // page of whatever it was quoting.
    function report() {
        var txt = '';
        try { txt = run && run.reporter ? String(run.reporter()) : ''; } catch (e) { txt = ''; }
        return cut(txt.split('\n').map(function (l) { return cut(l, LINE_MAX); }).join('\n'), REPORT_MAX);
    }

    function post(url, body) {
        var sent = false;
        try {
            if (navigator.sendBeacon) sent = navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
        } catch (e) { sent = false; }
        if (!sent && window.fetch) {
            fetch(url, { method: 'POST', mode: 'no-cors', keepalive: body.length < 60000,
                         credentials: 'omit', headers: { 'Content-Type': 'text/plain' }, body: body })
                .catch(function () {});
        }
    }

    // A run that is not a client's: a page on this machine, a browser driven
    // by a test (navigator.webdriver), the local harness, or the synthetic
    // client. The receiver drops known test names too, but says so here.
    function isTest() {
        try {
            return !!navigator.webdriver
                || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:'
                || /test-upload/i.test(location.pathname)
                || /synthetic/i.test(run && run.client || '');
        } catch (e) { return false; }
    }

    function send(ev) {
        try {
            // Once the tab is going, what it says while it is torn down
            // (a fetch cut off, say) is not news about the run.
            if (!run || run.gone) return;
            ev.v = 1; ev.submissionId = run.id; ev.brand = BRAND; ev.serial = SERIAL; ev.source = 'cloud';
            ev.ts = new Date().toISOString(); ev.at = Math.round(now() - run.t0); ev.seq = run.seq++;
            post(URL_, JSON.stringify(ev));
        } catch (e) { /* never into the run */ }
    }

    // The first line comes up a moment before the run has its id - also on
    // a second press after a failed run - so it is kept and sent once the
    // new run has started.
    var early = null;
    function stage(st, extra) {
        if (!STAGES[st]) return;
        if (!run || run.ended) { early = st; return; }
        run.stage = st;
        var ev = { type: 'stage', stage: st };
        if (extra) for (var k in extra) if (num(extra[k]) !== undefined) ev[k] = num(extra[k]);
        send(ev);
    }

    function end(ev) {
        if (!run || run.ended) return;
        run.ended = true;
        send(ev);
    }

    var handlers = {
        // A new submission. A second press after a failure is a new run.
        run: function (meta, reporter) {
            meta = meta || {};
            run = { id: String(meta.submissionId || ''), seq: 0, t0: now(), reporter: reporter,
                    stage: null, warnings: 0, ended: false, client: cut(meta.clientName, 200) };
            send({
                type: 'started',
                client: { name: cut(meta.clientName, 200), email: cut(meta.email, 254) },
                analysisType: cut(meta.analysisType, 60),
                archiveFolder: cut(meta.archiveFolder, 400),
                page: cut(location.host + location.pathname, 300),
                userAgent: cut(navigator.userAgent, 300)
            });
            if (early) { stage(early); early = null; }
        },
        line: function (text) { if (FROM_LINE[text]) stage(FROM_LINE[text]); },
        stage: function (info) {
            if (!info || !info.stage || info.stage === 'maps-back') return;   // 'maps' carries that one
            stage(info.stage, info.stage === 'maps-sent' ? { addresses: info.addresses || 0 } : null);
        },
        maps: function (donors, seconds, estimate) {
            stage('maps-back', { donors: donors, seconds: seconds, estimateSeconds: estimate });
        },
        diag: function (level, label, detail) {
            if (!run || level !== 'warn') return;
            run.warnings++;
            send({ type: 'warning', label: cut(label, 200), detail: cut(detail, 1000) });
        },
        // handed: the files are on the page. Otherwise the run went to the
        // analytics flow, which on a cloud run means its own build failed.
        // files: what the download panel lists, plus the processed data file.
        // Sizes and kinds only; the names carry the client's name.
        finished: function (how, files, dataFile) {
            var list = [];
            try {
                (files || []).concat(dataFile ? [{ name: ' Data File.xlsx', bytes: dataFile }] : [])
                .slice(0, 8).forEach(function (f) {
                    var b = f && f.bytes, nm = String(f && f.name || '');
                    var n = b ? (b.byteLength != null ? b.byteLength : b.size != null ? b.size : b.length) : 0;
                    list.push({ kind: /\.pptx$/i.test(nm) ? 'deck' : / (?:Prospecting|Money Map)\.xlsx$/.test(nm) ? 'prospecting'
                                    : / Modeling\.xlsx$/.test(nm) ? 'modeling' : / Data File\.xlsx$/.test(nm) ? 'datafile'
                                    : 'map', bytes: num(n) || 0 });
                });
            } catch (e) { list = []; }
            if (run) run.handed = how === 'handed';
            end({ type: 'finished',
                  outcome: how === 'handed' ? (run && run.warnings ? 'ok_with_warnings' : 'ok') : 'fallback',
                  warnings: run ? run.warnings : 0, files: list, report: report() });
        },
        // The client's figures for benchmarking, once per run and only after
        // the files were handed over: the receiver takes a record only for a
        // run it saw end well. rec is mapper.js's benchmarkRecord(): sector,
        // state, fyEndMonth and the year rows. The contract is monitor/EVENTS.md,
        // "Benchmark records". Nothing in it names the client; the receiver
        // knows the run.
        benchmark: function (rec) {
            if (!run || !run.handed || run.benchSent || run.gone || !rec) return;
            run.benchSent = true;
            var body = { v: 1, submissionId: run.id, brand: BRAND, test: isTest(),
                         state: typeof rec.state === 'string' ? rec.state : '',
                         fyEndMonth: rec.fyEndMonth, years: (rec.years || []).slice(-15) };
            if (rec.sector) body.sector = rec.sector;
            post(BENCH_URL, JSON.stringify(body));
        },
        failed: function (label, detail) {
            end({ type: 'failed', label: cut(label, 200), detail: cut(detail, 1000),
                  stage: run && run.stage || '', report: report() });
        }
    };

    function handle(args) {
        try {
            var h = handlers[args && args[0]];
            if (h) h.apply(null, Array.prototype.slice.call(args, 1));
        } catch (e) { /* never into the run */ }
    }

    // A tab closed mid-run. A finished run stays on the page with its files,
    // so leaving it afterwards says nothing.
    try {
        window.addEventListener('pagehide', function () {
            try {
                if (run && !run.ended) { end({ type: 'abandoned', stage: run.stage || '', report: report() }); run.gone = true; }
            } catch (e) {}
        });
    } catch (e) {}

    Q.__runMonitor = true;
    var waiting = Q.splice(0, Q.length);
    Q.push = function () { for (var i = 0; i < arguments.length; i++) handle(arguments[i]); return 0; };
    for (var i = 0; i < waiting.length; i++) handle(waiting[i]);
})();
