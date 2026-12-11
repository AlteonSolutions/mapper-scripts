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

const TEMPLATE = path.join(ROOT, 'templates/alford/Alford_Analytics_Deck_2.0.pptx');

let pass = 0, fail = 0;
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}

// ---------------------------------------------------------------- slide gates
// FinishUp lines 2851-2873. Each gate is checked alone, then all together.
console.log('\nslide deletion (FinishUp)');
const SL = Fill.slides;
const base = {
  S21_Spotlight1Name: 'A', S21_Spotlight2Name: 'B',
  S18_EventName: 'E1', S19_EventName: 'E2', S20_EventName: 'E3',
  BoDCheck: '', DataYears: 10,
};
// slideGates is the macro's rules on their own. slidesToDelete adds every
// slide 2.0 cannot fill yet, which would mask most of these - the event and
// journey slides are on that list for now - so the gates are asked directly.
const gate = (over, maps) =>
  Fill.slideGates(Object.assign({}, base, over), maps === undefined ? {} : { maps: maps })
    .slice().sort((a, b) => a - b);

check('nothing missing',            gate({}), []);
check('no maps -> the four map slides', gate({}, false),
  [SL.maps.all, SL.maps.major, SL.maps.regional, SL.maps.local].sort((a, b) => a - b));
check('spotlight 1 blank -> spotlights go', gate({ S21_Spotlight1Name: '' }), [SL.spotlights]);
check('spotlight 2 blank -> spotlights go', gate({ S21_Spotlight2Name: '' }), [SL.spotlights]);
check('event 3 blank -> third event goes', gate({ S20_EventName: '' }), [SL.events[2]]);
check('event 2 blank -> second event goes', gate({ S19_EventName: '' }), [SL.events[1]]);
check('event 1 blank -> first event goes', gate({ S18_EventName: '' }), [SL.events[0]]);
check('BoDCheck Skip -> board goes', gate({ BoDCheck: 'Skip' }), [SL.board]);
// The journey runs a base year plus as many follow-ups as there are.
check('5 years -> the sixth journey slide goes', gate({ DataYears: 5 }), [SL.journey[5]]);
check('3 years -> the last three go', gate({ DataYears: 3 }), SL.journey.slice(3));
check('1 year -> no journey at all', gate({ DataYears: 1 }), SL.journey.slice());
check('6 years -> journey stays', gate({ DataYears: 6 }), []);
check('everything missing', gate({
  S21_Spotlight1Name: '', S21_Spotlight2Name: '', S18_EventName: '',
  S19_EventName: '', S20_EventName: '', BoDCheck: 'Skip', DataYears: 3,
}, false), [].concat(SL.journey.slice(3), [SL.board], SL.events, [SL.spotlights],
  [SL.maps.all, SL.maps.major, SL.maps.regional, SL.maps.local]).sort((a, b) => a - b));

// ------------------------------------------------------------- hidden shapes
// GeneratePPT lines 1966-1971 (GiftType) and 2372-2479 (retention dials).
console.log('\nhidden shapes (GeneratePPT)');
const TYPES = ['Individual', 'FamilyFoundation', 'Foundation', 'Corporation', 'Organization'];

// The average and median gift chart plots bottom to top, so its categories
// run the reverse of the labels down the side of the slide, with Overall last
// and GiftType0 at the top. Giving the rows their real names is the point:
// a label is matched to a bar by name, not by position, because the two run
// in opposite directions.
const ROWS = Fill.constituencyOrder.slice().reverse().concat(['Overall']);
const LABEL = { Overall: 'GiftType0' };
Fill.constituencyOrder.forEach((t, i) => { LABEL[t] = 'GiftType' + (i + 1); });

// silent: the rows with neither an average nor a median. blankTypes: the
// constituent types with no retention rate.
function hiddenFor(silent, blankTypes, opts) {
  const o = opts || {};
  const value = t => (silent || []).indexOf(t) < 0 ? 1 : (o.zero === 'blank' ? '' : 0);
  const v = {
    charts: {
      slide4b: {
        categories: ROWS.slice(),
        average: ROWS.map(t => (o.averageOnly || []).indexOf(t) >= 0 ? 5 : value(t)),
        median: ROWS.map(t => (o.averageOnly || []).indexOf(t) >= 0 ? 0 : value(t)),
      },
    },
  };
  TYPES.forEach(t => { v[t + 'Retention'] = (blankTypes || []).indexOf(t) < 0 ? 0.4 : ''; });
  return Fill.hiddenShapes(v).map(h => h.slide + ':' + h.shape);
}
const labels = names => names.map(n => SL.avgMedianGift + ':' + LABEL[n]);

