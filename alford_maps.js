/*
 * alford_maps.js — the four donor maps, fetched from the heat-map service.
 *
 * The maps are the one deliverable the browser cannot build on its own: they
 * need a geocoder and a tile server. The service that already does this for the
 * Power Automate flow grew a second entry point for exactly this case - the CSV
 * goes up in the request body and the rendered PNGs come back in the response,
 * because a browser shares no filesystem with that service.
 *
 * So this file is only a carrier. It turns the two donor tables computeAnalytics
 * already produced into the CSV that service reads, posts them, and hands back
 * the bytes the deck wants. Nothing about the maps themselves is decided here.
 *
 * Donor names and home addresses are in that request body. The service provides
 * neither TLS nor authentication on its own, so the endpoint is configuration
 * with no default: a run that is not told where to post simply gets no maps, and
 * the deck drops its four map slides the way the macro always did.
 */
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.AlfordMaps = factory(root);
}(typeof self !== 'undefined' ? self : this, function (root) {

    // Geocoding a large file is minutes of work, not seconds: a client with
    // 12,000 addresses spends most of it waiting on the Census batch endpoint.
    // The cap is here so a hung service eventually reports instead of leaving
    // the run with no maps and no reason.
    var DEFAULT_TIMEOUT_MS = 20 * 60 * 1000;

    var FILE_KEYS = ['all', 'major', 'regional', 'local', 'interactive'];

    // ---- CSV ---------------------------------------------------------------
    // The service reads the columns positionally - ID, Name, Street, City,
    // State, Zip, Giving - and sniffs the delimiter from the first 1024 bytes,
    // so the header has to be there and has to be comma delimited.
    function cell(v) {
        if (v === null || v === undefined) return '';
        // Numbers go out bare. parse_giving copes with "$1,234" too, but a
        // thousands separator in an unquoted field is a column break, and
        // quoting every amount is a lot of bytes to send for no gain.
        if (typeof v === 'number') return isFinite(v) ? String(v) : '';
        var s = String(v);
        if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
    }

    // Columns 0 and 1 of the donor tables are the constituent ID and the donor's
    // name, and the service reads neither: parse_addresses takes columns 2 to 6
    // and throws the rest away, and even the interactive map's popups show the
    // address rather than who lives there. So the names do not go. What leaves
    // the browser is addresses and amounts against a row number, which is the
    // least that still produces the same maps.
    //
    // The columns stay seven wide because the service reads them by position.
    function toCsv(table) {
        if (!table || !table.rows || !table.rows.length) return null;
        var head = (table.columns || []).slice();
        head[0] = 'Row';
        head[1] = 'Name withheld';
        var lines = [head.map(cell).join(',')];
        for (var i = 0; i < table.rows.length; i++) {
            var r = table.rows[i].slice();
            r[0] = i + 1;
            r[1] = '';
            lines.push(r.map(cell).join(','));
        }
        return lines.join('\n');
    }

    // Could the service place any of these donors at all? It reads the street,
    // city, state and ZIP at columns 2 to 5, and needs a street, or a ZIP, or a
    // city and state together. This asks the same question of the whole table.
    function hasAnyAddress(table) {
        if (!table || !table.rows) return false;
        for (var i = 0; i < table.rows.length; i++) {
            var r = table.rows[i];
            var street = String(r[2] == null ? '' : r[2]).trim();
            var city = String(r[3] == null ? '' : r[3]).trim();
            var state = String(r[4] == null ? '' : r[4]).trim();
            var zip = String(r[5] == null ? '' : r[5]).trim();
            if (street || zip || (city && state)) return true;
        }
        return false;
    }

    // ---- base64 ------------------------------------------------------------
    // atob in the browser, Buffer under Node, so the tests and the real run
    // decode the same response the same way.
    function fromBase64(s) {
        if (typeof atob === 'function') {
            var bin = atob(s);
            var out = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        }
        if (typeof Buffer !== 'undefined') {
            var b = Buffer.from(s, 'base64');
            return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
        }
        throw new Error('no base64 decoder available');
    }

    // ---- endpoint ----------------------------------------------------------
    // Either the service root or the endpoint itself is accepted, since the
    // one that gets configured is whichever the deployment hands out.
    function endpoint(url) {
        var u = String(url || '').trim().replace(/\/+$/, '');
        if (!u) return null;
        if (/\/api\/generate$/.test(u)) return u;
        return u + '/api/generate';
    }

    // ---- the call ----------------------------------------------------------
    // result  what computeAnalytics returned - allDonors and majorDonors off it
    // config  { url, token, orgName, centerCity, centerState, centerZip,
    //           centerLat, centerLon, headers, timeoutMs }
    // onStep  optional progress callback
    //
    // Resolves to { files: {all, major, regional, local, interactive} as
    // Uint8Arrays, center, precision, timings, addressesProcessed }.
    // Rejects with a reason worth showing; the caller decides whether a run
    // without maps is still a run, and for the deck it is.
    function generate(result, config, onStep) {
        var step = onStep || function () {};
        var url = endpoint(config && config.url);
        if (!url) return Promise.reject(new Error('no map service is configured'));

        var donors = toCsv(result && result.allDonors);
        if (!donors) return Promise.reject(new Error('there are no donor addresses to map'));

        // A client whose export carries no address columns at all reaches here
        // with a full donor list and nothing to place any of them by. Asking
        // anyway costs a round trip - fifty seconds on one real client, most of
        // it waking the service - to be told what is already visible here, and
        // the answer comes back as "No valid addresses found", which reads like
        // the service broke rather than like the data having no addresses in
        // it. The service reads columns 2 to 5 and needs a street, a ZIP, or a
        // city and state; if not one donor has any of those, say so and stop.
        if (!hasAnyAddress(result.allDonors)) {
            return Promise.reject(new Error(
                'none of the ' + result.allDonors.rows.length
                + ' donors have an address, so there is nothing to map'));
        }
        var major = toCsv(result && result.majorDonors);

        var body = { donors_csv: donors };
        if (major) body.major_donors_csv = major;
        // Without an org name the service cannot look up the headquarters, and
        // centering falls back to wherever the donors happen to be densest -
        // which for a national org is usually not where the org is.
        if (config.orgName) body.org_name = config.orgName;
        if (config.centerZip) body.center_zip = config.centerZip;
        if (config.centerCity) body.center_city = config.centerCity;
        if (config.centerState) body.center_state = config.centerState;
        if (config.centerLat !== undefined && config.centerLat !== null) body.center_lat = config.centerLat;
        if (config.centerLon !== undefined && config.centerLon !== null) body.center_lon = config.centerLon;

        var rows = result.allDonors.rows.length;
        step('Sending ' + rows + ' donor addresses to the map service', { stage: 'maps-sent', addresses: rows });

        var headers = { 'Content-Type': 'application/json' };
        // The service refuses the generate endpoints without this once it is
        // reachable over a network. A token carried by a page is a weak secret -
        // anyone who can open the page can read it - so it is worth no more than
        // the ability to ask this one service for maps, and it should be
        // rotatable without touching anything else.
        if (config.token) headers.Authorization = 'Bearer ' + config.token;
        if (config.headers) {
            Object.keys(config.headers).forEach(function (k) { headers[k] = config.headers[k]; });
        }

        var ctl = typeof AbortController === 'function' ? new AbortController() : null;
        var timeout = config.timeoutMs || DEFAULT_TIMEOUT_MS;
        var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeout) : null;

        var fetchFn = (root && root.fetch) || (typeof fetch === 'function' ? fetch : null);
        if (!fetchFn) return Promise.reject(new Error('this runtime has no fetch'));

        var opts = { method: 'POST', headers: headers, body: JSON.stringify(body) };
        if (ctl) opts.signal = ctl.signal;

        return fetchFn(url, opts).then(function (r) {
            // The failure path answers with JSON too, so the reason the service
            // gives is worth more than the status code on its own.
            return r.text().then(function (text) {
                var data = null;
                try { data = JSON.parse(text); } catch (e) { /* not JSON */ }
                if (!r.ok || !data || data.success === false) {
                    var why = data && data.error ? data.error
                            : 'the map service answered ' + r.status
                              + (text ? ' (' + text.slice(0, 200) + ')' : '');
                    throw new Error(why);
                }
                return data;
            });
        }).then(function (data) {
            var files = {};
            var got = [];
            FILE_KEYS.forEach(function (k) {
                if (data.files && data.files[k]) {
                    files[k] = fromBase64(data.files[k]);
                    got.push(k);
                }
            });
            if (!got.length) throw new Error('the map service returned no files');

            var where = data.center && data.center.city
                ? data.center.city + (data.center.state ? ', ' + data.center.state : '')
                  + (data.center.source ? ' (' + data.center.source + ')' : '')
                : 'donor density';
            step(got.length + ' maps back, centred on ' + where, { stage: 'maps-back', timings: data.timings || null });

            return {
                files: files,
                center: data.center || null,
                precision: data.precision || null,
                timings: data.timings || null,
                addressesProcessed: data.addresses_processed,
                totalAddresses: data.total_addresses
            };
        }).catch(function (err) {
            if (err && err.name === 'AbortError') {
                throw new Error('the map service did not answer within '
                                + Math.round(timeout / 60000) + ' minutes');
            }
            throw err;
        }).then(function (out) {
            if (timer) clearTimeout(timer);
            return out;
        }, function (err) {
            if (timer) clearTimeout(timer);
            throw err;
        });
    }

    return {
        generate: generate,
        toCsv: toCsv,
        endpoint: endpoint,
        fromBase64: fromBase64,
        FILE_KEYS: FILE_KEYS,
        DEFAULT_TIMEOUT_MS: DEFAULT_TIMEOUT_MS
    };
}));
