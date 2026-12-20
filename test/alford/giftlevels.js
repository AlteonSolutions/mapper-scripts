// The gift-level ladder for slides 8-10: no gaps, and the major-gift
// threshold is always one of its edges.
//
//   node test/alford/giftlevels.js
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'alford_ppt_compute'));
const { levelsFor, thresholdLevelIndex, giftLevels } = C._internals;

let fails = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log('FAIL %s\n        got  %j\n        want %j', label, got, want); }
  else console.log(' ok  %s', label);
}

// ---- no gaps, ever ---------------------------------------------------------
// Every amount has to land in exactly one level. The old ladder lost the round
// boundary amounts, which are the ones people actually give.
function levelOf(ladder, amount) {
  let hits = 0;
  for (let i = 0; i < ladder.length; i++) {
    const lo = ladder[i].from, hi = ladder[i + 1] ? ladder[i + 1].from : Infinity;
    if (amount >= lo && amount < hi) hits++;
  }
  return hits;
}
const amounts = [0, 0.01, 1, 249, 249.5, 250, 250.01, 499.99, 500, 999, 1000,
                 4999.99, 5000, 9999.99, 10000, 24999, 25000, 50000, 99999.99,
                 100000, 499999, 500000, 999999, 1000000, 5000000];
for (const t of [10000, 15000, 25000]) {
  const ladder = levelsFor(t);
  const bad = amounts.filter(a => levelOf(ladder, a) !== 1);
  check('threshold $' + t.toLocaleString() + ': every amount in exactly one level',
        bad, []);
}

// ---- the threshold is always an edge ---------------------------------------
for (const t of [250, 1000, 5000, 7500, 10000, 15000, 20000, 25000, 33000, 100000, 2000000]) {
  const ladder = levelsFor(t);
  const edges = ladder.map(l => l.from);
  const i = thresholdLevelIndex(t);
  const ok = edges.indexOf(t) >= 0 && ladder[i] && ladder[i].from === t;
  if (!ok) { fails++; console.log('FAIL $%s is not an edge; edges %j, index %d', t, edges, i); }
  else console.log(' ok  $%s is an edge, and slide 9 starts exactly there', t.toLocaleString());
}

// ---- a threshold already on the ladder changes nothing ---------------------
// The ladder's boundaries were chosen around where thresholds actually land -
// $10,000, $25,000, $50,000 and the like - so in practice the split below
// should almost never fire. Every boundary is checked rather than a couple,
// because this is the path nearly every real client takes and a label that
// drifted here would change decks that ought to be unchanged.
const base = giftLevels.map(l => l.label);
for (const t of giftLevels.map(l => l.from).filter(f => f > 0)) {
  check('$' + t.toLocaleString() + ' is a ladder boundary, so the ladder is untouched',
        levelsFor(t).map(l => l.label), base);
}

// ---- an odd threshold splits one level, with round edges either side -------
check('$15,000 splits the $10k level and keeps both halves round',
  levelsFor(15000).map(l => l.label).slice(5, 7),
  ['$10k - $14.9k', '$15k - $24.9k']);

check('$7,500 splits the $5k level',
  levelsFor(7500).map(l => l.label).slice(4, 6),
  ['$5k - $7.4k', '$7.5k - $9.9k']);

// Below the first boundary, the bottom level keeps its "& Below" shape.
check('$100 splits the bottom level',
  levelsFor(100).map(l => l.label).slice(0, 2),
  ['$99 & Below', '$100 - $249']);

// Above the top boundary, the top level keeps its "& Above" shape.
check('$2M splits the top level',
  levelsFor(2000000).map(l => l.label).slice(-2),
  ['$1M - $1.9M', '$2M & Above']);

// ---- the split lands where it should ---------------------------------------
// With a $15,000 threshold nobody below $15,000 may appear on Major Gifts.
const l15 = levelsFor(15000);
const i15 = thresholdLevelIndex(15000);
check('nothing below the threshold reaches the Major Gifts slide',
  l15.slice(i15).filter(l => l.from < 15000), []);
check('nothing at or above it is left on Below Major Gifts',
  l15.slice(0, i15).filter(l => l.from >= 15000), []);

console.log('\n%d failure(s)', fails);
process.exit(fails ? 1 : 0);