check('every row gives -> none hidden', hiddenFor([]), []);
check('one type silent -> its own label hidden, by name not position',
  hiddenFor(['Corporation']), labels(['Corporation']));
check('Overall silent -> GiftType0 hidden', hiddenFor(['Overall']), labels(['Overall']));
check('an average with no median still keeps the label',
  hiddenFor(ROWS, null, { averageOnly: ['Estate'] }),
  labels(ROWS.filter(t => t !== 'Estate')));
check('a blank cell counts as silent, same as a zero',
  hiddenFor(['Government'], null, { zero: 'blank' }), labels(['Government']));
check('no corporations -> dial hidden',
  hiddenFor([], ['Corporation']), [SL.retention + ':Corporations']);
check('only individuals -> four dials hidden',
  hiddenFor([], ['FamilyFoundation', 'Foundation', 'Corporation', 'Organization']),
  ['Family Foundations', 'Foundations', 'Corporations', 'Organizations']
    .map(n => SL.retention + ':' + n));
check('a zero rate is not a blank one', hiddenFor([], []), []);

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

// ----------------------------------------------- the shared constituency order
// The deck's own order of constituent types runs down slide 10's table, down
// the labels beside the average and median gift bars, and splits slides 8 and
// 9 at its third entry. Both modules name it - the compute to bucket by it,
// the fill map to address shapes by it - and a deck where the two disagree
// would put one type's money under another's label.
console.log('\nconstituency order');
{
  const a = require(path.join(ROOT, 'alford_ppt_compute'))._internals.constituencyOrder;
  const b = Fill.constituencyOrder;
  check('compute and the fill map name the same order', b, a);
  check('the private types are its first three',
    require(path.join(ROOT, 'alford_ppt_compute'))._internals.privateTypes, a.slice(0, 3));
}

// ------------------------------------------------------- slot order and slots
// presentInOrder decides which names fill slides 18 to 20 and which fill the
// two halves of slide 21, and in what order. The macro took the first three
// distinct values out of the Event column in gift-row order, which is
// arbitrary; the mapper knows the order its user typed them and passes it.
console.log('\nslot order (presentInOrder)');
const { presentInOrder } = require(path.join(ROOT, 'alford_ppt_compute'))._internals;
const col = (...v) => v;

check('no preference keeps gift-row order',
  presentInOrder(col('Gala', 'Walk', 'Gala', 'Auction'), null, 3), ['Gala', 'Walk', 'Auction']);
check('typed order wins over data order',
  presentInOrder(col('Event 3', 'Event 2', 'Event 1'), ['Event 1', 'Event 2', 'Event 3'], 3),
  ['Event 1', 'Event 2', 'Event 3']);
check('a typed event with no gifts is dropped, not charted empty',
  presentInOrder(col('Gala', 'Auction'), ['Gala', 'Golf', 'Auction'], 3), ['Gala', 'Auction']);
check('a value nobody typed is dropped',
  presentInOrder(col('Gala', 'Mystery', 'Auction'), ['Gala', 'Auction'], 3), ['Gala', 'Auction']);
check('limit still applies after reordering',
  presentInOrder(col('D', 'C', 'B', 'A'), ['A', 'B', 'C', 'D'], 3), ['A', 'B', 'C']);
check('blank column -> nothing, so the slides go',
  presentInOrder(col('', '  ', ''), ['Gala'], 3), []);
check('an empty preference list falls back to data order',
  presentInOrder(col('Gala', 'Walk'), [], 3), ['Gala', 'Walk']);
check('blanks in the preference are ignored',
  presentInOrder(col('Gala', 'Walk'), ['', 'Walk', '', 'Gala'], 3), ['Walk', 'Gala']);
check('preference matches case-insensitively, data spelling kept',
  presentInOrder(col('Spring Gala', 'Walk'), ['walk', 'SPRING GALA'], 3), ['Walk', 'Spring Gala']);
check('case variants in the column are one name',
  presentInOrder(col('Gala', 'GALA', 'Walk'), null, 3), ['Gala', 'Walk']);
