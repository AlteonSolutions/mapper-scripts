/*
 * check_stamp.js — did this change move the build serial past main's?
 *
 *   node tools/check_stamp.js
 *
 * The serial is the cache-buster on a 4.4MB deck template. Two builds sharing
 * one means a browser keeps the older template and nothing anywhere reports
 * it, which is the quietest way this project can break a client's deck.
 *
 * stamp_version.js refuses to stamp a branch that is behind main, which stops
 * the obvious way to collide. It does not stop the one that happens after
 * GitHub blocks a merge: the branch gets rebased, nobody thinks to stamp
 * again - there is no reason they would - and it merges carrying a serial the
 * branch that overtook it has already used.
 *
 * So this is the invariant, checked on every pull request. It is not that the
 * stamp is exactly right: the stamp commit itself touches a served file, so
 * the count it would compute moves again the moment it is written, and no
 * equality holds. It is only that the serial has gone past main's, which is
 * all that is needed for two builds never to share one.
 */
'use strict';
const { execSync } = require('child_process');
const path = require('path');
const SERVED = require('./served_files');
const ROOT = path.join(__dirname, '..');

const BASE = process.env.STAMP_BASE || 'origin/main';
const git = (cmd, ok) => {
    try {
        return execSync('git ' + cmd, { cwd: ROOT, encoding: 'utf8',
                                        stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch (e) { if (ok) return null; throw e; }
};
const serialOf = (src, where) => {
    const m = /STANDALONE s(\d+)/.exec(src || '');
    if (!m) { console.log('FAIL no build serial in mapper.js ' + where); process.exit(1); }
    return Number(m[1]);
};

// Only ever shallow-fetch a clone that is already shallow - which means CI,
// whose checkout is depth 1 and which never stamps.
//
// Doing it unconditionally truncates a full clone to a single commit, and the
// serial is a count of commits: the stamper then computes s3 instead of s362
// and the next build claims to be the third this project has ever produced.
// That is this check creating, in one command, a worse version of the fault
// it exists to prevent.
const shallow = git('rev-parse --is-shallow-repository', true) === 'true';
if (git('fetch ' + (shallow ? '--depth=1 ' : '') + 'origin main --quiet', true) === null) {
    console.log('note: could not reach origin, checking against the main last fetched');
}
const base = git('rev-parse ' + BASE, true);
if (!base) {
    console.log('no ' + BASE + ' to compare against - nothing to check');
    process.exit(0);
}

const head = git('rev-parse HEAD');
if (head === base) {
    console.log('this is ' + BASE + ' - nothing to check');
    process.exit(0);
}

const changed = (git('diff --name-only ' + base + ' HEAD -- ' + SERVED.join(' '), true) || '')
    .split('\n').filter(Boolean);
if (!changed.length) {
    console.log('no served file changed - the serial does not need to move');
    process.exit(0);
}

const ours = serialOf(git('show HEAD:mapper.js'), 'on this branch');
const theirs = serialOf(git('show ' + base + ':mapper.js'), 'on ' + BASE);

console.log('served files changed:\n  ' + changed.join('\n  '));
console.log('serial here s%d, on %s s%d', ours, BASE, theirs);

// The two files carry one stamp: mapper.js warns in the console when they
// differ, and that warning has to mean a stale cached copy, not a stamp that
// only reached one of them.
const sectorStamp = (/var VERSION\s*=\s*'([^']*)'/.exec(git('show HEAD:sector-selection.js', true) || '') || [])[1];
const mapperStamp = (/var MAPPER_VERSION\s*=\s*'([^']*)'/.exec(git('show HEAD:mapper.js') || '') || [])[1];
if (sectorStamp !== mapperStamp) {
    console.log('\nFAIL sector-selection.js is stamped %s but mapper.js %s.\n\n'
        + 'The page warns whenever the two differ. Stamp both with\n\n'
        + '  node tools/stamp_version.js\n\n'
        + 'then commit the stamp and push again.\n', sectorStamp, mapperStamp);
    process.exit(1);
}

if (ours > theirs) {
    console.log('\nok - the serial moved past %s, and both files carry it', BASE);
    process.exit(0);
}

console.log(
    '\nThis changes a file the page fetches but its serial is not past %s.\n\n'
    + 'Most likely the branch was rebased after being stamped, and main took\n'
    + 's%d in the meantime. Shipping it means two different builds sharing a\n'
    + 'serial, so a browser holding the other one keeps a stale deck template\n'
    + 'and nothing reports it.\n\n'
    + '  node tools/stamp_version.js\n\n'
    + 'then commit the stamp and push again.\n', BASE, theirs);
process.exit(1);
