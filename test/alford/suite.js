/*
 * suite.js — which tests CI runs, and why the rest are left out.
 *
 * The list used to live in the workflow. Three tests were added by another
 * session and CI went on reporting a green suite without them for a day -
 * among them the one that builds Hey Fundraiser!'s deck end to end, which is
 * most of what that session had been doing.
 *
 * So the list lives here, every file in the directory has to appear in one of
 * the two lists, and `node test/alford/suite.js --check` fails if one does
 * not. A test added without a decision about CI stops the build rather than
 * being quietly skipped.
 */
'use strict';
const fs = require('fs');
const path = require('path');

// Run on every pull request. These need nothing but the repo.
const STANDALONE = [
    'alfordfill', 'brandprofile', 'branches', 'computemirror', 'giftlevels',
    'giftpair', 'hfdeck', 'journey', 'mapsconfig', 'shapenames',
    'downloadpanel', 'hfbrowser', 'managerstep', 'pilotgating', 'mappingclicks', 'deckchecks',
    'chartworkbook', 'firstyear', 'cloudprogress', 'modelingbrand', 'hftheatre', 'prospectingstyle', 'lastfullyear', 'shorthistory', 'averagegifts', 'prospectlists',
    'runmonitor', 'runmonitorserver', 'benchmarks', 'benchmarkrecord', 'benchmarkchoice', 'hfcompare', 'alfordcompare',
];

// A pull request that changes only the run monitor (monitor/, and Markdown)
// runs these alone (Duke, 25 Dec 2026): nothing a client loads has changed,
// so the deck and mapper tests cannot tell it from no change. The server
// alone, and real pilot runs reporting to it, which is the contract between
// the two. Every one of them is in STANDALONE as well.
const MONITOR = ['runmonitorserver', 'runmonitor', 'benchmarks', 'benchmarkrecord', 'benchmarkchoice'];

// Left out, each for a reason. Most want a deck the macro produced or a
// client's workbook to compare against, and those hold donor data, so they
// are not in the repo and are not going in it.
const NEEDS_MORE = {
    'browsermaps':      'needs a running map service and a client workbook',
    'browsertest':      'expects a server already listening on port 8077',
    'buildfull':        'builds against a client workbook',
    'carryover':        'needs two decks to compare',
    'chartverify':      'needs the workbook a delivered run produced',
    'decktest':         'diffs against a delivered deck',
    'eventcharts':      'needs a processed data file',
    'mapsroundtrip':    'needs a running map service',
    'mapstest':         'needs a running map service',
    'modelingtest':     'diffs against a delivered workbook',
    'packagecheck':     'takes the file to check as an argument; deckchecks.js runs it on every built deck',
    'charthygiene':     'takes the deck to check as an argument; deckchecks.js runs it on every built deck',
    'prospectingtest':  'diffs against a delivered workbook',
    'seconddeck':       'diffs a second client against their original',
    'verify':           'needs the workbook a delivered run produced',
    'suite':            'this file',
};

if (require.main === module) {
    if (process.argv[2] === '--check') {
        const here = fs.readdirSync(__dirname)
            .filter(f => f.endsWith('.js'))
            .map(f => path.basename(f, '.js'));
        const strays = MONITOR.filter(n => STANDALONE.indexOf(n) < 0);
        strays.forEach(n => console.log('  FAIL ' + n + ' is in MONITOR but not STANDALONE'));
        if (strays.length) process.exit(1);
        const loose = here.filter(n => STANDALONE.indexOf(n) < 0 && !NEEDS_MORE[n]);
        const gone = STANDALONE.concat(Object.keys(NEEDS_MORE))
            .filter(n => here.indexOf(n) < 0);
        gone.forEach(n => console.log('  listed but not here: ' + n));
        loose.forEach(n => console.log('  FAIL ' + n + '.js is in neither list'));
        if (loose.length) {
            console.log('\nAdd it to STANDALONE in test/alford/suite.js so CI runs it, or to\n'
                + 'NEEDS_MORE with the reason it cannot. A test nobody decided about is a\n'
                + 'test that quietly never runs.');
            process.exit(1);
        }
        console.log('%d tests on every pull request, %d left out with a reason',
            STANDALONE.length, Object.keys(NEEDS_MORE).length);
        process.exit(0);
    }
    // Default output is the list, for the workflow to loop over; --monitor,
    // the run monitor's alone.
    console.log((process.argv[2] === '--monitor' ? MONITOR : STANDALONE).join(' '));
}

module.exports = { STANDALONE: STANDALONE, NEEDS_MORE: NEEDS_MORE, MONITOR: MONITOR };
