/*
 * deckchecks.js — every deck the suite builds, put through the file checks.
 *
 *   node test/alford/deckchecks.js
 *
 * packagecheck.js (will Office open it without a repair prompt) and
 * charthygiene.js (does PowerPoint draw what we meant) each exist because a
 * delivered deck broke the rule they check. Both take a file as an argument,
 * so CI left them out - and with them, every deck it builds went unchecked
 * for both, except HF's handed-over deck in hfbrowser.js, which gets the
 * package check only.
 *
 * This builds each brand's decks the way its own test does - hfdeck.js for
 * Hey Fundraiser!, alfordfill.js for Alford - and runs both checks on every
 * one. A brand added to the pilot adds its build here.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'deckchecks-'));
const BUILDS = [
    { brand: 'Hey Fundraiser!', script: 'hfdeck.js', decks: 2 },
    { brand: 'Hey Fundraiser!, compared with peers', script: 'hfcompare.js', decks: 5 },
    { brand: 'Alford', script: 'alfordfill.js', decks: 4 },
    { brand: 'Alford, compared with peers', script: 'alfordcompare.js', decks: 5 },
];
const CHECKS = ['packagecheck.js', 'charthygiene.js'];

let pass = 0, fail = 0;
function check(what, ok, detail) {
    if (ok) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + (detail ? '\n' + detail.replace(/^/gm, '         ') : '')); }
}

for (const b of BUILDS) {
    console.log('\n' + b.brand);
    const dir = path.join(OUT, path.basename(b.script, '.js'));
    fs.mkdirSync(dir);
    const built = spawnSync('node', [path.join(__dirname, b.script), '--out', dir], { encoding: 'utf8' });
    check('the decks build', built.status === 0, (built.stdout + built.stderr).split('\n').slice(-15).join('\n'));
    const decks = fs.readdirSync(dir).filter(f => f.endsWith('.pptx')).sort();
    // A build that writes fewer decks than it used to would otherwise pass by
    // checking less.
    check('all ' + b.decks + ' of them', decks.length === b.decks, 'found: ' + decks.join(', '));
    for (const d of decks) {
        for (const c of CHECKS) {
            const r = spawnSync('node', [path.join(__dirname, c), path.join(dir, d)], { encoding: 'utf8' });
            check(d + ': ' + path.basename(c, '.js'), r.status === 0, (r.stdout + r.stderr).trim());
        }
    }
}

fs.rmSync(OUT, { recursive: true, force: true });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
