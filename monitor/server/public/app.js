/*
 * The run monitor portal. Three views, by the address after #:
 *
 *   #/            live runs and recent runs
 *   #/run/<id>    one run: its stage timeline, errors and diagnostics report
 *   #/dashboard   runs over time
 *
 * Everything shown came from a browser on a client's page and nothing
 * authenticated it, so all of it goes into the page as text (textContent,
 * never innerHTML).
 */
(function () {
    'use strict';
    var main = document.getElementById('main'), tip = document.getElementById('tip');
    var timer = null;

    var STAGE = {
        entries: 'Checking the form', datafile: 'Preparing the data file', numbers: 'Working out the numbers',
        prospecting: 'Prospecting workbook', template: 'Fetching the deck template', 'template-done': 'Template in hand',
        'maps-sent': 'Waiting on donor maps', 'maps-back': 'Donor maps back', 'maps-none': 'No donor maps for this run',
        deck: 'Filling the deck', modeling: 'Modeling workbook', fallback: 'Fell back to the analytics flow'
    };
    var STATUS = {
        running: ['Running', ''], ok: ['OK', '\u2713'], ok_with_warnings: ['OK, with warnings', '!'],
        fallback: ['Fell back', '\u21a9'], failed: ['Failed', '\u2715'], abandoned: ['Abandoned', '\u2013']
    };
    var BRAND = { alford: 'Alford', hf: 'Hey Fundraiser!', sw: 'Schultz & Williams', databasey: 'Databasey' };
    // Categorical slots in fixed order, one per brand, so a brand keeps its
    // colour whichever brands are in view.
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
    function dur(ms) {
        if (ms === null || ms === undefined) return '\u2013';
        var t = Math.round(ms / 1000);
        if (t < 60) return t + ' s';
        var m = Math.floor(t / 60), r = t % 60;
        return m < 60 ? m + ' min ' + (r < 10 ? '0' : '') + r + ' s' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    }
    function when(ms) {
        var d = new Date(ms), today = new Date();
        var t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        return d.toDateString() === today.toDateString() ? t
            : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t;
    }
    function badge(status) {
        var st = STATUS[status] || [status, ''];
        return h('span', { class: 'badge b-' + status }, st[1] ? h('span', { class: 'ic', 'aria-hidden': 'true', text: st[1] }) : null, st[0]);
    }
    function get(url) {
        return fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
            if (r.status === 403) throw new Error('This account is not allowed into the run monitor.');
            if (!r.ok) throw new Error('The server answered ' + r.status + '.');
            return r.json();
        });
    }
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

    // ---- views --------------------------------------------------------------
    function route() {
        clearInterval(timer); timer = null; hideTip();
        var hash = location.hash || '#/';
        var m = /^#\/run\/(\d{13}-[a-z0-9]{1,12})$/.exec(hash);
        document.querySelectorAll('[data-nav]').forEach(function (a) {
            a.classList.toggle('on', a.getAttribute('data-nav') === (hash.indexOf('#/dashboard') === 0 ? 'dashboard' : m ? '' : 'runs'));
        });
        if (m) return runView(m[1]);
        if (hash.indexOf('#/dashboard') === 0) return dashboardView();
        return runsView();
    }

    function fail(err) {
        main.classList.remove('loading');
        main.textContent = '';
        add(main, h('div', { class: 'card err', text: err.message || String(err) }));
    }

    var runsDays = 7;
    function runsView() {
        function load(first) {
            if (!first) main.classList.add('loading');
            Promise.all([get('/api/live'), get('/api/runs?days=' + runsDays)]).then(function (r) {
                main.classList.remove('loading');
                main.textContent = '';
                var live = r[0].runs, now = r[0].now;
                add(main, h('h1', null, 'Runs'));
                var lc = h('section', { class: 'card' }, h('h2', null, 'In progress ', h('span', { class: 'sub', text: live.length ? '' : '\u2013 none right now' })));
                if (live.length) lc.appendChild(h('div', { class: 'live' }, live.map(function (x) {
                    return h('a', { class: 'run', href: '#/run/' + x.submissionId },
                        h('div', { class: 'who', text: (x.clientName || '(no name yet)') + ' \u00b7 ' + (BRAND[x.brand] || x.brand) }),
                        h('div', { class: 'stage' }, badge('running'), ' ', STAGE[x.stage] || 'Starting'),
                        h('div', { class: 'meta', text: 'started ' + when(x.startedAt) + ' \u00b7 ' + dur(now - x.startedAt)
                            + ' so far \u00b7 last heard ' + dur(now - x.lastEventAt) + ' ago' }));
                })));
                add(main, lc);

                var sel = h('select', { id: 'days', onchange: function () { runsDays = Number(this.value); load(); } },
                    [1, 7, 30, 90].map(function (d) { return h('option', { value: d, selected: d === runsDays ? 'selected' : null, text: d === 1 ? 'Last 24 hours' : 'Last ' + d + ' days' }); }));
                var recent = r[1].runs.filter(function (x) { return x.status !== 'running'; });
                var card = h('section', { class: 'card' }, h('h2', null, 'Recent'), h('div', { class: 'filters' }, h('label', { for: 'days', text: 'Show' }), sel));
                if (!recent.length) card.appendChild(h('div', { class: 'empty', text: 'No finished runs in this window.' }));
                else card.appendChild(h('table', null,
                    h('thead', null, h('tr', null, h('th', { text: 'Started' }), h('th', { text: 'Brand' }), h('th', { text: 'Client' }),
                        h('th', { text: 'Outcome' }), h('th', { class: 'num', text: 'Duration' }), h('th', { text: 'Where it ended' }), h('th', { text: 'Serial' }))),
                    h('tbody', null, recent.map(function (x) {
                        var go = function () { location.hash = '#/run/' + x.submissionId; };
                        return h('tr', { class: 'link', onclick: go },
                            h('td', null, h('a', { href: '#/run/' + x.submissionId, text: when(x.startedAt) })),
                            h('td', { text: BRAND[x.brand] || x.brand }), h('td', { text: x.clientName || '\u2013' }),
                            h('td', null, badge(x.status), x.warnings && x.status !== 'ok_with_warnings' ? h('span', { class: 'sub', text: ' \u00b7 ' + x.warnings + ' warning' + (x.warnings === 1 ? '' : 's') }) : null),
                            h('td', { class: 'num', text: dur(x.durationMs) }),
                            h('td', { text: x.status === 'failed' ? (x.errorLabel || '') + (x.endStage ? ' \u00b7 ' + (STAGE[x.endStage] || x.endStage) : '')
                                : x.status === 'abandoned' || x.status === 'fallback' ? (STAGE[x.endStage] || x.endStage || '\u2013') : '' }),
                            h('td', { class: 'mono', text: x.serial }));
                    }))));
                add(main, card);
            }, fail);
        }
        load(true);
        timer = setInterval(load, 5000);
    }

    function runView(id) {
        function load(first) {
            get('/api/runs/' + id).then(function (r) {
                var run = r.run, evs = r.events, open = main.querySelector('details[open]');
                main.textContent = '';
                add(main, h('p', null, h('a', { href: '#/', text: '\u2190 Runs' })));
                add(main, h('h1', null, (run.strippedAt ? '(client removed)' : (run.clientName || '(no name)')) + ' ', h('span', { class: 'sub', text: (BRAND[run.brand] || run.brand) + ' \u00b7 ' + when(run.startedAt) })));

                var folder = run.archiveFolder;
                if (run.strippedAt) add(main, h('p', { class: 'note', text: 'This run is past the retention period, so whose it was, its timeline and its diagnostics report have been removed. Its figures still count on the dashboard.' }));
                add(main, h('section', { class: 'card' }, h('dl', { class: 'kv' },
                    h('dt', { text: 'Outcome' }), h('dd', null, badge(run.status), run.abandonedBy ? h('span', { class: 'sub', text: run.abandonedBy === 'timeout' ? ' \u2013 nothing heard for a while, so the tab is taken to be gone' : ' \u2013 the tab was closed mid-run' }) : null),
                    h('dt', { text: run.status === 'running' ? 'Running for' : 'Took' }), h('dd', { text: dur(run.status === 'running' ? r.now - run.startedAt : run.durationMs) }),
                    h('dt', { text: 'Stage' }), h('dd', { text: STAGE[run.endStage || run.stage] || run.endStage || run.stage || '\u2013' }),
                    h('dt', { text: 'Contact' }), h('dd', { text: run.clientEmail || '\u2013' }),
                    h('dt', { text: 'Archive folder' }), h('dd', null, h('span', { class: 'mono', text: folder || '\u2013' }),
                        folder ? h('button', { class: 'copy', type: 'button', onclick: function () {
                            var b = this; navigator.clipboard.writeText(folder).then(function () { b.textContent = 'Copied'; });
                        }, text: 'Copy' }) : null),
                    h('dt', { text: 'Serial' }), h('dd', { class: 'mono', text: run.serial }),
                    h('dt', { text: 'Submission id' }), h('dd', { class: 'mono', text: run.submissionId }),
                    run.mapsSeconds !== null ? [h('dt', { text: 'Donor maps' }), h('dd', { text: dur(run.mapsSeconds * 1000) + ' for ' + run.mapsDonors + ' donors (estimate ' + dur(run.mapsEstimate * 1000) + ')' })] : null,
                    filesOf(run).length ? [h('dt', { text: 'Files' }), h('dd', { text: filesOf(run).map(function (f) { return f.kind + ' ' + (f.bytes / 1048576).toFixed(1) + ' MB'; }).join(', ') })] : null,
                    h('dt', { text: 'Page' }), h('dd', { class: 'mono', text: run.page || '\u2013' }),
                    h('dt', { text: 'Browser' }), h('dd', { class: 'sub', text: run.userAgent || '\u2013' }))));

                var failed = evs.filter(function (e) { return e.type === 'failed'; });
                var warns = evs.filter(function (e) { return e.type === 'warning'; });
                if (failed.length || warns.length) {
                    add(main, h('section', { class: 'card' }, h('h2', null, 'What went wrong'),
                        failed.map(function (e) { return h('p', { class: 'err' }, h('strong', { text: '\u2715 ' + e.label }), e.detail ? ' \u2013 ' + e.detail : '', e.stage ? h('span', { class: 'sub', text: ' (at ' + (STAGE[e.stage] || e.stage) + ')' }) : ''); }),
                        warns.map(function (e) { return h('p', null, h('strong', { text: '! ' + e.label }), e.detail ? ' \u2013 ' + e.detail : ''); })));
                }

                // The timeline: every event, with how long each stage lasted
                // (until the next stage or the end).
                var marks = evs;
                if (!run.strippedAt) add(main, h('section', { class: 'card' }, h('h2', null, 'Timeline'), h('ol', { class: 'timeline' }, marks.map(function (e, i) {
                    var next = null;
                    if (e.type === 'stage') for (var j = i + 1; j < marks.length; j++) if (marks[j].type !== 'warning') { next = marks[j]; break; }
                    var cls = e.type === 'warning' ? 'warn' : e.type === 'failed' ? 'fail' : e.type === 'finished' ? 'end' : e.type === 'abandoned' ? 'gone' : '';
                    var label = e.type === 'stage' ? (STAGE[e.stage] || e.stage)
                        : e.type === 'started' ? 'Submitted' : e.type === 'warning' ? e.label
                        : e.type === 'finished' ? 'Finished \u2013 ' + STATUS[e.outcome][0]
                        : e.type === 'failed' ? 'Failed \u2013 ' + e.label : 'Tab closed';
                    var det = e.type === 'warning' || e.type === 'failed' ? e.detail
                        : e.stage === 'maps-sent' ? e.addresses + ' addresses'
                        : e.stage === 'maps-back' ? e.seconds + ' s, estimate ' + Math.round(e.estimateSeconds) + ' s' : '';
                    return h('li', null, h('span', { class: 'at', text: dur(e.at) }), h('span', { class: 'mk ' + cls }),
                        h('span', null, label, det ? h('span', { class: 'det', text: ' \u2013 ' + det }) : null),
                        h('span', { class: 'took', text: next ? dur(next.at - e.at) : '' }));
                }))));

                var rep = evs.filter(function (e) { return e.report; }).pop();
                if (!run.strippedAt) add(main, h('section', { class: 'card' }, h('h2', null, 'Diagnostics report'),
                    rep ? h('details', { open: open || run.status === 'failed' ? 'open' : null }, h('summary', { text: 'The MapperDiag report the run ended with' }), h('pre', { text: rep.report }))
                        : h('div', { class: 'empty', text: run.status === 'running' ? 'Comes with the run\u2019s last event.' : 'None was sent.' })));
                if (run.status !== 'running') { clearInterval(timer); timer = null; }
            }, fail);
        }
        load(true);
        timer = setInterval(load, 4000);
    }
    function filesOf(run) { try { return JSON.parse(run.files || '[]'); } catch (e) { return []; } }

    // ---- dashboard -----------------------------------------------------------
    var dashDays = 30;
    function dashboardView() {
        main.classList.add('loading');
        var tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        get('/api/dashboard?days=' + dashDays + '&tz=' + encodeURIComponent(tz)).then(function (d) {
            main.classList.remove('loading');
            main.textContent = '';
            add(main, h('h1', null, 'Dashboard'));
            add(main, h('div', { class: 'filters' }, h('label', { for: 'ddays', text: 'Range' }),
                h('select', { id: 'ddays', onchange: function () { dashDays = this.value === 'all' ? 'all' : Number(this.value); dashboardView(); } },
                    [7, 30, 90, 365, 'all'].map(function (n) { return h('option', { value: n, selected: n === dashDays ? 'selected' : null, text: n === 'all' ? 'All time' : 'Last ' + n + ' days' }); }))));
            var t = d.totals;
            add(main, h('div', { class: 'tiles' },
                tile('Success rate', t.successRate === null ? '\u2013' : Math.round(t.successRate * 100) + '%',
                    (t.ok + t.okWithWarnings) + ' of ' + t.ended + ' finished runs handed over their files', true),
                tile('Runs', t.runs, t.running ? t.running + ' running now' : ''),
                tile('Median duration', dur(d.durations.medianMs), 'of ' + d.durations.count + ' successful runs'),
                tile('Slowest', dur(d.durations.maxMs), ''),
                tile('Didn\u2019t finish', t.failed + t.abandoned + t.fallback, t.failed + ' failed, ' + t.fallback + ' fell back, ' + t.abandoned + ' abandoned')));
            add(main, h('section', { class: 'card' }, h('h2', null, 'Runs per ' + (d.bucket === 'month' ? 'month' : 'day') + ', by brand'), perDayChart(d)));
            add(main, h('div', { class: 'grid2' },
                h('section', { class: 'card' }, h('h2', null, 'Where runs stopped'), failuresChart(d.failuresByStage)),
                h('section', { class: 'card' }, h('h2', null, 'Donor maps: actual against the estimate'), mapsChart(d))));
            add(main, h('section', { class: 'card' }, h('h2', null, 'Slowest successful runs'), d.durations.slowest.length ? h('table', null,
                h('thead', null, h('tr', null, h('th', { text: 'Started' }), h('th', { text: 'Brand' }), h('th', { text: 'Client' }), h('th', { class: 'num', text: 'Duration' }))),
                h('tbody', null, d.durations.slowest.map(function (x) {
                    return h('tr', { class: 'link', onclick: function () { location.hash = '#/run/' + x.submissionId; } },
                        h('td', null, h('a', { href: '#/run/' + x.submissionId, text: when(x.startedAt) })), h('td', { text: BRAND[x.brand] || x.brand }),
                        h('td', { text: x.stripped ? '(removed)' : (x.clientName || '\u2013') }), h('td', { class: 'num', text: dur(x.durationMs) }));
                }))) : h('div', { class: 'empty', text: 'No successful runs in this range.' })));
        }, fail);
    }
    function tile(l, v, d, hero) {
        return h('div', { class: 'tile' + (hero ? ' hero' : '') }, h('div', { class: 'l', text: l }), h('div', { class: 'v', text: String(v) }), d ? h('div', { class: 'd', text: d }) : null);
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
        var days = d.perDay, W = 1000, H = 220, L = 34, B = 24, T = 8;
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
        var KINDS = [['failed', 'var(--critical)', 'Failed'], ['fallback', 'var(--serious)', 'Fell back'], ['abandoned', 'var(--muted)', 'Abandoned']];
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

    get('/api/me').then(function (r) { document.getElementById('who').textContent = r.user || ''; }, function () {});
    window.addEventListener('hashchange', route);
    route();
})();
