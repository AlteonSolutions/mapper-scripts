// Benchmarks: checking a record, the organisation key, and the percentiles.
// Store-agnostic, like runs.js. The contract is the "Benchmark records"
// section of monitor/EVENTS.md; why it is built this way is BENCHMARKING.md.
//
// A record never holds a name, an email or a run id. The organisation key is
// an HMAC of brand and the client's name, made here from the run the receiver
// already holds, with a secret only the Container App has (BENCH_KEY), so
// reruns replace an organisation's rows without its name being stored.
'use strict';

const crypto = require('crypto');
const { BRANDS } = require('./validate');

class Invalid extends Error {}

const SECTORS = new Set(['arts_culture', 'education', 'healthcare', 'human_services', 'environmental',
    'religion', 'associations', 'family_foundation']);

// US Census regions, so a state alone that is too small can widen to its region.
const REGION = {};
for (const [r, states] of Object.entries({
    northeast: 'CT ME MA NH RI VT NJ NY PA',
    midwest: 'IL IN MI OH WI IA KS MN MO NE ND SD',
    south: 'DE DC FL GA MD NC SC VA WV AL KY MS TN AR LA OK TX',
    west: 'AZ CO ID MT NV NM UT WY AK CA HI OR WA',
})) for (const s of states.split(' ')) REGION[s] = r;

// Size bands, by the year's revenue raised. The figure is kept as well, so
// the bands can be redrawn later without anything being sent again.
const BANDS = [[0, 'under_250k'], [250e3, '250k_1m'], [1e6, '1m_5m'], [5e6, '5m_25m'], [25e6, '25m_plus']];
function sizeBand(revenue) {
    if (typeof revenue !== 'number') return '';
    let b = BANDS[0][1];
    for (const [min, name] of BANDS) if (revenue >= min) b = name;
    return b;
}

// The figures a year row may hold. `kind` decides the check: a count, an
// amount in dollars, or a rate/share between 0 and 1.
const FIGURES = {
    revenue: 'amount', donors: 'count', gifts: 'count', medianGift: 'amount', avgGiftPerDonor: 'amount',
    retentionRate: 'rate', newDonors: 'count', retainedDonors: 'count', recoveredDonors: 'count',
    avgGiftNew: 'amount', avgGiftRetained: 'amount', avgGiftRecovered: 'amount',
    upgradedDonors: 'count', downgradedDonors: 'count',
    top1PctShare: 'rate', giftsUnder250Share: 'rate',
    majorThreshold: 'amount', majorDonors: 'count', majorRevenue: 'amount',
    major10kDonors: 'count', major10kRevenue: 'amount',
    consecutive5Donors: 'count', boardDonors: 'count', boardRevenue: 'amount',
    revenueIndividuals: 'amount', revenueFoundations: 'amount', revenueCorporations: 'amount',
    revenueOrganizations: 'amount', revenueOther: 'amount',
    fundraisingExpenses: 'amount',
};
// Worked out by the nightly job, not sent.
// Worked out here from what is sent, not sent themselves. A count such as
// newDonors can't be compared across organisations of different sizes, so
// its share of donors is published beside it.
const DERIVED = { costToRaiseDollar: 'rate', newDonorShare: 'rate' };

function num(v, kind, field) {
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'number' || !isFinite(v) || v < 0) throw new Invalid(field + ' must be a non-negative number');
    if (kind === 'rate' && v > 1) throw new Invalid(field + ' must be between 0 and 1');
    if (kind === 'count' && (!Number.isInteger(v) || v > 1e8)) throw new Invalid(field + ' must be a whole number');
    if (kind === 'amount' && v > 1e11) throw new Invalid(field + ' is implausibly large');
    return kind === 'amount' ? Math.round(v * 100) / 100 : v;
}

// The client's last full fiscal year at a moment: fiscal years are named by
// the calendar year they end in, and end with the month fyEndMonth (1-12).
function lastFullYear(fyEndMonth, ms) {
    const d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
    return m > fyEndMonth ? y : y - 1;
}