check('two spotlights honour their order',
  presentInOrder(col('Season Ticket Holders', 'Tickets'), ['Tickets', 'Season Ticket Holders'], 2),
  ['Tickets', 'Season Ticket Holders']);

// ------------------------------------------------- the two donor spotlights
// Slide 21 reports four figures per spotlight. On the sheet, rows 383 to 386
// are a copy of 377 to 379 that was never repointed, so Spotlight 2's four all
// read Spotlight 1's columns - except E385's denominator, which was moved. So
// each spotlight here must report its own numbers, and the multiple-gift rate
// must take its numerator and denominator from the same one.
//
// Two spotlights built to disagree on all four. "Legacy" first in gift order,
// so it takes slot 1.
//
//   Legacy    L1  FY25 100, FY26 300   retained
//             L2  FY25   -, FY26 500   recovered, so not in the numerator but
//                                      not in the ">0 last year" denominator either
//   Founders  F1  FY25 1000, FY26 2000 retained
//             F2  FY25 2000, FY26   -  lost
//             F3  FY25  500, FY26  700 retained
//
//   average gift (this FY, >0)   Legacy (300+500)/2 = 400   Founders (2000+700)/2 = 1350
//   retention (retained / >0 last year)      1/1 = 1              2/3
//   multiple gifts (retained with gifts / tagged constituents)  1/2       2/3
//   share of 3500 raised              800/3500             2700/3500
console.log('\ndonor spotlights (For PPT rows 374-386)');
const GIFTS = [
  ['L1', 100, 2025, 'Legacy'], ['L1', 300, 2026, 'Legacy'], ['L2', 500, 2026, 'Legacy'],
  ['F1', 1000, 2025, 'Founders'], ['F1', 2000, 2026, 'Founders'],
  ['F2', 2000, 2025, 'Founders'],
  ['F3', 500, 2025, 'Founders'], ['F3', 700, 2026, 'Founders'],
];
const CONS = [['L1', '', 300], ['L2', '', 500], ['F1', 1000, 2000], ['F2', 2000, ''], ['F3', 500, 700]];
const spot = compute({
  columns: ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift FY', 'Gift Month',
            'Event', 'Spotlights', 'Gift Source', 'National Breakdown', 'Gift Type'],
  rows: GIFTS.map(g => [g[0], 45000, g[1], g[2], 7, '', g[3], 'Non-Event', 'Individuals', 'Cash']),
}, {
  columns: ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
            'Board Member?', 'Deceased?', 'Street Address', 'City', 'State', 'Zip Code',
            'First Gift Date FY', 'Total Giving', '2025', '2026'],
  rows: CONS.map(c => [c[0], 'N' + c[0], 'Individual', '', '', '', '', '', '', '',
                       2025, (c[1] || 0) + (c[2] || 0), c[1], c[2]]),
}, { fyStartMonth: 'July', threshold: 10000 });

const r3 = x => x === '' ? '' : Math.round(x * 1000) / 1000;
check('slot order follows gift order',
  [spot.S21_Spotlight1Name, spot.S21_Spotlight2Name], ['Legacy', 'Founders']);
check('average gift is each spotlight\'s own',
  [r3(spot.S21_AverageGift1), r3(spot.S21_AverageGift2)], [400, 1350]);
check('retention is each spotlight\'s own',
  [r3(spot.S21_Retention1), r3(spot.S21_Retention2)], [1, 0.667]);
check('revenue share is each spotlight\'s own',
  [r3(spot.S21_TotalRevenue1), r3(spot.S21_TotalRevenue2)], [r3(800 / 3500), r3(2700 / 3500)]);
// The one that was half-fixed on the sheet: numerator from Spotlight 1,
// denominator from Spotlight 2. Both now come from the same spotlight.
check('multiple gifts takes both halves from one spotlight',
  [r3(spot.S21_MultipleGifts1), r3(spot.S21_MultipleGifts2)], [0.5, 0.667]);
check('the four figures are not the same for both spotlights',
  [spot.S21_AverageGift1 === spot.S21_AverageGift2,
   spot.S21_Retention1 === spot.S21_Retention2,
   spot.S21_MultipleGifts1 === spot.S21_MultipleGifts2,
   spot.S21_TotalRevenue1 === spot.S21_TotalRevenue2], [false, false, false, false]);

