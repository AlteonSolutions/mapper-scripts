// Where runs and their events are kept.
//
//   memory  – in this process, for tests and local use. Gone on restart.
//   table   – Azure Table Storage, reached with the app's managed identity
//             (no key or connection string anywhere). TABLE_ENDPOINT is the
//             account's table endpoint, https://<account>.table.core.windows.net
//             (TABLE_CONNECTION_STRING instead, for Azurite on a laptop only)
//
// Both answer the same calls: six for runs, and the benchmark ones at the end.
// putRun takes the etag getRun returned and
// fails with a Conflict if the run changed in between, so two events of one
// run arriving at once on two replicas cannot lose each other's update.
'use strict';

const crypto = require('crypto');

class Conflict extends Error {}
class Duplicate extends Error {}

const pad = n => String(n).padStart(6, '0');
// An Int64 read back from Table Storage: a BigInt from this SDK, or a
// { value, type } pair from older ones.
const int64 = v => typeof v === 'bigint' ? Number(v)
    : (v && typeof v === 'object' && v.type === 'Int64') ? Number(v.value) : v;

function memoryStore() {
    const runs = new Map(), events = new Map(), staged = new Map(), orgs = new Map(), years = new Map();
    let tick = 0, published = null;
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
        // Benchmarks: see lib/bench.js. Nothing here refers to a run.
        async stageBenchmark(rec) { const id = 's' + (++tick); staged.set(id, clone(rec)); return id; },
        async listStaged() { return [...staged.entries()].map(([id, rec]) => ({ id, rec: clone(rec) })); },
        async deleteStaged(id) { staged.delete(id); },
        async getOrg(key) { return orgs.has(key) ? clone(orgs.get(key)) : null; },
        async putOrg(org) { orgs.set(org.orgKey, clone(org)); },
        async listOrgs() { return [...orgs.values()].map(clone); },
        async deleteOrg(key) { orgs.delete(key); years.delete(key); },
        async replaceYears(key, rows) { years.set(key, rows.map(r => Object.assign(clone(r), { orgKey: key }))); },
        async listYears() { return [].concat(...[...years.values()]).map(clone); },
        async putPublished(obj) { published = clone(obj); },
        async getPublished() { return published ? clone(published) : null; },
        // For tests.
        _dump() { return { runs: [...runs.values()].map(r => r.run), events: Object.fromEntries(events),
                           staged: [...staged.values()], orgs: [...orgs.values()], years: [...years.values()], published }; },
    };
}

function tableStore(endpoint, connectionString) {
    // Required here, not at the top: the memory store, which the suite uses,
    // needs neither package installed.
    const { TableClient } = require('@azure/data-tables');
    let table;
    if (connectionString) {
        // Local only: Azurite, the storage emulator, which takes no Entra
        // sign-in. Never set in Azure.
        const opts = { allowInsecureConnection: true };
        table = name => TableClient.fromConnectionString(connectionString, name, opts);
    } else {
        const { DefaultAzureCredential } = require('@azure/identity');
        const cred = new DefaultAzureCredential();
        table = name => new TableClient(endpoint, name, cred);
    }
    const runsT = table('monitorRuns'), eventsT = table('monitorEvents');
    // Benchmarks. Separate tables, and none of them holds a run id, a name
    // or an email. Staged records wait for the nightly job, which moves them
    // all at once, so a benchmark row's write time is the job's, not a run's.
    const stagedT = table('benchStaging'), orgsT = table('benchOrgs'), yearsT = table('benchYears'), pubT = table('benchPublished');
    const CHUNK = 30000;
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
            for (const t of [runsT, eventsT, stagedT, orgsT, yearsT, pubT]) {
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
        async stageBenchmark(rec) {
            const id = Date.now().toString(36) + crypto.randomBytes(6).toString('hex');
            await stagedT.createEntity({ partitionKey: 'stage', rowKey: id, body: JSON.stringify(rec) });
            return id;
        },
        async listStaged() {
            const out = [];
            for await (const e of stagedT.listEntities({ queryOptions: { filter: "PartitionKey eq 'stage'" } })) out.push({ id: e.rowKey, rec: JSON.parse(e.body) });
            return out;
        },
        async deleteStaged(id) { try { await stagedT.deleteEntity('stage', id); } catch (e) { if (status(e) !== 404) throw e; } },
        async getOrg(key) {
            try { const e = await orgsT.getEntity('org', key); return JSON.parse(e.body); }
            catch (e) { if (status(e) === 404) return null; throw e; }
        },
        async putOrg(org) { await orgsT.upsertEntity({ partitionKey: 'org', rowKey: org.orgKey, body: JSON.stringify(org) }, 'Replace'); },
        async listOrgs() {
            const out = [];
            for await (const e of orgsT.listEntities({ queryOptions: { filter: "PartitionKey eq 'org'" } })) out.push(JSON.parse(e.body));
            return out;
        },
        async deleteOrg(key) {
            if (!/^[0-9a-f]{32}$/.test(key)) return;
            await this.replaceYears(key, []);
            try { await orgsT.deleteEntity('org', key); } catch (e) { if (status(e) !== 404) throw e; }
        },
        async replaceYears(key, rows) {
            if (!/^[0-9a-f]{32}$/.test(key)) throw new Error('bad org key');
            const keep = new Set(rows.map(r => String(r.fy)));
            for (const r of rows) {
                const { orgKey, ...rest } = r;
                await yearsT.upsertEntity({ partitionKey: key, rowKey: String(r.fy), body: JSON.stringify(rest) }, 'Replace');
            }
            for await (const e of yearsT.listEntities({ queryOptions: { filter: `PartitionKey eq '${key}'`, select: ['RowKey'] } }))
                if (!keep.has(e.rowKey)) { try { await yearsT.deleteEntity(key, e.rowKey); } catch (x) { if (status(x) !== 404) throw x; } }
        },
        async listYears() {
            const out = [];
            for await (const e of yearsT.listEntities()) out.push(Object.assign(JSON.parse(e.body), { orgKey: e.partitionKey }));
            return out;
        },
        // The published percentiles, in pieces: a property holds at most 64 KB.
        async putPublished(obj) {
            const s = JSON.stringify(obj), parts = Math.max(1, Math.ceil(s.length / CHUNK));
            const e = { partitionKey: 'pub', rowKey: 'benchmarks', parts };
            for (let i = 0; i < parts; i++) e['p' + i] = s.slice(i * CHUNK, (i + 1) * CHUNK);
            await pubT.upsertEntity(e, 'Replace');
        },
        async getPublished() {
            try {
                const e = await pubT.getEntity('pub', 'benchmarks');
                let s = ''; for (let i = 0; i < int64(e.parts); i++) s += e['p' + i] || '';
                return JSON.parse(s);
            } catch (e) { if (status(e) === 404) return null; throw e; }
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