// Check one record, to the contract. `nowMs` is the receiver's clock: every
// year must stop at the client's last full fiscal year by it, whatever the
// sender thinks (Duke's rule for every figure).
function validateBenchmark(raw, nowMs) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Invalid('body must be a JSON object');
    if (raw.v !== 1) throw new Invalid('v must be 1');
    if (typeof raw.submissionId !== 'string' || !/^\d{13}-[a-z0-9]{1,12}$/.test(raw.submissionId)) throw new Invalid('submissionId');
    if (!BRANDS.has(raw.brand)) throw new Invalid('brand');
    if (!SECTORS.has(raw.sector)) throw new Invalid('sector');
    const state = raw.state === undefined || raw.state === '' ? '' : String(raw.state);
    if (state && !REGION[state]) throw new Invalid('state must be a US state code');
    if (!Number.isInteger(raw.fyEndMonth) || raw.fyEndMonth < 1 || raw.fyEndMonth > 12) throw new Invalid('fyEndMonth');
    if (!Array.isArray(raw.years) || !raw.years.length || raw.years.length > 15) throw new Invalid('years must be a list of 1 to 15');
    const last = lastFullYear(raw.fyEndMonth, nowMs), seen = new Set();
    const years = raw.years.map(y => {
        if (!y || typeof y !== 'object') throw new Invalid('years');
        if (!Number.isInteger(y.fy) || y.fy < 1990 || y.fy > last) throw new Invalid('fy ' + y.fy + ' is past the last full fiscal year');
        if (seen.has(y.fy)) throw new Invalid('fy ' + y.fy + ' twice');
        seen.add(y.fy);
        const out = { fy: y.fy };
        for (const [k, kind] of Object.entries(FIGURES)) { const v = num(y[k], kind, k); if (v !== undefined) out[k] = v; }
        // Plausibility: the figures must agree with each other.
        if (out.donors !== undefined && out.gifts !== undefined && out.donors > out.gifts) throw new Invalid('fy ' + y.fy + ': more donors than gifts');
        const parts = (out.newDonors || 0) + (out.retainedDonors || 0) + (out.recoveredDonors || 0);
        if (out.donors !== undefined && parts > out.donors) throw new Invalid('fy ' + y.fy + ': new, retained and recovered donors exceed donors');
        if (out.majorRevenue !== undefined && out.revenue !== undefined && out.majorRevenue > out.revenue * 1.0001) throw new Invalid('fy ' + y.fy + ': major donor revenue exceeds revenue');
        return out;
    }).sort((a, b) => a.fy - b.fy);
    // Fundraising expenses come from the intake and describe the latest year only.
    years.slice(0, -1).forEach(y => { delete y.fundraisingExpenses; });
    return {
        submissionId: raw.submissionId, brand: raw.brand, sector: raw.sector,
        state, region: state ? REGION[state] : '', fyEndMonth: raw.fyEndMonth,
        test: raw.test === true, years,
    };
}

// The name as typed, made comparable: case, punctuation and spacing
// collapsed, and the words that differ between two ways of writing the same
// organisation dropped. Catches "Riverside Arts Center, Inc." and "riverside
// arts center"; the rest are merged by hand in the portal.
const NOISE = new Set(['the', 'inc', 'incorporated', 'llc', 'ltd', 'co', 'corp', 'corporation', 'of', 'and']);
function normaliseName(name) {
    return String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
        .split(' ').filter(w => w && !NOISE.has(w)).join(' ');
}
function orgKey(secret, brand, name) {
    return crypto.createHmac('sha256', secret).update(brand + '\n' + normaliseName(name)).digest('hex').slice(0, 32);
}
// The sending address, as a tag that can be compared but not read back.
function ipTag(secret, ip) {
    return crypto.createHmac('sha256', secret).update('ip\n' + ip).digest('hex').slice(0, 16);
}

