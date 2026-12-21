// The dashboard's figures, from a list of runs. Pure, so the test can hold it
// to a hand-made list and the portal only draws.
'use strict';

const SUCCESS = new Set(['ok', 'ok_with_warnings']);
const ENDED = new Set(['ok', 'ok_with_warnings', 'fallback', 'failed', 'abandoned']);

function dayKey(ms, tz) {
    // en-CA gives YYYY-MM-DD.
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date(ms));
}
function safeTz(tz) {
    try { if (tz) { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return tz; } } catch (e) {}
    return 'UTC';
}
function median(xs) {
    if (!xs.length) return null;
    const s = xs.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function dashboard(runs, { days, now = Date.now(), tz }) {
    tz = safeTz(tz);
    const from = now - days * 864e5;
    runs = runs.filter(r => r.startedAt >= from && r.startedAt <= now + 864e5);

    // Every day in the window, so a day with no runs is a gap in the chart
    // rather than missing from it.
    const perDay = new Map();
    for (let t = from; t <= now; t += 864e5) perDay.set(dayKey(t, tz), {});
    perDay.set(dayKey(now, tz), perDay.get(dayKey(now, tz)) || {});
    const brands = new Set();
    for (const r of runs) {
        const k = dayKey(r.startedAt, tz);
        const d = perDay.get(k) || {};
        d[r.brand] = (d[r.brand] || 0) + 1;
        perDay.set(k, d);
        brands.add(r.brand);
    }

    const count = s => runs.filter(r => r.status === s).length;
    const ended = runs.filter(r => ENDED.has(r.status));
    const succeeded = ended.filter(r => SUCCESS.has(r.status));
    const durations = succeeded.map(r => r.durationMs).filter(x => typeof x === 'number');

    const byStage = new Map();
    for (const r of ended) {
        if (SUCCESS.has(r.status)) continue;
        const st = r.endStage || r.stage || '(before any stage)';
        const row = byStage.get(st) || { stage: st, failed: 0, fallback: 0, abandoned: 0 };
        row[r.status]++;
        byStage.set(st, row);
    }

    const pick = r => ({ submissionId: r.submissionId, brand: r.brand, clientName: r.clientName,
                         status: r.status, durationMs: r.durationMs, startedAt: r.startedAt });
    return {
        days, tz, from, to: now,
        brands: [...brands].sort(),
        totals: {
            runs: runs.length, ok: count('ok'), okWithWarnings: count('ok_with_warnings'),
            fallback: count('fallback'), failed: count('failed'), abandoned: count('abandoned'),
            running: count('running'), ended: ended.length,
            successRate: ended.length ? succeeded.length / ended.length : null,
        },
        perDay: [...perDay.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1)
            .map(([day, byBrand]) => ({ day, byBrand })),
        durations: {
            count: durations.length,
            medianMs: median(durations),
            maxMs: durations.length ? Math.max(...durations) : null,
            slowest: succeeded.filter(r => typeof r.durationMs === 'number')
                .sort((a, b) => b.durationMs - a.durationMs).slice(0, 5).map(pick),
        },
        failuresByStage: [...byStage.values()]
            .sort((a, b) => (b.failed + b.fallback + b.abandoned) - (a.failed + a.fallback + a.abandoned)),
        maps: runs.filter(r => r.mapsSeconds !== null && r.mapsSeconds !== undefined)
            .map(r => ({ submissionId: r.submissionId, brand: r.brand, donors: r.mapsDonors,
                         seconds: r.mapsSeconds, estimate: r.mapsEstimate })),
    };
}

module.exports = { dashboard, dayKey, median };
