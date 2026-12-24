// Where runs and their events are kept.
//
//   memory  – in this process, for tests and local use. Gone on restart.
//   table   – Azure Table Storage, reached with the app's managed identity
//             (no key or connection string anywhere). TABLE_ENDPOINT is the
//             account's table endpoint, https://<account>.table.core.windows.net
//             (TABLE_CONNECTION_STRING instead, for Azurite on a laptop only)
//
// Both answer the same six calls. putRun takes the etag getRun returned and
// fails with a Conflict if the run changed in between, so two events of one
// run arriving at once on two replicas cannot lose each other's update.
'use strict';

class Conflict extends Error {}
class Duplicate extends Error {}

const pad = n => String(n).padStart(6, '0');
// An Int64 read back from Table Storage: a BigInt from this SDK, or a
// { value, type } pair from older ones.
const int64 = v => typeof v === 'bigint' ? Number(v)
    : (v && typeof v === 'object' && v.type === 'Int64') ? Number(v.value) : v;

function memoryStore() {
    const runs = new Map(), events = new Map();
    let tick = 0;
    const clone = o => JSON.parse(JSON.stringify(o));
    return {
        kind: 'memory',
        async init() {},
        async getRun(id) {
            const r = runs.get(id);
            return r ? { run: clone(r.run), etag: r.etag } : null;
        },
        async putRun(run, etag) {
            const cur = runs.get(run.submissionId);
            if ((cur ? cur.etag : null) !== etag) throw new Conflict('run changed');
            runs.set(run.submissionId, { run: clone(run), etag: 'e' + (++tick) });
        },
        async listRuns(sinceMs) {
            return [...runs.values()].map(r => clone(r.run)).filter(r => r.startedAt >= sinceMs);
        },
        async addEvent(id, ev, receivedAt) {
            const list = events.get(id) || [];
            if (list.some(e => e.seq === ev.seq)) throw new Duplicate();
            list.push(Object.assign({ receivedAt }, clone(ev)));
            events.set(id, list);
        },
        async listEvents(id) {
            return (events.get(id) || []).slice().sort((a, b) => a.seq - b.seq);
        },
        async deleteEvents(id) { events.delete(id); },
        // For tests.
        _dump() { return { runs: [...runs.values()].map(r => r.run), events: Object.fromEntries(events) }; },
    };
}

function tableStore(endpoint, connectionString) {
    // Required here, not at the top: the memory store, which the suite uses,
    // needs neither package installed.
    const { TableClient } = require('@azure/data-tables');
    let runsT, eventsT;
    if (connectionString) {
        // Local only: Azurite, the storage emulator, which takes no Entra
        // sign-in. Never set in Azure.
        const opts = { allowInsecureConnection: true };
        runsT = TableClient.fromConnectionString(connectionString, 'monitorRuns', opts);
        eventsT = TableClient.fromConnectionString(connectionString, 'monitorEvents', opts);
    } else {
        const { DefaultAzureCredential } = require('@azure/identity');
        const cred = new DefaultAzureCredential();
        runsT = new TableClient(endpoint, 'monitorRuns', cred);
        eventsT = new TableClient(endpoint, 'monitorEvents', cred);
    }
    const PK = 'run';
    const status = e => e && (e.statusCode || (e.response && e.response.status));

    function toRun(e) {
        const r = {};
        for (const k of Object.keys(e)) {
            if (k === 'partitionKey' || k === 'rowKey' || k === 'etag' || k === 'timestamp' || k.endsWith('@odata.type')) continue;
            r[k] = int64(e[k]);
        }
        // Table Storage keeps no null; absent means null here.
        for (const k of ['durationMs', 'endedAt', 'mapsAddresses', 'mapsDonors', 'mapsSeconds', 'mapsEstimate'])
            if (r[k] === undefined) r[k] = null;
        return r;
    }
    function toEntity(run) {
        const e = { partitionKey: PK, rowKey: run.submissionId };
        // Times are milliseconds, too big for the Int32 an unmarked whole
        // number is stored as, so they are marked Int64.
        for (const [k, v] of Object.entries(run)) {
            if (v === null || v === undefined) continue;
            e[k] = (Number.isInteger(v) && Math.abs(v) > 2147483647) ? { value: String(v), type: 'Int64' } : v;
        }
        return e;
    }

    return {
        kind: 'table',
        async init() {
            for (const t of [runsT, eventsT]) {
                try { await t.createTable(); } catch (e) { if (status(e) !== 409) throw e; }
            }
        },
        async getRun(id) {
            try {
                const e = await runsT.getEntity(PK, id);
                return { run: toRun(e), etag: e.etag };
            } catch (e) { if (status(e) === 404) return null; throw e; }
        },
        async putRun(run, etag) {
            try {
                if (etag) await runsT.updateEntity(toEntity(run), 'Replace', { etag });
                else await runsT.createEntity(toEntity(run));
            } catch (e) {
                if (status(e) === 412 || status(e) === 409) throw new Conflict('run changed');
                throw e;
            }
        },
        async listRuns(sinceMs) {
            const out = [];
            const it = runsT.listEntities({ queryOptions: { filter: `PartitionKey eq '${PK}' and startedAt ge ${Math.floor(sinceMs)}L` } });
            for await (const e of it) out.push(toRun(e));
            return out;
        },
        async addEvent(id, ev, receivedAt) {
            const { report, ...rest } = ev;
            try {
                await eventsT.createEntity({ partitionKey: id, rowKey: pad(ev.seq),
                                             receivedAt: { value: String(receivedAt), type: 'Int64' },
                                             body: JSON.stringify(rest), report: report || '' });
            } catch (e) { if (status(e) === 409) throw new Duplicate(); throw e; }
        },
        async listEvents(id) {
            const out = [];
            if (!/^\d{13}-[a-z0-9]{1,12}$/.test(id)) return out;
            for await (const e of eventsT.listEntities({ queryOptions: { filter: `PartitionKey eq '${id}'` } })) {
                const ev = Object.assign({ receivedAt: int64(e.receivedAt) }, JSON.parse(e.body));
                if (e.report) ev.report = e.report;
                out.push(ev);
            }
            return out.sort((a, b) => a.seq - b.seq);
        },
        async deleteEvents(id) {
            if (!/^\d{13}-[a-z0-9]{1,12}$/.test(id)) return;
            const keys = [];
            for await (const e of eventsT.listEntities({ queryOptions: { filter: `PartitionKey eq '${id}'`, select: ['RowKey'] } }))
                keys.push(e.rowKey);
            for (const k of keys) {
                try { await eventsT.deleteEntity(id, k); } catch (e) { if (status(e) !== 404) throw e; }
            }
        },
    };
}

function makeStore(cfg) {
    if (cfg.store === 'table') {
        if (!cfg.tableEndpoint && !cfg.tableConnectionString) throw new Error('STORE=table needs TABLE_ENDPOINT');
        return tableStore(cfg.tableEndpoint, cfg.tableConnectionString);
    }
    return memoryStore();
}

module.exports = { makeStore, memoryStore, Conflict, Duplicate };
