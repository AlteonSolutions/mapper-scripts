// Every conditional the macro has, driven on purpose.
//
// The logo defect got through because comparison testing only ever exercises
// the branches a client's data happens to take. Nine clients in a row sent a
// logo, so the no-logo arm of ReplaceImage - which deletes the picture rather
// than leaving it - was never once run, and the template's own Alford svg went
// out on a client deck. Same shape of hole covered the four map placeholders.
//
// So this test does not compare against anything. It takes the macro's
// conditionals one at a time, feeds the inputs that trip each one, and asserts
// what GeneratePPT and FinishUp would have done. The reference beside each is
// the line in the VBA.
//
//   node test/alford/branches.js
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
const DeckMod = require(path.join(ROOT, 'alford_deck'));
const { Deck } = DeckMod;
const Fill = require(path.join(ROOT, 'alford_deck_fill'));
const { compute } = require(path.join(ROOT, 'alford_ppt_compute'));

const TEMPLATE = path.join(ROOT, 'templates/alford/Alford_Analytics_Deck.pptx');

let pass = 0, fail = 0;
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

// ---------------------------------------------------------------- slide gates
// FinishUp lines 2851-2873. Each gate is checked alone, then all together.
console.log('\nslide deletion (FinishUp)');
const base = {
  S21_Spotlight1Name: 'A', S21_Spotlight2Name: 'B',
  S18_EventName: 'E1', S19_EventName: 'E2', S20_EventName: 'E3',
  BoDCheck: '', DataYears: 10,
};
const gate = (over, maps) =>
  Fill.slidesToDelete(Object.assign({}, base, over), maps === undefined ? {} : { maps: maps })
    .slice().sort((a, b) => a - b);

check('nothing missing',            gate({}), []);
check('no maps -> 22,23,24,25',     gate({}, false), [22, 23, 24, 25]);
check('spotlight 1 blank -> 21',    gate({ S21_Spotlight1Name: '' }), [21]);
check('spotlight 2 blank -> 21',    gate({ S21_Spotlight2Name: '' }), [21]);
check('event 3 blank -> 20',        gate({ S20_EventName: '' }), [20]);
check('event 2 blank -> 19',        gate({ S19_EventName: '' }), [19]);
check('event 1 blank -> 18',        gate({ S18_EventName: '' }), [18]);
check('BoDCheck Skip -> 17',        gate({ BoDCheck: 'Skip' }), [17]);
check('5 years -> 11,12,13',        gate({ DataYears: 5 }), [11, 12, 13]);
check('6 years -> journey stays',   gate({ DataYears: 6 }), []);
check('everything missing', gate({
  S21_Spotlight1Name: '', S21_Spotlight2Name: '', S18_EventName: '',
  S19_EventName: '', S20_EventName: '', BoDCheck: 'Skip', DataYears: 3,
}, false), [11, 12, 13, 17, 18, 19, 20, 21, 22, 23, 24, 25]);

// ------------------------------------------------------------- hidden shapes
// GeneratePPT lines 1966-1971 (GiftType) and 2372-2479 (retention dials).
console.log('\nhidden shapes (GeneratePPT)');
const TYPES = ['Individual', 'FamilyFoundation', 'Foundation', 'Corporation', 'Organization'];
function hiddenFor(avg, med, blankTypes) {
  const v = { charts: { slide4b: { categories: new Array(7).fill(''), average: avg, median: med } } };
  TYPES.forEach(t => { v[t + 'Retention'] = (blankTypes || []).indexOf(t) < 0 ? 0.4 : ''; });
  return Fill.hiddenShapes(v).map(h => h.slide + ':' + h.shape);
}
const seven = n => new Array(7).fill(n);
check('all gift types give -> none hidden', hiddenFor(seven(100), seven(50)), []);
check('type 3 silent -> GiftType3 hidden',
  hiddenFor([1, 1, 0, 1, 1, 1, 1], [1, 1, 0, 1, 1, 1, 1]), ['4:GiftType3']);
check('average alone keeps the label',
  hiddenFor([0, 0, 5, 0, 0, 0, 0], seven(0)), ['4:GiftType1', '4:GiftType2',
    '4:GiftType4', '4:GiftType5', '4:GiftType6', '4:GiftType7']);
check('blank cells count as silent',
  hiddenFor(['', 1, 1, 1, 1, 1, 1], ['', 1, 1, 1, 1, 1, 1]), ['4:GiftType1']);
check('no corporations -> dial hidden',
  hiddenFor(seven(1), seven(1), ['Corporation']), ['14:Corporations']);
check('only individuals -> four dials hidden',
  hiddenFor(seven(1), seven(1), ['FamilyFoundation', 'Foundation', 'Corporation', 'Organization']),
  ['14:Family Foundations', '14:Foundations', '14:Corporations', '14:Organizations']);
