// Rate limits for /ingest. Per replica, in memory: the app runs at most two
// replicas, so the real ceiling is twice these, which is still far above what
// a few pilot runs a day send and far below what would cost anything.
'use strict';

class Window {
    // At most `max` hits per key in any `ms` window (fixed buckets, which is
    // plenty for this and needs no timers).
    constructor(max, ms) { this.max = max; this.ms = ms; this.buckets = new Map(); }
    hit(key, now = Date.now()) {
        const slot = Math.floor(now / this.ms);
        let b = this.buckets.get(key);
        if (!b || b.slot !== slot) { b = { slot, n: 0 }; this.buckets.set(key, b); }
        if (this.buckets.size > 20000) this.sweep(slot);
        b.n++;
        return b.n <= this.max;
    }
    sweep(slot) { for (const [k, b] of this.buckets) if (b.slot !== slot) this.buckets.delete(k); }
}

function limits(cfg = {}) {
    return {
        perIp: new Window(cfg.perIpPerMinute || 120, 60e3),
        newRunsPerIp: new Window(cfg.newRunsPerIpPerHour || 30, 3600e3),
        global: new Window(cfg.globalPerMinute || 3000, 60e3),
        eventsPerRun: cfg.eventsPerRun || 300,
    };
}

module.exports = { limits, Window };
