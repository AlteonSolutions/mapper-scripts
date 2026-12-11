/*
 * stamp_version.js — put the current build stamp into mapper.js.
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
 * The serial is the number of commits that have touched mapper.js, so it
 * counts up on its own and two different builds cannot share one.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const file = path.join(__dirname, '..', 'mapper.js');
let src = fs.readFileSync(file, 'utf8');

let serial;
try {
    serial = Number(execSync('git rev-list --count HEAD -- mapper.js', {
        cwd: path.join(__dirname, '..'), encoding: 'utf8' }).trim()) + 1;
} catch (e) {
    serial = null;
}
if (!serial) { console.error('could not count commits for mapper.js'); process.exit(1); }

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
console.log('stamped ' + version + ', built ' + build);