check('a zero rate is not a blank one', hiddenFor(seven(1), seven(1), []), []);

// ------------------------------------------------------- event name selection
// LoadEventData lines 843-851: a Scripting.Dictionary with CompareMode = 1, so
// the three slots hold three case-insensitively distinct names.
console.log('\nevent and spotlight names (LoadEventData / LoadSpotlightData)');
function namesFor(events, spotlights) {
  const gift = {
    columns: ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift FY', 'Gift Month',
              'Event', 'Spotlights', 'Gift Source', 'National Breakdown', 'Gift Type'],
    rows: events.map((e, i) => ['C' + i, 45000, 100, 2026, 7, e, spotlights[i] || '',
                                'Event', 'Individuals', 'Cash']),
  };
  const cons = {
    columns: ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
              'Board Member?', 'Deceased?', 'Street Address', 'City', 'State', 'Zip Code',
              'First Gift Date FY', 'Total Giving', '2026'],
    rows: events.map((e, i) => ['C' + i, 'N' + i, 'Individual', '', '', '', '', '', '', '',
                                2026, 100, 100]),
  };
  const v = compute(gift, cons, { fyStartMonth: 'July', threshold: 10000, dataYears: 1 });
  return [[v.S18_EventName, v.S19_EventName, v.S20_EventName],
          [v.S21_Spotlight1Name, v.S21_Spotlight2Name]];
}
check('three distinct events fill three slots',
  namesFor(['Gala', 'Walk', 'Auction'], [])[0], ['Gala', 'Walk', 'Auction']);
check('case variants are one event, first spelling kept',
  namesFor(['Spring Gala', 'spring gala', 'SPRING GALA'], [])[0], ['Spring Gala', '', '']);
check('casing does not crowd out the real second event',
  namesFor(['Gala', 'GALA', 'Walk', 'gala', 'Auction'], [])[0], ['Gala', 'Walk', 'Auction']);
check('names are trimmed and blanks skipped',
  namesFor(['  Gala  ', '', 'Walk'], [])[0], ['Gala', 'Walk', '']);
check('an event called constructor is still an event',
  namesFor(['constructor', 'toString'], [])[0], ['constructor', 'toString', '']);
check('spotlight casing folds too',
  namesFor(['Gala', 'Gala'], ['Legacy Circle', 'legacy circle'])[1], ['Legacy Circle', '']);
check('two distinct spotlights',
  namesFor(['Gala', 'Gala'], ['Legacy Circle', 'Founders'])[1], ['Legacy Circle', 'Founders']);

// --------------------------------------------------------- images on the deck
// ReplaceImage lines 2913-2918: no file for a picture means the picture is
// deleted, not left showing whatever the template put there.
console.log('\nimages (ReplaceImage)');
if (!fs.existsSync(TEMPLATE)) {
  console.log('  -- skipped, no template at ' + TEMPLATE);
} else {
  const bytes = fs.readFileSync(TEMPLATE);
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64');
  const values = Object.assign({}, base, {
    charts: {
      slide4b: { categories: seven(''), average: seven(1), median: seven(1) },
      slide4: { categories: [], rest: [], large: [], donors: [] },
    },
  });
  TYPES.forEach(t => { values[t + 'Retention'] = 0.4; });

  // Only the image pass is wanted here, so the shape map and the charts are
  // skipped: this asks what happens to the pictures, nothing else.
  function has(deck, parts, n, name) {
    const xml = parts[n - 1] ? deck.xml(parts[n - 1]) : null;
    return xml !== null && DeckMod._findShape(xml, name) !== null;
  }
  function imagePass(opts) {
    const deck = new Deck(new Uint8Array(bytes));
    const parts = deck.slideParts();
    const log = Fill.imageOps(deck, parts, opts);
    return {
      log: log,
      logo: has(deck, parts, 1, 'ClientLogo'),
      maps: [has(deck, parts, 22, 'AllDonors'), has(deck, parts, 23, 'MajorDonors'),
             has(deck, parts, 24, 'RegionalDonors'), has(deck, parts, 25, 'LocalDonors')],
    };
  }

  const all = { all: PNG, major: PNG, regional: PNG, local: PNG };
  let r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: all });
  check('logo supplied -> ClientLogo kept', r.logo, true);
  check('four maps supplied -> four kept', r.maps, [true, true, true, true]);

  r = imagePass({ maps: all });
  check('no logo -> ClientLogo deleted', r.logo, false);
  check('no logo -> maps untouched', r.maps, [true, true, true, true]);

  r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: { all: PNG, regional: PNG, local: PNG } });
  check('no major-donor map -> that placeholder deleted', r.maps, [true, false, true, true]);
  check('no major-donor map -> logo kept', r.logo, true);

  r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: {} });
  check('maps object empty -> all four placeholders deleted', r.maps, [false, false, false, false]);
}

console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