// ------------------------------------------ event revenue, gift vs sponsorship
// Each event spotlight stacks two bands. An event with only one of them shows
// only that one, and keeps its own colour by being matched to the chart series
// by name rather than by position.
console.log('\nevent revenue bands');
function eventBands(rows, opts) {
  const gift = {
    columns: ['Constituent ID', 'Gift Date', 'Gift Amount', 'Gift FY', 'Gift Month',
              'Event', 'Spotlights', 'Gift Source', 'National Breakdown', 'Gift Type']
      .concat((opts || {}).noKindColumn ? [] : ['Event Revenue Type']),
    rows: rows.map((r, i) => ['C' + i, 45000, r[1], r[2], 7, r[0], '', 'Event', 'Individuals', 'Cash']
      .concat((opts || {}).noKindColumn ? [] : [r[3]])),
  };
  const cons = {
    columns: ['Constituent ID', 'Constituent Name', 'Constituent Type', 'First Gift Date',
              'Board Member?', 'Deceased?', 'Street Address', 'City', 'State', 'Zip Code',
              'First Gift Date FY', 'Total Giving', '2025', '2026'],
    rows: rows.map((r, i) => ['C' + i, 'N' + i, 'Individual', '', '', '', '', '', '', '',
                              2025, r[1], r[2] === 2025 ? r[1] : 0, r[2] === 2026 ? r[1] : 0]),
  };
  const v = compute(gift, cons, { fyStartMonth: 'July', threshold: 10000 });
  return v.charts.slide18;
}

let b = eventBands([['Gala', 100, 2026, 'Gift'], ['Gala', 400, 2026, 'Sponsorship']]);
check('both kinds -> both bands, in stack order', b.bands, ['gift', 'sponsorship']);
check('each band holds its own money',
  [b.gift[b.gift.length - 1], b.sponsorship[b.sponsorship.length - 1]], [100, 400]);

b = eventBands([['Gala', 100, 2026, 'Gift']]);
check('gift only -> one band', b.bands, ['gift']);

b = eventBands([['Gala', 400, 2026, 'Sponsorship']]);
check('sponsorship only -> the sponsorship band, not the first one', b.bands, ['sponsorship']);
check('sponsorship only still carries its money', b.sponsorship[b.sponsorship.length - 1], 400);

b = eventBands([['Gala', 100, 2026, '']], { noKindColumn: true });
check('a file with no such column charts as gift revenue', b.bands, ['gift']);
check('and keeps the money rather than losing it', b.gift[b.gift.length - 1], 100);

// The column is written for every client now and only filled in on the runs
// that asked, so an empty one has to fall back the same way a missing one does.
b = eventBands([['Gala', 100, 2026, '']]);
check('an empty column charts as gift revenue too', b.bands, ['gift']);
check('and keeps its money as well', b.gift[b.gift.length - 1], 100);

