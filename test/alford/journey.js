/*
 * journey.js — the donor journey, where there is nothing to compare against.
 *
 *   node test/alford/journey.js [data file.xlsx]
 *
 * These six slides are new in Analytics 2.0 and measure something the old
 * three did not, so no delivered deck holds the right answer and no diff can
 * find a wrong one. What is left is arithmetic that must hold whatever the
 * data, and a decision table that can be driven case by case:
 *
 *   - the five statuses partition the cohort, so the per-100 counts total
 *     exactly 100 on every slide, every time
 *   - largest-remainder rounding, because rounding each to nearest
 *     independently gives 99 or 101 and a grid with a hole in it
 *   - one sentence per slide, first matching rule wins
 *
 * Given a real data file it also checks the partition against it, which is
 * where an assumption about the retention column would show up.
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const Fill = require(path.join(ROOT, 'alford_deck_fill'));
const C = require(path.join(ROOT, 'alford_ppt_compute'));
const { per100 } = C._internals;

let pass = 0, fail = 0;
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '\n         got  ' + g + '\n         want ' + w); }
}
const sums = a => a.reduce((x, y) => x + y, 0);

// ------------------------------------------------------------- per100
console.log('\nper-100 counts (largest remainder)');
check('already whole percents', per100([20, 20, 20, 20, 20]), [20, 20, 20, 20, 20]);
check('everything in one status', per100([7, 0, 0, 0, 0]), [100, 0, 0, 0, 0]);
check('nothing at all', per100([0, 0, 0, 0, 0]), [0, 0, 0, 0, 0]);
// Three equal thirds round down to 33 each and leave one figure spare.
check('thirds still fill the grid', sums(per100([1, 1, 1, 0, 0])), 100);
check('thirds give the spare to one of them', per100([1, 1, 1, 0, 0]), [34, 33, 33, 0, 0]);
// Six equal shares: each is 16.66, so five spares to hand out.
check('sixths still fill the grid', sums(per100([1, 1, 1, 1, 1, 1])), 100);
// A status with a real but tiny share must not be rounded out of existence
// in a way that breaks the total.
check('one donor in a thousand', sums(per100([999, 1, 0, 0, 0])), 100);
check('every awkward split totals 100',
  [[1, 2, 3, 4, 5], [7, 11, 13, 17, 19], [1, 1, 1, 1, 1], [100, 1, 1, 1, 1], [3, 3, 3, 0, 1]]
    .map(c => sums(per100(c))), [100, 100, 100, 100, 100]);

// ------------------------------------------------- the sentence per slide
console.log('\ncommentary (first matching rule wins)');
// counts[t] = [gave more, same, less, came back, lapsed]; t = 0 is the base year.
function journey(counts, over) {
  const n = counts.length - 1;
  const years = []; for (let i = 0; i <= n; i++) years.push('FY' + (20 + i));
  return Object.assign({
    years, cohort: 1000, counts, benchmark: 45,
    donors: counts.map(() => 500),
    medians: counts.map((c, t) => t === 0 ? null : [100, 100, 100, 100]),
    lift: counts.map(() => 0), loss: counts.map(() => 0),
    baseTotal: 100000, baseMedian: 100, baseMajor: 10,
  }, over || {});
}
const say = (j, t) => Fill.journeySentence(j, t);

const base = journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [10, 10, 10, 5, 65]]);
check('base year counts the follow-up years in words',
  say(base, 0).includes('over the next three years'.replace('over', 'Over')), true);
check('base year names the cohort and the first year',
  say(base, 0).startsWith('Each figure stands for 1 of every 100 of your 1,000 donors in FY20.'), true);

check('first year above the benchmark',
  say(journey([null, [20, 20, 20, 0, 40]]), 1),
  '60 of every 100 came back for a second year, above the national average of about 45.');
check('first year below it',
  say(journey([null, [5, 5, 5, 0, 85]]), 1),
  'Only 15 of every 100 came back for a second year, below the national average of about 45.');
check('first year in line with it',
  say(journey([null, [15, 15, 15, 0, 55]]), 1),
  '45 of every 100 came back for a second year, in line with the national average of about 45.');

// Middle years, in the order the rules are tried.
const mid = c => journey([null, [10, 10, 10, 0, 70], c, [10, 10, 10, 5, 65]]);
check('a net gain is reported as money',
  say(journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [10, 10, 10, 5, 65]],
    { lift: [0, 0, 5000, 0], loss: [0, 0, 1000, 0] }), 2),
  'Upgrades and returning donors outweighed downgrades and lapses this year, a net gain of $4,000.');
check('the best year for returning donors, group growing',
  say(journey([null, [5, 5, 5, 0, 85], [10, 10, 10, 9, 61], [5, 5, 5, 2, 83]]), 2),
  '9 lapsed donors came back this year, the most of any year, helping the group grow this year.');
check('the best year for returning donors, group still shrinking',
  say(journey([null, [20, 20, 20, 0, 40], [10, 10, 10, 9, 61], [5, 5, 5, 2, 83]]), 2),
  '9 lapsed donors came back this year, the most of any year, though the group still shrank overall.');
// Two years tie for the most donors back: neither may claim "the most",
// because each slide is read beside the other.
const tied = journey([null, [5, 5, 5, 0, 85], [10, 10, 10, 9, 61], [10, 10, 10, 9, 61], [5, 5, 5, 2, 83]]);
check('a tie for returning donors says "matching", first of the two',
  say(tied, 2),
  '9 lapsed donors came back this year, matching the most of any year, helping the group grow this year.');
check('a tie for returning donors says "matching", second of the two',
  say(tied, 3).startsWith('9 lapsed donors came back this year, matching the most of any year, '), true);
check('levelling off', say(mid([10, 10, 10, 0, 70]), 2),
  'Retention is leveling off, with 30 of every 100 still giving.');
check('the steepest drop', say(journey(
  [null, [20, 20, 20, 0, 40], [5, 5, 5, 0, 85], [4, 4, 4, 0, 88]]), 2),
  'The steepest drop since the first year: the group fell from 60 to 15 of every 100.');
// The steepest-drop rule is tried before these two, so the fixture has to
// put its worst year somewhere other than the one being asked about.
check('more scaled back than stepped up', say(journey(
  [null, [20, 20, 20, 0, 40], [4, 10, 20, 0, 66], [1, 1, 1, 0, 97]]), 2),
  'More donors scaled back (20) than stepped up (4), and 34 of every 100 are still giving.');
check('more stepped up than scaled back', say(journey(
  [null, [20, 20, 20, 0, 40], [20, 10, 4, 0, 66], [1, 1, 1, 0, 97]]), 2),
  'More donors stepped up (20) than scaled back (4), with 34 of every 100 still giving.');

// Final year.
check('final year leads on the fraction still giving, and the step up',
  say(journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [22, 22, 22, 5, 29]],
    { medians: [null, [200, 1, 1, 1], [1, 1, 1, 1], [900, 1, 1, 1]] }), 3),
  'After three years, about two in three of the original donors are still giving, and those who '
  + 'stepped up now give a $900 median gift, up from $200 in FY21.');
// The fractions are a ladder and the deck says them in words, so each rung
// is checked at the share that should reach it.
const fracAt = p => say(journey([null, [1, 1, 1, 0, 97], [p, 0, 0, 0, 100 - p]]), 2)
  .replace('After two years, ', '').replace(' of the original donors are still giving.', '');
check('the fraction wording follows the share still giving',
  [80, 66, 55, 50, 46, 45, 35, 30, 25, 22, 19, 18, 12, 10, 5].map(fracAt),
  ['about two in three', 'about two in three', 'over half', 'over half',
   'nearly half', 'nearly half', 'about one in three', 'about one in three',
   'about one in four', 'about one in four', 'about one in five', 'about one in five',
   'about one in eight', 'about one in ten', 'fewer than one in ten']);
check('"but" when fewer than half are left',
  say(journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [5, 5, 5, 5, 80]],
    { medians: [null, [200, 1, 1, 1], [1, 1, 1, 1], [900, 1, 1, 1]] }), 3).includes(', but those who stepped up'),
  true);
check('falls back to the returning donors',
  say(journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [10, 10, 10, 7, 63]]), 3),
  'After three years, about one in three of the original donors are still giving, including 7 who '
  + 'came back after time away.');
check('and to nothing at all when there is nothing to add',
  say(journey([null, [10, 10, 10, 0, 70], [10, 10, 10, 5, 65], [10, 10, 10, 0, 70]]), 3),
  'After three years, about one in three of the original donors are still giving.');

// --------------------------------------------------------- what gets bolded
// The commentary and footnote are built at run time with the client's figures
// in them, and those figures are what the sentence is about.
console.log('\nemphasis');
const marked = t => Fill.emphasise(t).map(s => s.bold ? '[' + s.text + ']' : s.text).join('');
check('the figures carry, the words do not',
  marked('44 of every 100 came back for a second year, in line with the national average of about 45.'),
  '[44] of every 100 came back for a second year, in line with the national average of about [45].');
check('money and fiscal years count as figures',
  marked('those who stepped up now give a $515 median gift, up from $251 in FY23.'),
  'those who stepped up now give a [$515] median gift, up from [$251] in [FY23].');
check('"1 of every 100" is the unit, not a finding',
  marked('Each figure stands for 1 of every 100 of your 1,284 donors in FY20.'),
  'Each figure stands for 1 of every 100 of your [1,284] donors in [FY20].');
check('percentages too',
  marked('Each figure represents about 1% of the 249 donors.'),
  'Each figure represents about [1%] of the [249] donors.');
check('a sentence with no figures is left whole',
  Fill.emphasise('No gift this year'), [{ text: 'No gift this year', bold: false }]);
check('nothing is lost or duplicated',
  [ '44 of every 100 came back, a net gain of $46,562 in FY23.',
    'More donors scaled back (20) than stepped up (4), and 34 of every 100 are still giving.' ]
    .map(t => Fill.emphasise(t).map(s => s.text).join('') === t), [true, true]);

// ------------------------------------------------- against a real data file
const DATA = process.argv[2];
if (!DATA) {
  console.log('\n(pass a processed data file to check the partition against real data)');
} else {
  console.log('\nthe partition, on ' + path.basename(DATA));
  const XLSX = require(path.join(ROOT, 'node_modules/xlsx'));
  const wb = XLSX.readFile(DATA, { cellFormula: false, cellNF: false });
  const sheet = n => {
    const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
    return { columns: a[0], rows: a.slice(1) };
  };
  const v = C.compute(sheet('Gift Data'), sheet('Constituent Data'), { threshold: 10000 });
  const j = v.charts.journey;
  if (!j) {
    console.log('  -- this file has too few years for a journey');
  } else {
    check('a slide per year, base plus follow-ups', j.counts.length, j.years.length);
    check('every slide\'s five statuses total 100',
      j.counts.map(c => c === null ? 100 : sums(c)).filter(x => x !== 100), []);
    check('nobody comes back in the first follow-up year', j.counts[1][3], 0);
    check('the cohort is the base year\'s donors', j.donors[0], j.cohort);
    // Still-giving per 100 should track the real count of cohort members who
    // gave, within the rounding the grid forces.
    const drift = j.counts.map((c, t) => {
      if (!c) return 0;
      return Math.abs((c[0] + c[1] + c[2] + c[3]) - Math.round(j.donors[t] / j.cohort * 100));
    });
    check('still-giving agrees with the donor count, within a figure',
      drift.filter(d => d > 1), []);
    console.log('     cohort %s over %s', j.cohort.toLocaleString('en-US'), j.years.join(' '));
  }
}

console.log('\n%d checked, %d failing', pass + fail, fail);
process.exit(fail ? 1 : 0);
