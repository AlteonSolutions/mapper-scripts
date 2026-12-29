/*
 * The run monitor: receives events from cloud runs and serves Duke's portal.
 *
 *   POST /ingest            open to anyone – browsers on clients' pages call it
 *   POST /ingest/benchmark  open, but only for a run seen to finish (lib/bench.js)
 *   GET  /benchmarks.json   open: percentiles of groups of 10 or more, nothing else
 *   GET  /healthz           open
 *   GET  /api/...         the portal's data   } behind Entra sign-in
 *   GET  /, /app.js, ...  the portal itself   }
 *
 * Sign-in is Container Apps' built-in authentication (Easy Auth), configured
 * to send anyone not signed in to the Microsoft login, with /ingest and
 * /healthz excluded. Behind it, this checks the signed-in name against
 * ALLOWED_USERS as well, so a misconfigured auth setting fails closed rather
 * than open. The contract for /ingest is monitor/EVENTS.md.
 *
 * Environment:
 *   PORT              default 8080
 *   STORE             memory (default) | table
 *   TABLE_ENDPOINT    https://<account>.table.core.windows.net, for STORE=table
 *   ALLOWED_ORIGINS   comma list of page origins allowed to send events
 *   ALLOWED_USERS     comma list of sign-in names allowed into the portal
 *   AUTH_MODE         easyauth (default) | off – off only with STORE=memory
 *   TRUST_PROXY       1 behind Container Apps ingress: the client address is
 *                     the last X-Forwarded-For entry, the one the ingress added
 *   STALE_MINUTES     default 20
 *   RETAIN_DAYS       default 90: after this a run is stripped of the client's
 *                     details and its events, and kept for the dashboard
 *   BENCH_KEY         the secret the organisation key is made with. Unset, no
 *                     benchmark record is taken. Lose it and every existing
 *                     organisation's next run counts as a new organisation.
 *   TEST_CLIENTS      comma list of more client names whose runs are tests
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { validate, Invalid } = require('./lib/validate');
const { limits } = require('./lib/limits');
const { makeStore, Conflict, Duplicate } = require('./lib/store');
const { newRun, apply, sweepStale, stripRun } = require('./lib/runs');
const { dashboard } = require('./lib/dashboard');
const bench = require('./lib/bench');
const { settle } = require('./lib/settle');
const { Window } = require('./lib/limits');

const BODY_MAX = 64 * 1024;
const PUBLIC = path.join(__dirname, 'public');
const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css',
                 '/theme.js': 'theme.js', '/fonts/InterTight.woff2': 'fonts/InterTight.woff2' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
                '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };

function config(env = process.env) {
    const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
    const cfg = {
        port: Number(env.PORT) || 8080,
        store: env.STORE || 'memory',
        tableEndpoint: env.TABLE_ENDPOINT || '',
        tableConnectionString: env.TABLE_CONNECTION_STRING || '',
        allowedOrigins: list(env.ALLOWED_ORIGINS),
        allowedUsers: list(env.ALLOWED_USERS).map(u => u.toLowerCase()),
        authMode: env.AUTH_MODE || 'easyauth',
        trustProxy: env.TRUST_PROXY === '1',
        staleMs: (Number(env.STALE_MINUTES) || 20) * 60e3,
        retainMs: (Number(env.RETAIN_DAYS) || 90) * 864e5,
        benchKey: env.BENCH_KEY || '',
        testClients: list(env.TEST_CLIENTS),
    };
    if (cfg.authMode === 'off' && cfg.store !== 'memory') throw new Error('AUTH_MODE=off is for local use with STORE=memory only');
    if (cfg.authMode !== 'off' && cfg.authMode !== 'easyauth') throw new Error('AUTH_MODE must be easyauth or off');
    return cfg;
}

function createApp(cfg, store = makeStore(cfg), opts = {}) {
    const lim = limits(opts.limits);
    const now = opts.now || Date.now;
    const log = opts.log || ((...a) => console.log(...a));

    function send(res, code, body, headers = {}) {
        const json = body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body);
        res.writeHead(code, Object.assign({
            'Content-Type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
            'X-Content-Type-Options': 'nosniff',
        }, headers));
        res.end(body === undefined ? '' : json ? JSON.stringify(body) : body);
    }

    function clientIp(req) {
        if (cfg.trustProxy) {
            const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
            if (xff.length) return xff[xff.length - 1];
        }
        return req.socket.remoteAddress || '?';
    }

    function readBody(req) {
        return new Promise((resolve, reject) => {
            let size = 0; const chunks = [];
            req.on('data', c => {
                if (size > BODY_MAX) return;
                size += c.length;
                // Answered at once; the rest is read and thrown away, and the
                // connection closed after the answer.
                if (size > BODY_MAX) { reject(Object.assign(new Error('too big'), { code: 413 })); return; }
                chunks.push(c);
            });
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            req.on('error', reject);
        });
    }

    async function ingest(req, res) {
        const origin = req.headers.origin || '';
        const cors = cfg.allowedOrigins.includes(origin)
            ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {};
        if (req.method === 'OPTIONS') {
            return send(res, cors['Access-Control-Allow-Origin'] ? 204 : 403, undefined, Object.assign({
                'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
                'Access-Control-Max-Age': '86400' }, cors));
        }
        if (req.method !== 'POST') return send(res, 405, 'POST only', { Allow: 'POST, OPTIONS' });
        if (!cors['Access-Control-Allow-Origin']) return send(res, 403, 'origin not allowed');
        const ip = clientIp(req);
        if (!lim.global.hit('*', now()) || !lim.perIp.hit(ip, now())) return send(res, 429, 'slow down', cors);

        let raw;
        try { raw = await readBody(req); } catch (e) { return send(res, e.code === 413 ? 413 : 400, 'bad body', Object.assign({ Connection: 'close' }, cors)); }
        let ev;
        try { ev = validate(JSON.parse(raw)); } catch (e) {
            return send(res, 400, e instanceof Invalid ? 'invalid: ' + e.message : 'invalid: not JSON', cors);
        }

        const receivedAt = now();
        for (let attempt = 0; attempt < 6; attempt++) {
            const got = await store.getRun(ev.submissionId);
            let run = got && got.run;
            if (!run) {
                if (attempt === 0 && !lim.newRunsPerIp.hit(ip, receivedAt)) return send(res, 429, 'too many runs', cors);
                run = newRun(ev, receivedAt);
            }
            // The sending address as a tag, so a benchmark record can be held
            // to the address its run came from.
            if (!run.ipTag && cfg.benchKey) run.ipTag = bench.ipTag(cfg.benchKey, ip);
            if (run.eventCount >= lim.eventsPerRun) return send(res, 204, undefined, cors);
            if (attempt === 0) {
                try { await store.addEvent(ev.submissionId, ev, receivedAt); }
                catch (e) { if (e instanceof Duplicate) return send(res, 204, undefined, cors); throw e; }
            }
            apply(run, ev, receivedAt);
            try { await store.putRun(run, got ? got.etag : null); return send(res, 204, undefined, cors); }
            catch (e) { if (!(e instanceof Conflict)) throw e; }
        }
        log('ingest: gave up on a contended run', ev.submissionId);
        return send(res, 503, 'busy', cors);
    }

    // A benchmark record (monitor/EVENTS.md, "Benchmark records"). It is kept
    // for good and decides what clients are told about themselves, and
    // anyone can post here, so it counts only for a run this receiver saw
    // finish with files, minutes ago, from the same address, once. The run
    // id is used for that check and never stored.
    const benchPerIp = new Window((opts.limits && opts.limits.benchPerIpPerHour) || 6, 3600e3);
    const BENCH_WINDOW = 15 * 60e3;
    async function ingestBenchmark(req, res) {
        const origin = req.headers.origin || '';
        const cors = cfg.allowedOrigins.includes(origin)
            ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {};
        if (req.method === 'OPTIONS') {
            return send(res, cors['Access-Control-Allow-Origin'] ? 204 : 403, undefined, Object.assign({
                'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type',
                'Access-Control-Max-Age': '86400' }, cors));
        }
        if (req.method !== 'POST') return send(res, 405, 'POST only', { Allow: 'POST, OPTIONS' });
        if (!cors['Access-Control-Allow-Origin']) return send(res, 403, 'origin not allowed');
        if (!cfg.benchKey) return send(res, 503, 'not collecting', cors);
        const ip = clientIp(req);
        if (!lim.global.hit('*', now()) || !benchPerIp.hit(ip, now())) return send(res, 429, 'slow down', cors);
        let raw;
        try { raw = await readBody(req); } catch (e) { return send(res, e.code === 413 ? 413 : 400, 'bad body', Object.assign({ Connection: 'close' }, cors)); }
        let rec;
        try { rec = bench.validateBenchmark(JSON.parse(raw), now()); } catch (e) {
            return send(res, 400, e instanceof bench.Invalid ? 'invalid: ' + e.message : 'invalid: not JSON', cors);
        }
        for (let attempt = 0; attempt < 4; attempt++) {
            const got = await store.getRun(rec.submissionId), run = got && got.run;
            const ok = run && (run.status === 'ok' || run.status === 'ok_with_warnings') && !run.strippedAt
                && run.endedAt && now() - run.endedAt <= BENCH_WINDOW && run.brand === rec.brand
                && run.ipTag && run.ipTag === bench.ipTag(cfg.benchKey, ip) && !run.benchmarkSent;
            if (!ok) return send(res, 409, 'not a run that has just finished', cors);
            run.benchmarkSent = true;
            try { await store.putRun(run, got.etag); } catch (e) { if (e instanceof Conflict) continue; throw e; }
            // A test run is acknowledged and dropped.
            if (rec.test || bench.isTestClient(run.clientName, cfg.testClients)) return send(res, 204, undefined, cors);
            await store.stageBenchmark({
                orgKey: bench.orgKey(cfg.benchKey, rec.brand, run.clientName), brand: rec.brand, sector: rec.sector,
                state: rec.state, region: rec.region, fyEndMonth: rec.fyEndMonth, years: rec.years,
                serial: run.serial, stagedAt: now(),
            });
            maybeSettle();
            return send(res, 204, undefined, cors);
        }
        return send(res, 503, 'busy', cors);
    }

    // Staged records into the benchmarks tables, and the percentiles
    // published: at most every few hours, on any use, never in the way of an
    // answer.
    let settledAt = -Infinity, settling = null;
    function maybeSettle() {
        const t = now();
        if (settling || t - settledAt < 4 * 3600e3) return settling;
        settledAt = t;
        settling = settle(store, t).catch(e => { log('settle:', e.message); }).then(() => { settling = null; published = null; });
        return settling;
    }
    let published = null, publishedAt = 0;
    async function publishedFile() {
        if (!published || now() - publishedAt > 600e3) { published = await store.getPublished(); publishedAt = now(); }
        return published || { v: 1, generated: null, minGroup: bench.MIN_GROUP, groups: [] };
    }
    async function benchmarksJson(req, res) {
        maybeSettle();
        return send(res, 200, await publishedFile(), { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' });
    }

    function signedIn(req) {
        if (cfg.authMode === 'off') return 'local';
        const name = String(req.headers['x-ms-client-principal-name'] || '').toLowerCase();
        return name && cfg.allowedUsers.includes(name) ? name : null;
    }

    // Runs in a window, with any that have gone quiet marked abandoned on the
    // way. Done on read so it needs no timer and works scaled to zero.
    async function runsSince(sinceMs) {
        const runs = await store.listRuns(sinceMs);
        const t = now();
        for (const r of runs) {
            if (!sweepStale(r, t, cfg.staleMs)) continue;
            try {
                const got = await store.getRun(r.submissionId);
                if (got && sweepStale(got.run, t, cfg.staleMs)) await store.putRun(got.run, got.etag);
            } catch (e) { if (!(e instanceof Conflict)) throw e; }
        }
        return runs;
    }

    // Runs past the retention period, stripped of whose they were and of
    // their events; the rows stay so the dashboard can count all time. Done
    // on read, at most hourly, for the same reason as runsSince.
    let retiredAt = -Infinity;
    async function retire() {
        const t = now();
        if (t - retiredAt < 3600e3) return;
        retiredAt = t;
        for (const r of await store.listRuns(0)) {
            if (r.strippedAt || r.startedAt >= t - cfg.retainMs) continue;
            try {
                const got = await store.getRun(r.submissionId);
                if (!got || got.run.strippedAt) continue;
                await store.putRun(stripRun(got.run, t), got.etag);
                await store.deleteEvents(r.submissionId);
            } catch (e) { if (!(e instanceof Conflict)) throw e; }
        }
    }

    const days = (u, d, max) => Math.max(1, Math.min(max, Number(u.searchParams.get('days')) || d));

    async function api(req, res, u) {
        const noStore = { 'Cache-Control': 'no-store' };
        // A failed clean-up must not stop the portal; it is tried again within the hour.
        try { await retire(); } catch (e) { log('retire:', e.message); }
        if (u.pathname === '/api/me') return send(res, 200, { user: signedIn(req) }, noStore);
        if (u.pathname === '/api/live') {
            const runs = (await runsSince(now() - 2 * 864e5)).filter(r => r.status === 'running')
                .sort((a, b) => b.startedAt - a.startedAt);
            return send(res, 200, { now: now(), runs }, noStore);
        }
        if (u.pathname === '/api/runs') {
            const runs = (await runsSince(now() - days(u, 14, 366) * 864e5)).sort((a, b) => b.startedAt - a.startedAt);
            return send(res, 200, { now: now(), runs }, noStore);
        }
        const m = /^\/api\/runs\/(\d{13}-[a-z0-9]{1,12})$/.exec(u.pathname);
        if (m) {
            await runsSince(Number(m[1].slice(0, 13)) - 864e5);
            const got = await store.getRun(m[1]);
            if (!got) return send(res, 404, { error: 'no such run' }, noStore);
            return send(res, 200, { now: now(), run: got.run, events: await store.listEvents(m[1]) }, noStore);
        }
        if (u.pathname === '/api/benchmarks' || u.pathname === '/api/benchmarks.csv') {
            await maybeSettle();
            let [orgs, years, staged] = await Promise.all([store.listOrgs(), store.listYears(), store.listStaged()]);
            let published = await publishedFile();
            const allBrands = Array.from(new Set(orgs.map(o => o.brand).filter(Boolean))).sort();
            // ?brand= narrows everything to one brand's organisations and groups.
            const brand = (u.searchParams.get('brand') || '').slice(0, 40);
            if (brand) {
                orgs = orgs.filter(o => o.brand === brand);
                const keys = new Set(orgs.map(o => o.orgKey));
                years = years.filter(y => keys.has(y.orgKey));
                staged = staged.filter(r => r.brand === brand);
                published = Object.assign({}, published, { groups: published.groups.filter(g => g.brand === brand) });
            }
            if (u.pathname.endsWith('.csv')) return send(res, 200, benchCsv(orgs, years), Object.assign({
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'attachment; filename="benchmarks-' + (brand ? brand.replace(/[^a-z0-9]/gi, '') + '-' : '')
                    + new Date(now()).toISOString().slice(0, 10) + '.csv"' }, noStore));
            return send(res, 200, Object.assign(benchSummary(orgs, years, staged, published), { brands: allBrands, brand }), noStore);
        }
        if (u.pathname === '/api/dashboard') {
            const all = u.searchParams.get('days') === 'all';
            const d = all ? 'all' : days(u, 30, 366);
            const runs = await runsSince(all ? 0 : now() - d * 864e5);
            return send(res, 200, dashboard(runs, { days: d, now: now(), tz: u.searchParams.get('tz') }), noStore);
        }
        return send(res, 404, { error: 'not found' });
    }

    function portal(req, res, u) {
        const f = STATIC[u.pathname];
        if (!f) return send(res, 404, 'not found');
        send(res, 200, fs.readFileSync(path.join(PUBLIC, f)), {
            'Content-Type': TYPES[path.extname(f)],
            'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
                + "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            'Cache-Control': 'no-cache',
            'Referrer-Policy': 'no-referrer',
        });
    }

    return http.createServer((req, res) => {
        const u = new URL(req.url, 'http://x');
        Promise.resolve().then(() => {
            if (u.pathname === '/ingest') return ingest(req, res);
            if (u.pathname === '/ingest/benchmark') return ingestBenchmark(req, res);
            if (u.pathname === '/benchmarks.json' && req.method === 'GET') return benchmarksJson(req, res);
            if (u.pathname === '/healthz') return send(res, 200, 'ok');
            if (req.method !== 'GET') return send(res, 405, 'GET only');
            if (!signedIn(req)) return send(res, 403, 'not allowed');
            return u.pathname.startsWith('/api/') ? api(req, res, u) : portal(req, res, u);
        }).catch(e => {
            log('error', u.pathname, e && e.stack || e);
            if (!res.headersSent) send(res, 500, 'error');
        });
    });
}

// What the portal's Benchmarks area shows: every organisation by its key
// (no name exists to show), its latest year, and how far each peer group is
// from the minimum size.
function benchSummary(orgs, years, staged, published) {
    const latest = new Map();
    for (const y of years) { const l = latest.get(y.orgKey); if (!l || y.fy > l.fy) latest.set(y.orgKey, y); }
    const list = orgs.map(o => {
        const l = latest.get(o.orgKey) || {};
        return { key: o.orgKey.slice(0, 8), brand: o.brand, sector: o.sector, state: o.state, region: o.region,
                 years: years.filter(y => y.orgKey === o.orgKey).length, latestFy: l.fy || null, size: bench.sizeBand(l.revenue),
                 revenue: l.revenue === undefined ? null : l.revenue, donors: l.donors === undefined ? null : l.donors,
                 retentionRate: l.retentionRate === undefined ? null : l.retentionRate, updated: o.updated };
    }).sort((a, b) => a.sector.localeCompare(b.sector) || (b.revenue || 0) - (a.revenue || 0));
    // Progress toward 10 is per brand and sector: a group never mixes brands.
    const bySector = {};
    for (const o of list) {
        const id = o.brand + '|' + o.sector;
        const s = bySector[id] || (bySector[id] = { brand: o.brand, sector: o.sector, orgs: 0, sizes: {} });
        s.orgs++;
        if (o.size) s.sizes[o.size] = (s.sizes[o.size] || 0) + 1;
    }
    const perBrand = {};
    for (const g of published.groups) perBrand[g.brand] = (perBrand[g.brand] || 0) + 1;
    return { minGroup: bench.MIN_GROUP, orgs: list, yearRows: years.length, staged: staged.length,
             brands: Array.from(new Set(list.map(o => o.brand))).sort(),
             sectors: Object.values(bySector).sort((a, b) => b.orgs - a.orgs || a.brand.localeCompare(b.brand)),
             published: { generated: published.generated, groups: published.groups.length, byBrand: perBrand,
                          // The latest year's groups, each with its brand: what a deck could be shown now.
                          latest: latestGroups(published.groups) } };
}
function latestGroups(groups) {
    const top = {};
    for (const g of groups) top[g.brand] = Math.max(top[g.brand] || 0, g.fy);
    return groups.filter(g => g.fy === top[g.brand])
        .map(g => ({ brand: g.brand, fy: g.fy, level: g.level, sector: g.sector, size: g.size, region: g.region, orgs: g.orgs,
                     figures: Object.keys(g.figures).length }));
}
function benchCsv(orgs, years) {
    const byKey = new Map(orgs.map(o => [o.orgKey, o]));
    const figs = Object.keys(bench.FIGURES);
    const head = ['org', 'brand', 'sector', 'state', 'region', 'fy_end_month', 'fy', 'size_band'].concat(figs);
    const cell = v => v === undefined || v === null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const rows = years.filter(y => byKey.has(y.orgKey)).sort((a, b) => a.orgKey.localeCompare(b.orgKey) || a.fy - b.fy).map(y => {
        const o = byKey.get(y.orgKey);
        return [o.orgKey.slice(0, 8), o.brand, o.sector, o.state, o.region, o.fyEndMonth, y.fy, bench.sizeBand(y.revenue)].concat(figs.map(f => y[f]));
    });
    return [head].concat(rows).map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

module.exports = { createApp, config };

if (require.main === module) {
    const cfg = config();
    const store = makeStore(cfg);
    store.init().then(() => {
        createApp(cfg, store).listen(cfg.port, () =>
            console.log('run monitor on :' + cfg.port + ', store ' + store.kind + ', auth ' + cfg.authMode));
    }, e => { console.error('store init failed', e); process.exit(1); });
}