check('five years of categories, the same five as the rest of the deck',
  eventBands([['Gala', 100, 2026, 'Gift']]).categories.length, 5);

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
      slide4b: { categories: ROWS.slice(), average: ROWS.map(() => 1), median: ROWS.map(() => 1) },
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
      logo: has(deck, parts, SL.title, 'ClientLogo'),
      maps: [has(deck, parts, SL.maps.all, 'AllDonors'), has(deck, parts, SL.maps.major, 'MajorDonors'),
             has(deck, parts, SL.maps.regional, 'RegionalDonors'), has(deck, parts, SL.maps.local, 'LocalDonors')],
    };
  }

  const every = { all: PNG, major: PNG, regional: PNG, local: PNG };
  let r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: every });
  check('logo supplied -> ClientLogo kept', r.logo, true);
  check('four maps supplied -> four kept', r.maps, [true, true, true, true]);

  r = imagePass({ maps: every });
  check('no logo -> ClientLogo deleted', r.logo, false);
  check('no logo -> maps untouched', r.maps, [true, true, true, true]);

  r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: { all: PNG, regional: PNG, local: PNG } });
  check('no major-donor map -> that placeholder deleted', r.maps, [true, false, true, true]);
  check('no major-donor map -> logo kept', r.logo, true);

  r = imagePass({ logo: { bytes: PNG, ext: 'png' }, maps: {} });
  check('maps object empty -> all four placeholders deleted', r.maps, [false, false, false, false]);

  // ------------------------------------------- Beyond the Totals (slide 4)
  // Each of the five is drawn only where the client supplied what it needs.
  // The designer's note - "if Clients don't track Portfolios or Moves
  // Management, automatically delete the last two" - needs no rule of its own:
  // a client who tracks neither leaves both fields empty.
  console.log('\nBeyond the Totals (slide 4)');
  const BTT = Fill.beyondTheTotalsMetrics;

  function bttPass(values) {
    const deck = new Deck(new Uint8Array(bytes));
    const parts = deck.slideParts();
    const part = parts[SL.takeaways - 1];
    const was = BTT.map(m => {
      const g = deck.groupContaining(part, m.shape);
      return g ? deck.shapeBox(part, g).y : null;
    });
    const log = Fill.beyondTheTotals(deck, part, values);
    const now = BTT.map(m => {
      const g = deck.groupContaining(part, m.shape);
      return g ? deck.shapeBox(part, g).y : null;
    });
    return {
      log: log,
      shown: BTT.map(m => has(deck, parts, SL.takeaways, m.shape)),
      labels: BTT.map(m => has(deck, parts, SL.takeaways, m.label)),
      text: BTT.map(m => deck.shapeText(part, m.shape)),
      frame: Fill.bttFrame.map(n => has(deck, parts, SL.takeaways, n)),
      // Is what is left centred on the column the five used to fill?
      centred: (function () {
        const live = now.filter(y => y !== null);
        if (!live.length || was.some(y => y === null)) return null;
        const span = was[was.length - 1] - was[0];
        const mid = was[0] + span / 2;
        return Math.abs((live[0] + live[live.length - 1]) / 2 - mid) <= 1;
      })(),
    };
  }

  const ALL = {
    BTTCostToRaiseDollar: 0.21, BTTMedianLifetimeValue: 2850, BTTRecurringGiftPct: 0.0951,
    BTTRelationshipManagers: 6, BTTPortfolioTracked: true, BTTDonorsInPortfolio: 0.25,
  };
  let b = bttPass(ALL);
  check('everything supplied -> all five drawn', b.shown, [true, true, true, true, true]);
  check('everything supplied -> all five labelled', b.labels, [true, true, true, true, true]);
  check('everything supplied -> the figures read right', b.text,
    ['$0.21', '$2,850', '10%', '6', '25%']);
  check('everything supplied -> nothing moves', b.log.moved, 0);
  check('everything supplied -> heading and rule kept', b.frame, [true, true]);

  b = bttPass(Object.assign({}, ALL, { BTTCostToRaiseDollar: '' }));
  check('no expenses -> cost to raise a dollar goes', b.shown, [false, true, true, true, true]);
  check('no expenses -> its label goes with it', b.labels, [false, true, true, true, true]);
  check('no expenses -> the other four are centred', b.centred, true);

  b = bttPass(Object.assign({}, ALL, {
    BTTRelationshipManagers: '', BTTPortfolioTracked: false, BTTDonorsInPortfolio: '' }));
  check('no portfolios or moves management -> the last two go', b.shown,
    [true, true, true, false, false]);
  check('no portfolios -> the first three are centred', b.centred, true);
  check('no portfolios -> heading and rule kept', b.frame, [true, true]);

  b = bttPass({ BTTCostToRaiseDollar: '', BTTMedianLifetimeValue: 100,
                BTTRecurringGiftPct: 0.0951, BTTRelationshipManagers: '',
                BTTPortfolioTracked: false, BTTDonorsInPortfolio: '' });
  check('only what the gifts can answer -> two drawn', b.shown,
    [false, true, true, false, false]);
  check('only two -> they are centred', b.centred, true);

  b = bttPass({});
  check('nothing supplied -> no metric drawn', b.shown, [false, false, false, false, false]);
  check('nothing supplied -> no label left over', b.labels, [false, false, false, false, false]);
  check('nothing supplied -> heading and rule go too', b.frame, [false, false]);

  // A zero is a figure, not a missing input: a client that raised nothing from
  // a portfolio should read 0%, not lose the metric.
  b = bttPass(Object.assign({}, ALL, { BTTDonorsInPortfolio: 0 }));
  check('zero donors in portfolio -> still drawn', b.shown[4], true);
  check('zero donors in portfolio -> reads 0%', b.text[4], '0%');
}

console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