// Test runs are dropped. The sender flags them, but anyone can leave a flag
// out, so known test clients are dropped by name too.
const TEST_CLIENTS = ['synthetic arts center', 'test arts'];
function isTestClient(name, extra) {
    const n = normaliseName(name);
    return !n || TEST_CLIENTS.concat(extra || []).map(normaliseName).includes(n);
}

// ---- percentiles ------------------------------------------------------------
const MIN_GROUP = 10;
const PCTS = [10, 25, 50, 75, 90];
function pct(sorted, p) {
    if (!sorted.length) return null;
    const i = (sorted.length - 1) * p / 100, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
function withDerived(y) {
    const out = Object.assign({}, y);
    if (y.fundraisingExpenses !== undefined && y.revenue) out.costToRaiseDollar = Math.min(1, y.fundraisingExpenses / y.revenue);
    if (y.newDonors !== undefined && y.donors) out.newDonorShare = Math.min(1, y.newDonors / y.donors);
    return out;
}

// Every peer group with at least MIN_GROUP organisations, per fiscal year:
// everyone; sector; sector × size band; sector × size band × region. Only
// these leave the store, and nothing in them belongs to one organisation.
// A figure is given only where MIN_GROUP organisations have it.
// Every group is within one brand (BENCHMARKING.md, decision 7): the brand's
// clients; then a sector of them; then sector and size band; then sector,
// size band and region. No group mixes brands, and there is no group across
// brands at all - whether one may exist is still Duke's decision. An
// organisation with no brand is left out rather than put in a group.
const LEVELS = ['brand', 'sector', 'sector_size', 'sector_size_region'];
function aggregate(orgs, years, opts = {}) {
    const min = opts.minGroup || MIN_GROUP;
    const byKey = new Map(orgs.map(o => [o.orgKey, o]));
    const groups = new Map();
    for (const y of years) {
        const o = byKey.get(y.orgKey);
        if (!o || !o.brand) continue;
        const band = sizeBand(y.revenue), row = withDerived(y);
        const keys = [['brand', '', '', '']];
        keys.push(['sector', o.sector, '', '']);
        if (band) keys.push(['sector_size', o.sector, band, '']);
        if (band && o.region) keys.push(['sector_size_region', o.sector, band, o.region]);
        for (const [level, sector, size, region] of keys) {
            const id = [o.brand, y.fy, level, sector, size, region].join('|');
            if (!groups.has(id)) groups.set(id, { brand: o.brand, fy: y.fy, level, sector, size, region, rows: [] });
            groups.get(id).rows.push(row);
        }
    }
    const out = [];
    for (const g of groups.values()) {
        if (g.rows.length < min) continue;
        const figures = {};
        for (const k of Object.keys(FIGURES).concat(Object.keys(DERIVED))) {
            if (k === 'majorThreshold' || k === 'fundraisingExpenses') continue;
            const vals = g.rows.map(r => r[k]).filter(v => typeof v === 'number').sort((a, b) => a - b);
            if (vals.length < min) continue;
            figures[k] = { n: vals.length };
            for (const p of PCTS) figures[k]['p' + p] = Math.round(pct(vals, p) * 10000) / 10000;
        }
        out.push({ brand: g.brand, fy: g.fy, level: g.level, sector: g.sector, size: g.size, region: g.region, orgs: g.rows.length, figures });
    }
    out.sort((a, b) => a.brand.localeCompare(b.brand) || b.fy - a.fy || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)
        || (a.sector + a.size + a.region).localeCompare(b.sector + b.size + b.region));
    return { minGroup: min, sizeBands: BANDS.map(b => b[1]), groups: out };
}

module.exports = {
    Invalid, SECTORS, REGION, FIGURES, MIN_GROUP, validateBenchmark, lastFullYear, normaliseName, orgKey, ipTag,
    isTestClient, sizeBand, aggregate, LEVELS,
};
