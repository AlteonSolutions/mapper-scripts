/*
 * brandprofile.js — can the pipeline still find each brand's deck?
 *
 *   node test/alford/brandprofile.js
 *
 * A brand profile is the whole of what differs between brands: a deck design,
 * the macro workbook behind the modeling file, and the fill map from computed
 * values to that deck's shapes. Three strings and a module name, which is
 * exactly the kind of thing that rots quietly - a template renamed in the repo
 * leaves a profile pointing at a 404 that nobody sees until a client is
 * waiting on a deck.
 *
 * So this checks the registry against the filesystem rather than against
 * itself, and checks that an unbuilt brand is refused rather than quietly
 * served somebody else's design.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

// The pipeline reads document.currentScript while it is still executing, to
// work out where to load its modules from. Enough of a DOM to get past that.
global.document = {
    currentScript: { src: 'https://example.invalid/mapper-scripts/alford_pipeline.js?v=test' },
    getElementsByTagName: () => [],
};
const pipeline = require(path.join(ROOT, 'alford_pipeline.js'));

let pass = 0, fail = 0;
const check = (what, got, want) => {
    const g = JSON.stringify(got), w = JSON.stringify(want);
    if (g === w) { pass++; console.log('  ok   ' + what); }
    else { fail++; console.log('  FAIL ' + what + '\n         got  ' + g + '\n         want ' + w); }
};
const throws = (what, fn, wanted) => {
    try { fn(); fail++; console.log('  FAIL ' + what + ': it returned instead of throwing'); }
    catch (e) {
        if (wanted.test(e.message)) { pass++; console.log('  ok   ' + what); }
        else { fail++; console.log('  FAIL ' + what + ': "' + e.message + '"'); }
    }
};

console.log('\nwhich brands have a deck');
check('the list says what is built', pipeline.brands, ['alford', 'hf']);
check('no brand named, Alford is assumed', pipeline.profileFor().label, 'Alford');
check('named outright', pipeline.profileFor('alford').label, 'Alford');
check('case does not matter', pipeline.profileFor('Alford').label, 'Alford');
check('Hey Fundraiser! has its own', pipeline.profileFor('hf').label, 'Hey Fundraiser!');
check('and its own deck, not Alford\'s', pipeline.profileFor('hf').deck, 'templates/hf/HF_Analytics_Deck.pptx');
check('filled by its own map', pipeline.profileFor('HF').fillModule, 'hf_deck_fill');

// The guard that matters. A brand whose deck has not been built handing its
// client a deck in somebody else's design, with somebody else's slides and
// another firm's branding on the cover, is far worse than a run that stops.
console.log('\na brand that has not been built');
throws('is refused', () => pipeline.profileFor('sw'), /no deck profile for "sw"/);
throws('and is told what does exist', () => pipeline.profileFor('sw'), /built so far: alford, hf/);
throws('Databasey is not built either', () => pipeline.profileFor('databasey'), /no deck profile for "databasey"/);
throws('including one that is only a typo away',
    () => pipeline.profileFor('alfrod'), /no deck profile/);

console.log('\nwhat each profile points at');
pipeline.brands.forEach(function (b) {
    const p = pipeline.profileFor(b);
    [['deck', p.deck], ['macro', p.macro]].forEach(function (pair) {
        const where = path.join(ROOT, pair[1]);
        if (fs.existsSync(where)) {
            pass++;
            console.log('  ok   ' + b + ': ' + pair[0] + ' is there ('
                + (fs.statSync(where).size / 1048576).toFixed(1) + ' MB)');
        } else {
            fail++;
            console.log('  FAIL ' + b + ': ' + pair[0] + ' is missing - ' + pair[1]);
        }
    });
    // The colour its workbooks are styled in (the prospecting headers) has to
    // be the brand's own, not one typed from memory: the deck design's
    // accent 1. A brand added without one stops here instead of shipping a
    // workbook in somebody else's colour, or none.
    if (!/^[0-9A-F]{6}$/.test(p.colour || '')) {
        fail++; console.log('  FAIL ' + b + ': no brand colour in its profile (six hex digits) - got ' + JSON.stringify(p.colour));
    } else if (fs.existsSync(path.join(ROOT, p.deck))) {
        const z = require(path.join(ROOT, 'node_modules/fflate')).unzipSync(fs.readFileSync(path.join(ROOT, p.deck)),
            { filter: f => /^ppt\/theme\/theme\d+\.xml$/.test(f.name) });
        const accents = Object.keys(z).map(k => ((new TextDecoder().decode(z[k])
            .match(/<a:accent1>\s*<a:srgbClr val="([0-9A-Fa-f]{6})"/) || [])[1] || '').toUpperCase());
        if (accents.indexOf(p.colour) >= 0) { pass++; console.log('  ok   ' + b + ': styled in ' + p.colour + ', its deck\'s accent 1'); }
        else { fail++; console.log('  FAIL ' + b + ': colour ' + p.colour + ' is not its deck\'s accent 1 (' + accents.join(', ') + ')'); }
    }
    // The fill module has to exist AND set the global the pipeline will look
    // for, or the deck is fetched and then filled by nothing.
    const mod = path.join(ROOT, p.fillModule + '.js');
    if (!fs.existsSync(mod)) {
        fail++; console.log('  FAIL ' + b + ': no ' + p.fillModule + '.js');
    } else {
        const src = fs.readFileSync(mod, 'utf8');
        const global_ = (src.match(/root\.(\w+)\s*=\s*factory/) || [])[1];
        if (global_) { pass++; console.log('  ok   ' + b + ': filled by ' + p.fillModule + ' (' + global_ + ')'); }
        else { fail++; console.log('  FAIL ' + b + ': ' + p.fillModule + '.js sets no global'); }
        // ...and the pipeline has to be looking for that same global. A fill
        // module missing from GLOBALS loads and is then reported as having
        // set nothing, so the run stops with a deck nobody filled.
        const looked = pipeline.globals[p.fillModule];
        if (global_ && looked === global_) {
            pass++; console.log('  ok   ' + b + ': the pipeline looks for ' + looked);
        } else {
            fail++; console.log('  FAIL ' + b + ': the pipeline looks for ' + JSON.stringify(looked)
                + ' but ' + p.fillModule + '.js sets ' + JSON.stringify(global_));
        }
    }

    dashboardProblems(b, p).forEach(r => { if (r[0]) { pass++; console.log('  ok   ' + r[1]); } else { fail++; console.log('  FAIL ' + r[1]); } });
});

// Every cloud deck brand's prospecting workbook opens on the Prospect
// Dashboard (Duke, 29 Dec 2026): the one design, in the brand's colours,
// typeface and logo. A profile without them stops here, not at a client.
// Each line: [whether it holds, what was checked].
function dashboardProblems(b, p) {
    const d = p.dashboard;
    if (!d) return [[false, b + ': no dashboard in its profile - see SWITCHING_A_BRAND.md for what a brand supplies']];
    let why = '';
    try { require(path.join(ROOT, 'prospect_dashboard')).forBrand(d, require(path.join(ROOT, String(d.logo)))); }
    catch (e) { why = e.message; }
    // Its logo module is loaded like a fill module: by the global it sets,
    // from a file the build serial moves for.
    const file = path.join(ROOT, d.logo + '.js');
    const g = ((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').match(/root\.(\w+)\s*=\s*factory/) || [])[1];
    return [
        [!why, b + ': ' + (why ? 'its dashboard cannot be built - ' + why
            : 'a dashboard in ' + Object.values(d.colours).filter(Boolean).join(', ') + ', ' + d.font.typeface + ', its logo from ' + d.logo)],
        [!!g && pipeline.globals[d.logo] === g, b + ': the pipeline looks for the global its logo module sets (' + g + ')'],
        [require(path.join(ROOT, 'tools/served_files.js')).indexOf(d.logo + '.js') >= 0, b + ': and the serial moves when its logo changes'],
        // The dashed ring round the circles is HF's design element only.
        [(b === 'hf') === !!(d.colours && d.colours.dash), b + (b === 'hf' ? ': the dashed ring round its circles, its own design element' : ': no dashed ring round its circles - that is Hey Fundraiser!\'s alone')]
    ];
}

console.log('\na profile without a dashboard, or with half of one');
const alf = pipeline.profileFor('alford');
const without = Object.assign({}, alf); delete without.dashboard;
check('is refused', dashboardProblems('alford', without).some(r => !r[0]), true);
const noInk = Object.assign({}, alf, { dashboard: Object.assign({}, alf.dashboard, { colours: Object.assign({}, alf.dashboard.colours, { ink: '' }) }) });
check('a colour missing is refused', dashboardProblems('alford', noInk)[0], [false, 'alford: its dashboard cannot be built - prospect dashboard: no ink colour, got ""']);
const noLogo = Object.assign({}, alf, { dashboard: Object.assign({}, alf.dashboard, { logo: 'nobody_dashboard_logo' }) });
const ringed = Object.assign({}, alf, { dashboard: Object.assign({}, alf.dashboard, { colours: Object.assign({}, alf.dashboard.colours, { dash: 'B6E6D5' }) }) });
check('a dashed ring on a brand that is not HF is refused', dashboardProblems('alford', ringed).some(r => !r[0]), true);
check('a logo that is not there is refused', dashboardProblems('alford', noLogo).slice(0, 3).every(r => !r[0]), true);

console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
