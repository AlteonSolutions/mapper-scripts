/*
 * The run monitor portal. Three views, by the address after #:
 *
 *   #/            live runs and recent runs
 *   #/run/<id>    one run: its steps, errors and diagnostics report
 *   #/dashboard   runs over time
 *
 * Everything shown came from a browser on a client's page and nothing
 * authenticated it, so all of it goes into the page as text (textContent,
 * never innerHTML).
 */
(function () {
    'use strict';
    var main = document.getElementById('main'), tip = document.getElementById('tip');
    var timers = [];

    var STAGE = {
        entries: 'Checking the form', datafile: 'Preparing the data file', numbers: 'Working out the numbers',
        prospecting: 'Prospecting workbook', template: 'Fetching the deck template', 'template-done': 'Template in hand',
        'maps-sent': 'Waiting on donor maps', 'maps-back': 'Donor maps back', 'maps-none': 'No donor maps for this run',
        deck: 'Filling the deck', modeling: 'Modeling workbook', fallback: 'Fell back to the analytics flow'
    };
    // The nine steps a run shows as segments, and which one each stage is.
    var STEPS = 9;
    var STEP_OF = { entries: 0, datafile: 1, numbers: 2, prospecting: 3, template: 4, 'template-done': 4,
        'maps-sent': 5, 'maps-back': 6, 'maps-none': 6, deck: 7, modeling: 8, fallback: 8 };
    var STATUS = {
        running: 'Running', ok: 'OK', ok_with_warnings: 'OK, with warnings',
        fallback: 'Fell back', failed: 'Failed', abandoned: 'Abandoned'
    };
    var BRAND = { alford: 'Alford', hf: 'Hey Fundraiser!', sw: 'Schultz & Williams', databasey: 'Databasey' };
    // Shades of the ink in a fixed order, one per brand, so a brand keeps its
    // shade whichever brands are in view, and the blue stays for "live".
    var BRAND_SLOT = { alford: 'var(--s1)', hf: 'var(--s2)', sw: 'var(--s3)', databasey: 'var(--s4)' };
    var BRAND_ORDER = ['alford', 'hf', 'sw', 'databasey'];

    // ---- small helpers ----------------------------------------------------
    function h(tag, attrs) {
        var el = document.createElement(tag);
        for (var k in (attrs || {})) {
            if (k === 'class') el.className = attrs[k];
            else if (k === 'text') el.textContent = attrs[k];
            // Through the CSSOM: the page's CSP refuses style attributes.
            else if (k === 'style') { if (attrs[k]) attrs[k].split(';').forEach(function (d) {
                var i = d.indexOf(':'); if (i > 0) el.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); }); }
            else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
            else if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
        }
        for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
        return el;
    }
    function add(el, c) {
        if (c === null || c === undefined || c === false) return;
        if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
        el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
    }
    var SVG = 'http://www.w3.org/2000/svg';
    function s(tag, attrs) {
        var el = document.createElementNS(SVG, tag);
        for (var k in (attrs || {})) el.setAttribute(k, attrs[k]);
        for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
        return el;
    }
    // "2 min 14 s", for prose and lists.
    function dur(ms) {
        if (ms === null || ms === undefined) return '\u2013';
        var t = Math.round(ms / 1000);
        if (t < 60) return t + ' s';
        var m = Math.floor(t / 60), r = t % 60;
        return m < 60 ? m + ' min ' + (r < 10 ? '0' : '') + r + ' s' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    }
    // "2:14", for the big figures.
    function clock(ms) {
        if (ms === null || ms === undefined) return '\u2013';
        var t = Math.max(0, Math.round(ms / 1000)), hh = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, r = t % 60;
        return (hh ? hh + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (r < 10 ? '0' : '') + r;
    }
    function sameDay(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
    function hm(ms) { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    function dayOf(ms) {
        var y = new Date(); y.setDate(y.getDate() - 1);
        return sameDay(ms, Date.now()) ? 'Today' : sameDay(ms, y) ? 'Yesterday'
            : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    function when(ms) { return dayOf(ms) + ', ' + hm(ms); }
    function brandOf(b) { return BRAND[b] || b || '\u2013'; }
    function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }
    function so(status) { return h('span', { class: 'so c-' + status, text: STATUS[status] || status }); }
    function tag(status) { return h('span', { class: status === 'running' ? 'tag live' : 'tag t-' + status, text: status === 'running' ? 'Live' : STATUS[status] || status }); }
    function get(url) {
        return fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
            if (r.status === 403) throw new Error('This account is not allowed into the run monitor.');
            if (!r.ok) throw new Error('The server answered ' + r.status + '.');
            return r.json();
        });
    }
    function every(ms, fn) { timers.push(setInterval(fn, ms)); }
    function stopTimers() { timers.forEach(clearInterval); timers = []; }
    function showTip(e, nodes) {
        tip.textContent = '';
        add(tip, nodes);
        tip.hidden = false;
        var x = e.clientX, y = e.clientY;
        if (x === undefined) { var b = e.target.getBoundingClientRect(); x = b.left + b.width / 2; y = b.top; }
        var w = tip.offsetWidth, hh = tip.offsetHeight;
        tip.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x + 12)) + 'px';
        tip.style.top = Math.max(8, y - hh - 10) + 'px';
    }
    function hideTip() { tip.hidden = true; }
    function hover(el, fn) {
        el.setAttribute('tabindex', '0');
        el.addEventListener('pointermove', function (e) { showTip(e, fn()); });
        el.addEventListener('focus', function (e) { showTip(e, fn()); });
        el.addEventListener('pointerleave', hideTip);
        el.addEventListener('blur', hideTip);
    }
    function tipRow(color, value, label) {
        return h('div', null, h('span', { class: 'k', style: '--c:' + color }), h('strong', { text: value }), ' ', label);
    }
    // Axis ticks on round values: a step of 1, 2 or 5 times a power of ten
    // (whole numbers only for counts), and a top that is a whole number of steps.
    function axis(v, whole) {
        v = Math.max(v, whole ? 1 : 1e-9);
        var raw = v / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p;
        var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
        if (whole) step = Math.max(1, Math.round(step));
        var max = Math.ceil(v / step) * step;
        return { max: max, step: step, ticks: Math.round(max / step) };
    }
    // A big figure with a ghosted tail: 1:42/2:30, 87%.
    function big(cls, main, tail) { return h('div', { class: 'num ' + (cls || '') }, main, tail ? h('span', { class: 'of', text: tail }) : null); }
    function range(opts, cur, pick) {
        return h('div', { class: 'range', role: 'group' }, opts.map(function (o) {
            return h('button', { type: 'button', class: o[0] === cur ? 'on' : '', 'aria-pressed': o[0] === cur ? 'true' : 'false',
                text: o[1], onclick: function () { pick(o[0]); } });
        }));
    }
    // Nine segments: done, the current one, the rest. A run that stopped
    // shows its status colour on the step it stopped at.
    function segments(cls, done, current, stopColour) {
        var el = h('div', { class: cls, 'aria-hidden': 'true' });
        for (var i = 0; i < STEPS; i++) {
            el.appendChild(h('i', i < done ? { class: 'd' } : i === current && stopColour ? { class: 'x', style: '--c:' + stopColour }
                : i === current ? { class: 'c' } : null));
        }
        return el;
    }
    var STOP_COLOUR = { failed: 'var(--fail)', fallback: 'var(--fall)', abandoned: 'var(--gone)' };

    // ---- theme --------------------------------------------------------------
    var modeBtn = document.getElementById('mode');
    function theme() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
    function labelMode() { modeBtn.setAttribute('aria-label', theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); modeBtn.title = modeBtn.getAttribute('aria-label'); }
    modeBtn.addEventListener('click', function () {
        var t = theme() === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', t);
        try { localStorage.setItem('theme', t); } catch (e) { /* private mode: this visit only */ }
        labelMode();
    });
    // Until a choice is made here, follow the system as it changes.
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
        var kept = null; try { kept = localStorage.getItem('theme'); } catch (x) { /* none */ }
        if (!kept) { document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light'); labelMode(); }
    });
    labelMode();

    // ---- views --------------------------------------------------------------
    var viewGen = 0;
    function current(gen) { return gen === viewGen; }
    function route() {
        stopTimers(); hideTip(); viewGen++;
        var hash = location.hash || '#/';
        var m = /^#\/run\/(\d{13}-[a-z0-9]{1,12})$/.exec(hash);
        document.querySelectorAll('[data-nav]').forEach(function (a) {
            a.classList.toggle('on', a.getAttribute('data-nav') === (hash.indexOf('#/dashboard') === 0 ? 'dashboard'
                : hash.indexOf('#/benchmarks') === 0 ? 'benchmarks' : 'runs'));
        });
        window.scrollTo(0, 0);
        if (m) return runView(m[1]);
        if (hash.indexOf('#/dashboard') === 0) return dashboardView();
        if (hash.indexOf('#/benchmarks') === 0) return benchmarksView();
        return runsView();
    }

    function fail(err) {
        main.classList.remove('loading');
        main.textContent = '';
        add(main, h('div', { class: 'banner f' }, h('b', { text: '!' }), h('span', { text: err.message || String(err) })));
    }

    // Clocks that count up between polls. Each ticking element carries the
    // moment its run started, on the server's clock.
    function tickClocks(serverNow) {
        var at = Date.now();
        function tick() {
            var n = serverNow + (Date.now() - at);
            main.querySelectorAll('[data-start]').forEach(function (el) { el.firstChild.nodeValue = clock(n - Number(el.getAttribute('data-start'))); });
        }
        every(1000, tick);
    }

    var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    var summary = null, summaryAt = 0;   // the last 30 days, for the typical run and the rate
    function summary30() {
        if (summary && Date.now() - summaryAt < 60000) return Promise.resolve(summary);
        return get('/api/dashboard?days=30&tz=' + encodeURIComponent(tz)).then(function (d) { summary = d; summaryAt = Date.now(); return d; }, function () { return summary; });
    }

    var runsDays = 7;
    function runsView() {
        var gen = viewGen;
        function again(now) { if (!current(gen)) return; stopTimers(); every(5000, load); if (now) tickClocks(now); }
        function load(first) {
            if (first !== true) main.classList.add('loading');
            Promise.all([get('/api/live'), get('/api/runs?days=' + runsDays), summary30()]).then(function (r) {
                if (!current(gen)) return;
                main.classList.remove('loading');
                var live = r[0].runs, now = r[0].now, d30 = r[2];
                var typical = d30 && d30.durations && d30.durations.medianMs;
                var recent = r[1].runs.filter(function (x) { return x.status !== 'running'; });
                var today = recent.filter(function (x) { return sameDay(x.startedAt, now); });
                var handed = today.filter(function (x) { return x.status === 'ok' || x.status === 'ok_with_warnings'; }).length;
                var warned = today.filter(function (x) { return x.status === 'ok_with_warnings'; }).length;
                var missed = today.length - handed;
                var scrollY = window.scrollY;
                main.textContent = '';

                add(main, h('h1', { text: live.length ? live.length + ' running now.' : 'Nothing running.' }));
                add(main, h('div', { class: 'lede', text: !today.length ? 'No run has finished today yet.'
                    : today.length + ' finished today' + (missed ? ', ' + missed + ' didn\u2019t make it.' : ', every one handed over.') }));

                if (live.length) add(main, h('div', { class: 'lives' }, live.map(function (x) {
                    var at = STEP_OF[x.stage] === undefined ? 0 : STEP_OF[x.stage];
                    var left = typical ? typical - (now - x.startedAt) : null;
                    return h('a', { class: 'lv', href: '#/run/' + x.submissionId },
                        h('div', { class: 'hd' }, h('span', { class: 'tag live', text: 'Live' }), brandOf(x.brand)),
                        h('div', { class: 'who', text: x.clientName || '(no name yet)' }),
                        h('div', { class: 'sub', text: (STAGE[x.stage] || 'Starting') + ', step ' + (at + 1) + ' of ' + STEPS }),
                        h('div', { class: 'num' }, h('span', { 'data-start': x.startedAt, text: clock(now - x.startedAt) }), typical ? h('span', { class: 'of', text: '/' + clock(typical) }) : null),
                        segments('seg', at, at),
                        h('div', { class: 'ft' }, h('span', { text: 'Last heard ' + dur(Math.max(0, now - x.lastEventAt)) + ' ago' }),
                            h('span', { text: left === null ? '' : left > 0 ? 'typical run ends in about ' + dur(left) : 'past a typical run' })));
                })));
                else add(main, h('div', { class: 'quiet' }, 'When a client submits, their run appears here and you can follow it step by step.'));

                add(main, h('div', { class: 'today' },
                    h('div', null, h('span', { class: 'num', text: String(handed) }), 'handed over today'),
                    h('div', null, h('span', { class: 'num', text: String(warned) }), 'with warnings'),
                    h('div', null, h('span', { class: 'num' + (missed ? ' bad' : ''), text: String(missed) }), 'didn\u2019t finish'),
                    d30 && d30.totals.successRate !== null ? h('div', { class: 'right' }, h('span', { class: 'num', text: Math.round(d30.totals.successRate * 100) + '%' }), 'handed over, last 30 days') : null));

                add(main, h('div', { class: 'listhead' }, h('h2', { text: 'Recent runs' }),
                    range([[1, '24 hours'], [7, '7 days'], [30, '30 days'], [90, '90 days']], runsDays, function (v) { runsDays = v; load(); })));
                if (!recent.length) add(main, h('div', { class: 'empty', text: 'No finished runs in this window.' }));
                else add(main, h('div', { class: 'list' }, recent.map(runRow)));
                window.scrollTo(0, scrollY);
                again(now);
            }, function (e) { if (current(gen)) { fail(e); again(); } });
        }
        load(true);
    }
    function runRow(x) {
        var good = x.status === 'ok' || x.status === 'ok_with_warnings';
        var at = STEP_OF[x.endStage] === undefined ? 0 : STEP_OF[x.endStage];
        var note = x.strippedAt ? 'Past the retention period' : x.status === 'failed' ? (x.errorLabel || 'Failed') + (x.endStage ? ' at ' + (STAGE[x.endStage] || x.endStage).toLowerCase() : '')
            : x.status === 'fallback' ? 'Sent to the analytics flow' : x.status === 'abandoned' ? 'Stopped at ' + (STAGE[x.endStage] || x.endStage || 'the start').toLowerCase()
            : x.warnings ? x.warnings + ' warning' + (x.warnings === 1 ? '' : 's') : '';
        return h('a', { class: 'r', href: '#/run/' + x.submissionId },
            h('span', { class: 't' }, hm(x.startedAt), h('small', { text: dayOf(x.startedAt) })),
            h('span', { class: 'c' }, h('b', { text: x.strippedAt ? '(client removed)' : x.clientName || '(no name)' }), note ? h('small', { text: note }) : null),
            h('span', { class: 'sub br', text: brandOf(x.brand) }),
            h('span', { class: 'mb' }, good ? segments('ms', STEPS, -1) : segments('ms', at, at, STOP_COLOUR[x.status])),
            h('span', null, so(x.status)),
            h('span', { class: 'd', text: dur(x.durationMs) }));
    }

    function runView(id) {
        var gen = viewGen;
        function load() {
            get('/api/runs/' + id).then(function (r) {
                if (!current(gen)) return;
                var run = r.run, evs = r.events, open = main.querySelector('details[open]'), live = run.status === 'running';
                var took = live ? r.now - run.startedAt : run.durationMs;
                main.textContent = '';
                add(main, h('a', { class: 'back', href: '#/', text: '\u2190 Runs' }));
                add(main, h('div', { class: 'runhead' },
                    h('div', null, h('div', { class: 'meta' }, tag(run.status), h('span', { text: brandOf(run.brand) + ', ' + when(run.startedAt) })),
                        h('h1', { text: run.strippedAt ? '(client removed)' : run.clientName || '(no name)' })),
                    h('div', { class: 'num' }, live ? h('span', { 'data-start': run.startedAt, text: clock(took) }) : clock(took))));

                if (run.strippedAt) {
                    add(main, h('div', { class: 'banner n', text: 'This run is past the retention period, so whose it was, its steps and its diagnostics report have been removed. Its figures still count on the dashboard.' }));
                }
                if (!run.strippedAt && evs.length) add(main, track(run, evs, r.now));

                var failed = evs.filter(function (e) { return e.type === 'failed'; });
                var warns = evs.filter(function (e) { return e.type === 'warning'; });
                failed.forEach(function (e) { add(main, h('div', { class: 'banner f' }, h('b', { text: '\u2715' }), h('span', null, h('b', { text: e.label + '. ' }), e.detail || '', e.stage ? ' (at ' + (STAGE[e.stage] || e.stage).toLowerCase() + ')' : ''))); });
                warns.forEach(function (e) { add(main, h('div', { class: 'banner w' }, h('b', { text: '!' }), h('span', null, h('b', { text: e.label + '. ' }), e.detail || ''))); });
                if (run.abandonedBy) add(main, h('div', { class: 'banner n', text: run.abandonedBy === 'timeout' ? 'Nothing was heard from the page for a while, so its tab is taken to be gone.' : 'The tab was closed mid-run.' }));

                var side = [];
                if (run.mapsSeconds !== null && run.mapsSeconds !== undefined) {
                    var diff = run.mapsEstimate ? Math.round(run.mapsEstimate - run.mapsSeconds) : null;
                    side.push(h('div', { class: 'box' }, h('h3', { text: 'Donor maps' }),
                        big('', Math.round(run.mapsSeconds) + ' s', run.mapsEstimate ? '/' + Math.round(run.mapsEstimate) : ''),
                        h('div', { class: 'sub', style: 'margin-top:10px', text: 'for ' + Number(run.mapsDonors).toLocaleString() + ' donors' + (diff === null ? '' : diff >= 0 ? ', ' + diff + ' s faster than the estimate' : ', ' + (-diff) + ' s slower than the estimate') })));
                }
                var folder = run.archiveFolder;
                side.push(h('div', { class: 'box' }, h('h3', { text: 'Run' }), h('dl', { class: 'kv' },
                    h('dt', { text: 'Outcome' }), h('dd', null, so(run.status)),
                    h('dt', { text: 'Stage' }), h('dd', { text: STAGE[run.endStage || run.stage] || run.endStage || run.stage || '\u2013' }),
                    h('dt', { text: 'Contact' }), h('dd', { text: run.clientEmail || '\u2013' }),
                    h('dt', { text: 'Archive folder' }), h('dd', null, h('span', { class: 'mono', text: folder || '\u2013' }),
                        folder ? h('button', { class: 'copy', type: 'button', onclick: function () {
                            var b = this; navigator.clipboard.writeText(folder).then(function () { b.textContent = 'Copied'; });
                        }, text: 'Copy' }) : null),
                    h('dt', { text: 'Build' }), h('dd', { class: 'mono', text: run.serial || '\u2013' }),
                    h('dt', { text: 'Submission' }), h('dd', { class: 'mono', text: run.submissionId }),
                    h('dt', { text: 'Page' }), h('dd', { class: 'mono', text: run.page || '\u2013' }),
                    h('dt', { text: 'Browser' }), h('dd', { class: 'sub', text: run.userAgent || '\u2013' }))));
                var files = filesOf(run);
                if (files.length) side.push(h('div', { class: 'box' }, h('h3', { text: 'Files handed over' }), h('div', { class: 'files' }, files.map(function (f) {
                    return h('div', null, cap(f.kind), h('span', { text: (f.bytes / 1048576).toFixed(1) + ' MB' }));
                }))));

                var stepsCol = run.strippedAt ? h('div', null, h('h2', { text: 'Every step' }), h('div', { class: 'empty', text: 'Removed with the client.' }))
                    : h('div', null, h('h2', { text: 'Every step' }), stepList(evs));
                add(main, h('div', { class: 'cols' }, stepsCol, h('div', null, side)));

                var rep = evs.filter(function (e) { return e.report; }).pop();
                if (!run.strippedAt) add(main, h('div', { class: 'section' }, h('h2', { text: 'Diagnostics report' }),
                    rep ? h('details', { open: open || run.status === 'failed' ? 'open' : null }, h('summary', { text: 'The MapperDiag report the run ended with' }), h('pre', { text: rep.report }))
                        : h('div', { class: 'empty', text: live ? 'Comes with the run\u2019s last event.' : 'None was sent.' })));
                stopTimers();
                if (live) { every(4000, load); tickClocks(r.now); }
            }, function (e) { if (current(gen)) { fail(e); stopTimers(); every(4000, load); } });
        }
        load();
    }
    function filesOf(run) { try { return JSON.parse(run.files || '[]'); } catch (e) { return []; } }
    function eventLabel(e) {
        return e.type === 'stage' ? (STAGE[e.stage] || e.stage) : e.type === 'started' ? 'Submitted' : e.type === 'warning' ? e.label
            : e.type === 'finished' ? (e.outcome === 'fallback' ? 'Finished by the analytics flow' : e.outcome === 'ok_with_warnings' ? 'Files handed over, with warnings' : 'Files handed over')
            : e.type === 'failed' ? 'Failed: ' + e.label : 'Tab closed';
    }
    function eventDetail(e) {
        return e.type === 'warning' || e.type === 'failed' ? e.detail
            : e.stage === 'maps-sent' && e.addresses ? Number(e.addresses).toLocaleString() + ' addresses'
            : e.stage === 'maps-back' && e.seconds !== undefined ? e.seconds + ' s, estimate ' + Math.round(e.estimateSeconds) + ' s' : '';
    }
    // How long each step lasted: until the next event that is not a warning.
    function spans(evs, now, run) {
        var out = [];
        evs.forEach(function (e, i) {
            if (e.type !== 'stage' && e.type !== 'started') return;
            var next = null, warned = false;
            for (var j = i + 1; j < evs.length; j++) { if (evs[j].type === 'warning') { warned = true; continue; } next = evs[j]; break; }
            var end = next ? next.at : run.status === 'running' ? now - run.startedAt : null;
            if (end === null) return;
            out.push({ e: e, ms: Math.max(0, end - e.at), warned: warned, next: next, open: !next });
        });
        return out;
    }
    function track(run, evs, now) {
        var sp = spans(evs, now, run), tot = sp.reduce(function (a, x) { return a + x.ms; }, 0) || 1;
        var el = h('div', { class: 'track', role: 'img', 'aria-label': 'Each step of the run, sized by how long it took' });
        sp.forEach(function (x) {
            var share = x.ms / tot, sec = Math.round(x.ms / 1000), bigOne = share > 0.12;
            var ended = x.next && (x.next.type === 'failed' ? 'f' : x.next.type === 'abandoned' ? 'g' : '');
            var cls = x.open ? 'lv2' : ended ? ended : x.warned ? 'w' : bigOne ? '' : 'sm';
            var seg = h('div', { class: cls, style: 'flex:' + Math.max(x.ms, 1) },
                bigOne || x.open ? [h('b', { text: sec + ' s' }), x.open ? 'Now: ' + eventLabel(x.e) : eventLabel(x.e)] : share > 0.03 ? h('b', { text: String(sec) }) : null);
            hover(seg, function () { return [h('b', { text: dur(x.ms) }), h('div', { text: eventLabel(x.e) })]; });
            el.appendChild(seg);
        });
        return h('div', null, el, h('div', { class: 'sub tracknote', text: 'Each block is a step, sized by its seconds.' }));
    }
    function stepList(evs) {
        return h('div', { class: 'steps' }, evs.map(function (e, i) {
            var next = null;
            if (e.type === 'stage' || e.type === 'started') for (var j = i + 1; j < evs.length; j++) if (evs[j].type !== 'warning') { next = evs[j]; break; }
            var det = eventDetail(e), cls = e.type === 'warning' ? ' w' : e.type === 'failed' ? ' f' : '';
            return h('div', { class: 's' + cls }, h('span', { class: 'at', text: clock(e.at) }),
                h('span', { class: 'l' }, eventLabel(e), det ? h('small', { text: det }) : null),
                h('span', { class: 'k', text: next ? dur(next.at - e.at) : '' }));
        }));
    }

    // ---- dashboard -----------------------------------------------------------
    var dashDays = 30;
    function dashboardView() {
        var gen = viewGen;
        main.classList.add('loading');
        get('/api/dashboard?days=' + dashDays + '&tz=' + encodeURIComponent(tz)).then(function (d) {
            if (!current(gen)) return;
            main.classList.remove('loading');
            main.textContent = '';
            var t = d.totals, rate = t.successRate === null ? null : Math.round(t.successRate * 100);
            var span = dashDays === 'all' ? 'all time' : dashDays === 365 ? 'the last year' : 'the last ' + dashDays + ' days';
            var slow = d.durations.slowest[0];
            add(main, h('div', { class: 'headrow' }, h('h1', { text: 'Dashboard' }),
                range([[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '1 year'], ['all', 'All time']], dashDays, function (v) { dashDays = v; viewGen++; dashboardView(); })));
            add(main, h('div', { class: 'hero' },
                h('div', null, rate === null ? big('big', '\u2013') : big('big', String(rate), '%'),
                    h('div', { class: 'cap', text: 'of runs handed over their files' }),
                    h('div', { class: 'sub', text: t.ended ? (t.ok + t.okWithWarnings) + ' of ' + t.ended + ' finished runs in ' + span + ', ' + t.okWithWarnings + ' of them with warnings' : 'No finished runs in ' + span + '.' })),
                h('div', { class: 'figs' },
                    fig(String(t.runs), 'runs', t.running ? t.running + ' running now' : 'in ' + span),
                    fig(clock(d.durations.medianMs), 'typical run', 'median of ' + d.durations.count + ' successful runs'),
                    fig(String(t.failed + t.abandoned + t.fallback), 'didn\u2019t finish', t.failed + ' failed, ' + t.fallback + ' fell back, ' + t.abandoned + ' abandoned', t.failed + t.abandoned + t.fallback > 0),
                    fig(clock(d.durations.maxMs), 'slowest', slow ? (slow.stripped ? '(client removed)' : slow.clientName || '\u2013') + ', ' + dayOf(slow.startedAt) : ''))));
            add(main, h('div', { class: 'card' }, h('h2', { text: 'Runs per ' + (d.bucket === 'month' ? 'month' : 'day') }), perDayChart(d)));
            add(main, h('div', { class: 'two' },
                h('div', { class: 'card' }, h('h2', { text: 'Where runs stopped' }), failuresChart(d.failuresByStage)),
                h('div', { class: 'card' }, h('h2', { text: 'Donor maps against the estimate' }), mapsChart(d))));
            add(main, h('div', { class: 'section' }, h('h2', { text: 'Slowest successful runs' }), d.durations.slowest.length ? h('div', { class: 'list' }, d.durations.slowest.map(function (x) {
                return h('a', { class: 'r', href: '#/run/' + x.submissionId },
                    h('span', { class: 't' }, hm(x.startedAt), h('small', { text: dayOf(x.startedAt) })),
                    h('span', { class: 'c' }, h('b', { text: x.stripped ? '(client removed)' : x.clientName || '\u2013' })),
                    h('span', { class: 'sub br', text: brandOf(x.brand) }), h('span', { class: 'mb' }), h('span'),
                    h('span', { class: 'd', text: dur(x.durationMs) }));
            })) : h('div', { class: 'empty', text: 'No successful runs in this range.' })));
        }, fail);
    }
    // ---- benchmarks ------------------------------------------------------------
    var SECTOR = { arts_culture: 'Arts and culture', education: 'Education', healthcare: 'Healthcare', human_services: 'Human services',
        environmental: 'Environmental', religion: 'Religion', associations: 'Associations', family_foundation: 'Family foundations' };
    var SIZE = { under_250k: 'Under $250K', '250k_1m': '$250K\u2013$1M', '1m_5m': '$1\u2013$5M', '5m_25m': '$5\u2013$25M', '25m_plus': '$25M and up' };
    var SIZE_ORDER = ['under_250k', '250k_1m', '1m_5m', '5m_25m', '25m_plus'];
    function money(v) {
        if (v === null || v === undefined) return '\u2013';
        return v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'K' : '$' + Math.round(v);
    }
    // Ten cells toward the minimum group: filled, then empty.
    function goal(n, min) {
        var el = h('div', { class: 'goal', role: 'img', 'aria-label': n + ' of ' + min + ' needed' });
        for (var i = 0; i < min; i++) el.appendChild(h('i', i < n ? { class: n >= min ? 'd full' : 'd' } : null));
        return el;
    }
    var benchBrand = '';
    var LEVEL = { brand: 'All clients', sector: 'Sector', sector_size: 'Sector and size', sector_size_region: 'Sector, size and region' };
    var REGION_NAME = { northeast: 'Northeast', midwest: 'Midwest', south: 'South', west: 'West' };
    function benchmarksView() {
        var gen = viewGen;
        main.classList.add('loading');
        get('/api/benchmarks' + (benchBrand ? '?brand=' + encodeURIComponent(benchBrand) : '')).then(function (b) {
            if (!current(gen)) return;
            main.classList.remove('loading');
            main.textContent = '';
            var min = b.minGroup, ready = b.sectors.filter(function (x) { return x.orgs >= min; }).length;
            var bn = function (k) { return BRAND[k] || k; };
            add(main, h('div', { class: 'headrow' }, h('h1', { text: 'Benchmarks' }),
                h('a', { class: 'btn', href: '/api/benchmarks.csv' + (benchBrand ? '?brand=' + encodeURIComponent(benchBrand) : ''), download: '' },
                    benchBrand ? 'Download ' + bn(benchBrand) + ' CSV' : 'Download CSV')));
            if (b.brands.length) add(main, h('div', { class: 'section brandpick' }, range([['', 'All brands']].concat(b.brands.map(function (k) { return [k, bn(k)]; })),
                benchBrand, function (k) { benchBrand = k; benchmarksView(); })));
            add(main, h('div', { class: 'lede', text: b.orgs.length
                ? 'Top-level figures from every cloud run, with no name, email or run attached. Each brand is compared only with its own clients: a peer group shows in a deck once ' + min + ' of that brand\u2019s organisations are in it.'
                : 'No records yet. They arrive once a cloud run sends one, after its files are handed over.' }));
            add(main, h('div', { class: 'figs four section' },
                fig(String(b.orgs.length), 'organisations', b.yearRows + ' fiscal years between them'),
                fig(String(ready), 'sectors ready', ready ? 'brand and sector, with ' + min + ' or more' : 'none has ' + min + ' yet'),
                fig(String(b.published.groups), 'peer groups published', b.published.generated ? 'every year, as of ' + b.published.generated : 'nothing published yet'),
                fig(String(b.staged), 'waiting', b.staged ? 'move in within a day of arriving' : 'nothing waiting')));
            add(main, h('div', { class: 'section' }, h('h2', { text: 'How close each sector is' }),
                b.sectors.length ? h('div', { class: 'list goals' }, b.sectors.map(function (x) {
                    return h('div', { class: 'r g' },
                        h('span', { class: 'c' }, h('b', { text: bn(x.brand) + ' \u00b7 ' + (SECTOR[x.sector] || x.sector) }),
                            h('small', { text: SIZE_ORDER.filter(function (k) { return x.sizes[k]; }).map(function (k) { return SIZE[k] + ' ' + x.sizes[k]; }).join(' \u00b7 ') || ' ' })),
                        goal(Math.min(x.orgs, min), min),
                        h('span', { class: 'd', text: x.orgs >= min ? x.orgs + ', ready' : x.orgs + ' of ' + min }));
                })) : h('div', { class: 'empty', text: 'No sector has an organisation yet.' })));
            var lg = b.published.latest || [];
            add(main, h('div', { class: 'section' }, h('h2', { text: 'Peer groups, latest year' }),
                lg.length ? h('div', { class: 'list pgroups' }, lg.map(function (g) {
                    var what = [g.sector ? SECTOR[g.sector] || g.sector : 'All ' + bn(g.brand) + ' clients', g.size ? SIZE[g.size] : '', g.region ? REGION_NAME[g.region] || g.region : '']
                        .filter(Boolean).join(', ');
                    return h('div', { class: 'r' }, h('span', { class: 'c' }, h('b', { text: what }), h('small', { text: bn(g.brand) + ' \u00b7 ' + LEVEL[g.level] + ' \u00b7 FY' + g.fy })),
                        h('span', { class: 'sub', text: g.figures + ' figures' }), h('span', { class: 'd', text: g.orgs + ' orgs' }));
                })) : h('div', { class: 'empty', text: 'None yet: no brand has ' + min + ' organisations in a group.' })));
            add(main, h('div', { class: 'section' }, h('h2', { text: 'Organisations' }),
                b.orgs.length ? h('div', { class: 'list orgs' }, [h('div', { class: 'r hd' }, ['Key', 'Sector', 'Where', 'Latest year', 'Raised', 'Donors', 'Retention'].map(function (t) { return h('span', { text: t }); }))]
                    .concat(b.orgs.map(function (o) {
                        return h('div', { class: 'r' }, h('span', { class: 'mono', text: o.key }),
                            h('span', { class: 'c' }, h('b', { text: SECTOR[o.sector] || o.sector }), h('small', { text: (BRAND[o.brand] || o.brand) + (o.size ? ', ' + SIZE[o.size] : '') })),
                            h('span', { class: 'sub', text: o.state || '\u2013' }),
                            h('span', { text: o.latestFy ? 'FY' + o.latestFy + ' (' + o.years + ' yr' + (o.years === 1 ? '' : 's') + ')' : '\u2013' }),
                            h('span', { class: 'd', text: money(o.revenue) }),
                            h('span', { class: 'd', text: o.donors === null ? '\u2013' : Number(o.donors).toLocaleString() }),
                            h('span', { class: 'd', text: o.retentionRate === null ? '\u2013' : Math.round(o.retentionRate * 100) + '%' }));
                    }))) : h('div', { class: 'empty', text: 'None yet.' })));
        }, function (e) { if (current(gen)) fail(e); });
    }

    function fig(v, l, d, bad) {
        return h('div', { class: 'fig' }, h('div', { class: 'num' + (bad ? ' bad' : ''), text: v }), h('div', { class: 'l', text: l }), d ? h('div', { class: 'd', text: d }) : null);
    }

    function legend(items) {
        return h('div', { class: 'legend' }, items.map(function (it) {
            return h('span', null, h('i', { class: it.line ? 'ln' : '', style: it.line ? '' : '--c:' + it.color }), it.label);
        }));
    }
    function tableView(head, rows) {
        return h('details', { class: 'tbl' }, h('summary', { text: 'Show as a table' }), h('table', null,
            h('thead', null, h('tr', null, head.map(function (x, i) { return h('th', { class: i ? 'num' : '', text: x }); }))),
            h('tbody', null, rows.map(function (r) { return h('tr', null, r.map(function (x, i) { return h('td', { class: i ? 'num' : '', text: String(x) }); })); }))));
    }

    // A day key (YYYY-MM-DD) as MM-DD, a month key (YYYY-MM) as "Nov 25".
    function keyLabel(k) {
        return k.length === 7
            ? new Date(k + '-01T00:00:00Z').toLocaleString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
            : k.slice(5);
    }

    // Stacked columns: one per day (or month), a segment per brand, 2px surface gaps.
    function perDayChart(d) {
        var brands = BRAND_ORDER.filter(function (b) { return d.brands.indexOf(b) >= 0; });
        if (!brands.length) return h('div', { class: 'empty', text: 'No runs in this range.' });
        var days = d.perDay, W = 1100, H = 260, L = 34, B = 24, T = 8;
        var tot = days.map(function (x) { return brands.reduce(function (a, b) { return a + (x.byBrand[b] || 0); }, 0); });
        var ax = axis(Math.max.apply(null, tot.concat([1])), true), max = ax.max, ticks = ax.ticks;
        var band = (W - L) / days.length, bw = Math.min(24, band * 0.7);
        var y = function (v) { return H - B - (v / max) * (H - B - T); };
        var svg = s('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Runs per day by brand' });
        for (var i = 0; i <= ticks; i++) {
            var v = max * i / ticks;
            svg.appendChild(s('line', { class: i ? 'gridl' : 'base', x1: L, x2: W, y1: y(v), y2: y(v) }));
            var tx = s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }); tx.textContent = String(Math.round(v)); svg.appendChild(tx);
        }
        var every = Math.ceil(days.length / 12);
        days.forEach(function (x, i) {
            var cx = L + band * i + band / 2, base = 0, segs = brands.filter(function (b) { return x.byBrand[b]; });
            segs.forEach(function (b, k) {
                var n = x.byBrand[b], y0 = y(base), y1 = y(base + n) + (k < segs.length - 1 ? 0 : 0);
                var top = k === segs.length - 1, hgt = Math.max(1, y0 - y1 - (k ? 2 : 0));
                var yTop = y1, r = top ? Math.min(4, hgt / 2, bw / 2) : 0;
                var p = top
                    ? 'M' + (cx - bw / 2) + ',' + (yTop + hgt) + 'V' + (yTop + r) + 'Q' + (cx - bw / 2) + ',' + yTop + ' ' + (cx - bw / 2 + r) + ',' + yTop
                      + 'H' + (cx + bw / 2 - r) + 'Q' + (cx + bw / 2) + ',' + yTop + ' ' + (cx + bw / 2) + ',' + (yTop + r) + 'V' + (yTop + hgt) + 'Z'
                    : 'M' + (cx - bw / 2) + ',' + yTop + 'h' + bw + 'v' + hgt + 'h' + (-bw) + 'Z';
                var seg = s('path', { d: p, fill: BRAND_SLOT[b], class: 'mark' });
                hover(seg, function () { return [h('div', { text: x.day }), brands.map(function (bb) { return x.byBrand[bb] ? tipRow(BRAND_SLOT[bb], x.byBrand[bb], BRAND[bb]) : null; })]; });
                svg.appendChild(seg);
                base += n;
            });
            if (i % every === 0) { var t = s('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }); t.textContent = keyLabel(x.day); svg.appendChild(t); }
        });
        return h('div', null, brands.length > 1 ? legend(brands.map(function (b) { return { color: BRAND_SLOT[b], label: BRAND[b] }; })) : null, svg,
            tableView([d.bucket === 'month' ? 'Month' : 'Day'].concat(brands.map(function (b) { return BRAND[b]; })), days.map(function (x) { return [x.day].concat(brands.map(function (b) { return x.byBrand[b] || 0; })); })));
    }

    // Horizontal stacked bars: a row per stage, split by how the run ended.
    function failuresChart(rows) {
        if (!rows.length) return h('div', { class: 'empty', text: 'Every run in this range finished.' });
        var KINDS = [['failed', 'var(--fail)', 'Failed'], ['fallback', 'var(--fall)', 'Fell back'], ['abandoned', 'var(--gone)', 'Abandoned']];
        var W = 520, rowH = 30, L = 190, H = rows.length * rowH + 22;
        var max = axis(Math.max.apply(null, rows.map(function (r) { return r.failed + r.fallback + r.abandoned; })), true).max;
        var x = function (v) { return L + (v / max) * (W - L - 30); };
        var svg = s('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Runs that did not finish, by the stage they stopped at' });
        svg.appendChild(s('line', { class: 'base', x1: L, x2: L, y1: 0, y2: H - 22 }));
        rows.forEach(function (r, i) {
            var yy = i * rowH + 8, at = 0, total = r.failed + r.fallback + r.abandoned;
            var lab = s('text', { x: L - 8, y: yy + 11, 'text-anchor': 'end' }); lab.textContent = STAGE[r.stage] || r.stage; svg.appendChild(lab);
            var segs = KINDS.filter(function (k) { return r[k[0]]; });
            segs.forEach(function (k, j) {
                var x0 = x(at) + (j ? 2 : 0), x1 = x(at + r[k[0]]), last = j === segs.length - 1, wdt = Math.max(1, x1 - x0), rr = last ? Math.min(4, wdt / 2) : 0;
                var p = 'M' + x0 + ',' + yy + 'H' + (x0 + wdt - rr) + 'Q' + (x0 + wdt) + ',' + yy + ' ' + (x0 + wdt) + ',' + (yy + rr)
                    + 'V' + (yy + 16 - rr) + 'Q' + (x0 + wdt) + ',' + (yy + 16) + ' ' + (x0 + wdt - rr) + ',' + (yy + 16) + 'H' + x0 + 'Z';
                var seg = s('path', { d: p, fill: k[1], class: 'mark' });
                hover(seg, function () { return [h('div', { text: STAGE[r.stage] || r.stage }), KINDS.map(function (kk) { return r[kk[0]] ? tipRow(kk[1], r[kk[0]], kk[2]) : null; })]; });
                svg.appendChild(seg);
                at += r[k[0]];
            });
            var v = s('text', { x: x(total) + 6, y: yy + 12 }); v.textContent = String(total); svg.appendChild(v);
        });
        return h('div', null, legend(KINDS.map(function (k) { return { color: k[1], label: k[2] }; })), svg,
            tableView(['Stage', 'Failed', 'Fell back', 'Abandoned'], rows.map(function (r) { return [STAGE[r.stage] || r.stage, r.failed, r.fallback, r.abandoned]; })));
    }

    // Scatter: estimate across, actual up, the line where they agree.
    function mapsChart(d) {
        var pts = d.maps.filter(function (m) { return m.estimate !== null && m.seconds !== null; });
        if (!pts.length) return h('div', { class: 'empty', text: 'No run in this range made donor maps.' });
        var brands = BRAND_ORDER.filter(function (b) { return pts.some(function (p) { return p.brand === b; }); });
        var W = 520, H = 300, L = 44, B = 34, T = 8, R = 10;
        var ax = axis(Math.max.apply(null, pts.map(function (p) { return Math.max(p.seconds, p.estimate); }))), max = ax.max;
        var sx = function (v) { return L + v / max * (W - L - R); }, sy = function (v) { return H - B - v / max * (H - B - T); };
        var svg = s('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Donor map time, actual against estimate' });
        for (var i = 0; i <= ax.ticks; i++) {
            var v = ax.step * i;
            svg.appendChild(s('line', { class: i ? 'gridl' : 'base', x1: L, x2: W - R, y1: sy(v), y2: sy(v) }));
            var ty = s('text', { x: L - 6, y: sy(v) + 4, 'text-anchor': 'end' }); ty.textContent = Math.round(v) + ' s'; svg.appendChild(ty);
            var tx = s('text', { x: sx(v), y: H - B + 16, 'text-anchor': 'middle' }); tx.textContent = Math.round(v) + ' s'; svg.appendChild(tx);
        }
        var xl = s('text', { x: (L + W) / 2, y: H - 2, 'text-anchor': 'middle' }); xl.textContent = 'Estimate shown to the client'; svg.appendChild(xl);
        svg.appendChild(s('line', { class: 'ref', x1: sx(0), y1: sy(0), x2: sx(max), y2: sy(max) }));
        var rl = s('text', { x: sx(max * 0.8) + 8, y: sy(max * 0.8) + 4, 'text-anchor': 'start' }); rl.textContent = 'actual = estimate'; svg.appendChild(rl);
        pts.forEach(function (p) {
            var g = s('g', { class: 'mark' });
            g.appendChild(s('circle', { cx: sx(p.estimate), cy: sy(p.seconds), r: 12, fill: 'transparent' }));
            g.appendChild(s('circle', { class: 'dot', cx: sx(p.estimate), cy: sy(p.seconds), r: 5, fill: BRAND_SLOT[p.brand] }));
            hover(g, function () { return [h('b', { text: Math.round(p.seconds) + ' s actual' }), h('div', { text: Math.round(p.estimate) + ' s estimated, ' + p.donors + ' donors' }), h('div', { text: BRAND[p.brand] })]; });
            g.addEventListener('click', function () { location.hash = '#/run/' + p.submissionId; });
            svg.appendChild(g);
        });
        var items = brands.length > 1 ? brands.map(function (b) { return { color: BRAND_SLOT[b], label: BRAND[b] }; }) : [];
        items.push({ line: true, label: 'Where actual equals the estimate; above it, slower than promised' });
        return h('div', null, legend(items), svg,
            tableView(['Brand', 'Donors', 'Estimate (s)', 'Actual (s)'], pts.map(function (p) { return [BRAND[p.brand], p.donors, Math.round(p.estimate), Math.round(p.seconds)]; })));
    }


    get('/api/me').then(function (r) {
        var who = document.getElementById('who'), u = r.user || '';
        who.textContent = '';
        if (u) add(who, [h('span', { text: u }), h('i', { 'aria-hidden': 'true', text: u.charAt(0).toUpperCase() })]);
    }, function () {});
    window.addEventListener('hashchange', route);
    route();
})();
