/*
 * stamp_version.js — put the current build stamp into mapper.js and
 * sector-selection.js.
 *
 *   node tools/stamp_version.js
 *
 * The diagnostics panel prints MAPPER_VERSION and MAPPER_BUILD so a run can
 * be tied to the code that produced it. That only works if the stamp moves
 * when the file does. It was being bumped by hand "on every push", which
 * meant in practice it sat unchanged across fifteen commits - and a log then
 * cannot say whether a browser is running today's file or one it cached a
 * month ago. That is not a cosmetic problem: it cost a round trip working out
 * whether a missing line in the summary meant a bug or a stale script.
 *
 * The serial is the number of commits that have touched any of the files the
 * page serves - mapper.js, the brand modules it loads and the templates they
 * fill - so it counts up on its own.
 *
 * Counting is only unique along one line of history. Two branches cut from the
 * same commit, each adding one change to a served file, both count the same
 * and both stamp the same serial - and with a brand being worked on in its own
 * session that is not a corner case, it is the normal shape of a week. Two
 * builds sharing a serial is the one failure this file exists to prevent, and
 * it is silent: the serial is the cache-buster on a 4.4MB deck template, so a
 * browser holding the first build's copy will not fetch the second's. The
 * client gets last week's template with this week's mapper.js and nothing says
 * so. Hence the check below - stamp only on top of origin/main.
 *
 * It is also the cache-buster: mapper.js hangs it off the pipeline's URL and
 * the pipeline hangs it off every module and template it fetches, so a browser
 * that has yesterday's 4.6MB template cached asks for a URL it has never seen
 * rather than serving it again. That only works if the serial moves when the
 * TEMPLATE moves, not only when mapper.js does - which is why the count is not
 * over mapper.js alone.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const file = path.join(__dirname, '..', 'mapper.js');
let src = fs.readFileSync(file, 'utf8');

// Everything the page fetches at run time, kept beside the check that the
// stamp is not stale so the two cannot disagree about what counts.
const SERVED = require('./served_files');

// Refuse to stamp a branch that does not already contain origin/main, because
// the serial it would compute has probably been used. Set STAMP_ANYWAY=1 to
// override, which is for stamping while offline and not for being in a hurry.
if (!process.env.STAMP_ANYWAY) {
    const git = (cmd, ok) => {
        try { return execSync('git ' + cmd, { cwd: path.join(__dirname, '..'),
            encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
        catch (e) { if (ok) return null; throw e; }
    };
    // A stale origin/main is as misleading as none, so refresh it first. A
    // failed fetch is reported rather than fatal: the check still means
    // something against the last known main, and being offline should not stop
    // a build.
    if (git('fetch origin main --quiet', true) === null) {
        console.error('warning: could not reach origin, checking against the main you last fetched');
    }
    const head = git('rev-parse HEAD', true);
    const main = git('rev-parse origin/main', true);
    if (!main) {
        console.error('warning: no origin/main to check against - stamping anyway');
    } else if (head !== main && git('merge-base --is-ancestor ' + main + ' HEAD', true) === null) {
        const behind = git('rev-list --count HEAD..' + main, true) || '?';
        console.error(
            '\nThis branch does not contain origin/main (' + behind + ' commit'
            + (behind === '1' ? '' : 's') + ' ahead of you).\n\n'
            + 'Stamping now would almost certainly reuse a serial another branch\n'
            + 'has already taken, and the serial is the cache-buster on the deck\n'
            + 'template - two builds sharing one means a browser keeps the older\n'
            + 'template and nothing reports it.\n\n'
            + '  git fetch origin main && git rebase origin/main\n\n'
            + 'then stamp again. STAMP_ANYWAY=1 overrides, for working offline.\n');
        process.exit(1);
    }
}

let serial;
try {
    serial = Number(execSync('git rev-list --count HEAD -- ' + SERVED.join(' '), {
        cwd: path.join(__dirname, '..'), encoding: 'utf8' }).trim()) + 1;
} catch (e) {
    serial = null;
}
if (!serial) { console.error('could not count commits for the served files'); process.exit(1); }

const now = new Date();
const pad = n => String(n).padStart(2, '0');
const build = now.getUTCFullYear() + '-' + pad(now.getUTCMonth() + 1) + '-' + pad(now.getUTCDate())
    + ' ' + pad(now.getUTCHours()) + ':' + pad(now.getUTCMinutes()) + ' UTC';
const version = 'STANDALONE s' + serial;

const before = src;
src = src.replace(/var MAPPER_BUILD\s*=\s*'[^']*';/, "var MAPPER_BUILD   = '" + build + "';");
src = src.replace(/var MAPPER_VERSION\s*=\s*'[^']*';/, "var MAPPER_VERSION = '" + version + "';");
if (src === before) { console.error('could not find the stamp in mapper.js'); process.exit(1); }

fs.writeFileSync(file, src);

// sector-selection.js carries the same stamp, and mapper.js warns in the
// console when the two differ: one of them is a cached copy. Stamped here by
// hand for a while it fell behind - s35 beside mapper.js's s363 - and every
// page load warned, so the warning that should mean a stale file meant
// nothing. Stamped together, check_stamp.js holds them equal.
const sectorFile = path.join(__dirname, '..', 'sector-selection.js');
let sector = fs.readFileSync(sectorFile, 'utf8');
const sectorBefore = sector;
sector = sector.replace(/var VERSION\s*=\s*'[^']*';/, () => "var VERSION = '" + version + "';");
sector = sector.replace(/var BUILD\s*=\s*'[^']*';/, () => "var BUILD   = '" + build + "';");
if (sector === sectorBefore) { console.error('could not find the stamp in sector-selection.js'); process.exit(1); }
fs.writeFileSync(sectorFile, sector);

console.log('stamped ' + version + ', built ' + build + ', in mapper.js and sector-selection.js');
