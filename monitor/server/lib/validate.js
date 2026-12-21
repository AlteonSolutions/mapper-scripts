// Validation of one event, to the contract in monitor/EVENTS.md.
//
// Browsers on clients' pages send these and nothing authenticates them, so
// everything is checked, cut to its limit and stripped of control
// characters, and anything not in the contract is dropped rather than stored.
'use strict';

const TYPES = new Set(['started', 'stage', 'warning', 'finished', 'failed', 'abandoned']);
const BRANDS = new Set(['alford', 'hf', 'sw', 'databasey']);
const SOURCES = new Set(['cloud', 'pa']);
const STAGES = new Set(['entries', 'datafile', 'numbers', 'prospecting', 'template', 'template-done',
    'maps-sent', 'maps-back', 'maps-none', 'deck', 'modeling', 'fallback']);
const OUTCOMES = new Set(['ok', 'ok_with_warnings', 'fallback']);
const FILE_KINDS = new Set(['deck', 'prospecting', 'modeling', 'map', 'datafile']);
const SUBMISSION_ID = /^\d{13}-[a-z0-9]{1,12}$/;
const SERIAL = /^[A-Za-z0-9 ._-]{1,40}$/;
const REPORT_MAX = 30000;

class Invalid extends Error {}

// Control characters out (tabs and newlines kept only where asked), then cut.
function text(v, max, multiline) {
    if (v == null) return '';
    if (typeof v !== 'string') throw new Invalid('expected text');
    const re = multiline ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
    v = v.replace(re, '');
    return v.length > max ? v.slice(0, max - 1) + '\u2026' : v;
}
function count(v, field) {
    if (v === undefined) return undefined;
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 1e12) throw new Invalid(field + ' must be a non-negative number');
    return v;
}
function oneOf(set, v, field) {
    if (!set.has(v)) throw new Invalid(field + ' is not one of the allowed values');
    return v;
}

function validate(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Invalid('body must be a JSON object');
    if (raw.v !== 1) throw new Invalid('v must be 1');
    const ev = {
        v: 1,
        type: oneOf(TYPES, raw.type, 'type'),
        brand: oneOf(BRANDS, raw.brand, 'brand'),
        source: oneOf(SOURCES, raw.source, 'source'),
    };
    if (typeof raw.submissionId !== 'string' || !SUBMISSION_ID.test(raw.submissionId)) throw new Invalid('submissionId');
    ev.submissionId = raw.submissionId;
    if (typeof raw.serial !== 'string' || !SERIAL.test(raw.serial)) throw new Invalid('serial');
    ev.serial = raw.serial;
    if (typeof raw.ts !== 'string' || raw.ts.length > 40 || isNaN(Date.parse(raw.ts))) throw new Invalid('ts');
    ev.ts = raw.ts;
    ev.at = count(raw.at, 'at');
    if (ev.at === undefined || ev.at > 864e5) throw new Invalid('at');
    if (!Number.isInteger(raw.seq) || raw.seq < 0 || raw.seq > 100000) throw new Invalid('seq');
    ev.seq = raw.seq;

    switch (ev.type) {
    case 'started': {
        const c = raw.client || {};
        if (typeof c !== 'object') throw new Invalid('client');
        ev.client = { name: text(c.name, 200), email: text(c.email, 254) };
        ev.analysisType = text(raw.analysisType, 60);
        ev.archiveFolder = text(raw.archiveFolder, 400);
        ev.page = text(raw.page, 300);
        ev.userAgent = text(raw.userAgent, 300);
        break;
    }
    case 'stage':
        ev.stage = oneOf(STAGES, raw.stage, 'stage');
        for (const k of ['addresses', 'donors', 'seconds', 'estimateSeconds']) {
            const n = count(raw[k], k);
            if (n !== undefined) ev[k] = n;
        }
        break;
    case 'warning':
        ev.label = text(raw.label, 200);
        ev.detail = text(raw.detail, 1000);
        break;
    case 'finished':
        ev.outcome = oneOf(OUTCOMES, raw.outcome, 'outcome');
        ev.warnings = count(raw.warnings, 'warnings') || 0;
        if (raw.files !== undefined && !Array.isArray(raw.files)) throw new Invalid('files');
        ev.files = (raw.files || []).slice(0, 8).map(f => ({
            kind: oneOf(FILE_KINDS, f && f.kind, 'files.kind'),
            bytes: count(f.bytes, 'files.bytes') || 0,
        }));
        ev.report = text(raw.report, REPORT_MAX, true);
        break;
    case 'failed':
        ev.label = text(raw.label, 200);
        ev.detail = text(raw.detail, 1000);
        ev.stage = raw.stage ? oneOf(STAGES, raw.stage, 'stage') : '';
        ev.report = text(raw.report, REPORT_MAX, true);
        break;
    case 'abandoned':
        ev.stage = raw.stage ? oneOf(STAGES, raw.stage, 'stage') : '';
        ev.report = text(raw.report, REPORT_MAX, true);
        break;
    }
    return ev;
}

module.exports = { validate, Invalid, STAGES, BRANDS };
