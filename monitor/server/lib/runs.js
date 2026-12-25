// What a run is, built up one event at a time. Store-agnostic: the memory
// store and the Table Storage store both keep runs as the flat objects made
// here, so the rules in monitor/EVENTS.md ("What the receiver makes of them")
// live in one place.
'use strict';

const FINAL = new Set(['ok', 'ok_with_warnings', 'fallback', 'failed']);

function newRun(ev, receivedAt) {
    return {
        submissionId: ev.submissionId,
        brand: ev.brand, serial: ev.serial, source: ev.source,
        status: 'running', stage: '', stageSeq: -1,
        // The run's start on the receiver's clock: when this first event
        // arrived, less how far into the run the browser says it was.
        startedAt: receivedAt - ev.at,
        lastEventAt: receivedAt, lastSeq: -1, eventCount: 0, warnings: 0,
        clientName: '', clientEmail: '', analysisType: '', archiveFolder: '', page: '', userAgent: '',
        durationMs: null, endedAt: null, endSeq: -1, abandonedBy: '',
        errorLabel: '', errorDetail: '', endStage: '',
        mapsAddresses: null, mapsDonors: null, mapsSeconds: null, mapsEstimate: null,
        files: '[]',
    };
}

// Apply one event that has already been stored (so is not a duplicate).
function apply(run, ev, receivedAt) {
    run.eventCount++;
    run.lastEventAt = Math.max(run.lastEventAt || 0, receivedAt);
    run.lastSeq = Math.max(run.lastSeq, ev.seq);
    run.serial = run.serial || ev.serial;
    switch (ev.type) {
    case 'started':
        run.clientName = ev.client.name; run.clientEmail = ev.client.email;
        run.analysisType = ev.analysisType; run.archiveFolder = ev.archiveFolder;
        run.page = ev.page; run.userAgent = ev.userAgent;
        run.startedAt = Math.min(run.startedAt, receivedAt - ev.at);
        break;
    case 'stage':
        if (ev.seq > run.stageSeq) { run.stage = ev.stage; run.stageSeq = ev.seq; }
        if (ev.stage === 'maps-sent' && ev.addresses !== undefined) run.mapsAddresses = ev.addresses;
        if (ev.stage === 'maps-back') {
            if (ev.donors !== undefined) run.mapsDonors = ev.donors;
            if (ev.seconds !== undefined) run.mapsSeconds = ev.seconds;
            if (ev.estimateSeconds !== undefined) run.mapsEstimate = ev.estimateSeconds;
        }
        break;
    case 'warning':
        run.warnings++;
        break;
    case 'finished':
    case 'failed':
        // A real ending settles the run, over a guess that it was abandoned
        // and over an earlier ending with a lower seq.
        if (run.status === 'running' || run.status === 'abandoned' || ev.seq > run.endSeq) {
            run.status = ev.type === 'failed' ? 'failed' : ev.outcome;
            run.endSeq = ev.seq; run.durationMs = ev.at; run.endedAt = receivedAt; run.abandonedBy = '';
            if (ev.type === 'failed') {
                run.errorLabel = ev.label; run.errorDetail = ev.detail; run.endStage = ev.stage || run.stage;
            } else {
                run.files = JSON.stringify(ev.files || []);
                run.endStage = run.stage;
            }
        }
        break;
    case 'abandoned':
        if (run.status === 'running') {
            run.status = 'abandoned'; run.abandonedBy = 'pagehide'; run.endSeq = ev.seq;
            run.durationMs = ev.at; run.endedAt = receivedAt; run.endStage = ev.stage || run.stage;
        }
        break;
    }
    return run;
}

// A run nobody has heard from in staleMs: the tab is gone without a word,
// or the browser died. Marked, not deleted; a late real ending still wins.
function sweepStale(run, now, staleMs) {
    if (run.status !== 'running' || now - run.lastEventAt < staleMs) return false;
    run.status = 'abandoned'; run.abandonedBy = 'timeout';
    run.endedAt = run.lastEventAt; run.durationMs = run.lastEventAt - run.startedAt; run.endStage = run.stage;
    return true;
}

// A run past the retention period keeps what the dashboard counts and loses
// what says whose it was (Duke, 24 Dec 2026: strip, never delete, so the
// dashboard can show all time). Its events, which hold the diagnostics
// report, are deleted beside this.
const IDENTIFYING = ['clientName', 'clientEmail', 'archiveFolder', 'page', 'userAgent', 'errorDetail', 'ipTag'];
function stripRun(run, now) {
    for (const k of IDENTIFYING) run[k] = '';
    run.strippedAt = now;
    return run;
}

module.exports = { stripRun, newRun, apply, sweepStale, FINAL };
