// Compares the deck this builds against the one the client was sent, slide by
// slide and shape by shape: every text run, and every number cached in every
// chart. Both decks have the same slides in the same order once the deletions
// are done, so a shape is matched by its slide position and its name.
const fs = require('fs');
const XLSX = require('/home/user/mapper-scripts/node_modules/xlsx');
const DeckMod = require('/home/user/mapper-scripts/alford_deck');
const { Deck } = DeckMod;
const { fill } = require('/home/user/mapper-scripts/alford_deck_fill');
const { compute } = require('/home/user/mapper-scripts/alford_ppt_compute');

const REF = 'ref/2026.10.21 14.50/Pulmonary Fibrosis Foundation - Corporate Analytics';
const wb = XLSX.readFile(REF + '.xlsm', { cellFormula: false, cellNF: false });
const sheet = n => {
  const a = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' });
  return { columns: a[0], rows: a.slice(1) };
};
const values = compute(sheet('Gift Data'), sheet('Constituent Data'), {
  fyStartMonth: 'July', threshold: 10000,
  eventNames: ['Webinars', 'All Other Events', ''], spotlightNames: ['', ''],
  clientName: 'Pulmonary Fibrosis Foundation - Corporate',
  returnContact: 'Mary Petersen', returnEmail: 'mary@heyfundraiser.com',
  boardMemberNumber: 18,
});

const mine = new Deck(new Uint8Array(fs.readFileSync('in/Alford_Template.pptx')));
fill(mine, values, { XLSX, now: new Date(2026, 9, 1), images: false });
const theirs = new Deck(new Uint8Array(fs.readFileSync(REF + '.pptx')));

const a = mine.slideParts(), b = theirs.slideParts();
console.log('slides: ours %d, delivered %d\n', a.length, b.length);

// Text of a shape, with slide-number fields left out: PowerPoint recomputes
// those on open, so whatever is cached in either file means nothing.
function runs(deck, part, name) {
  const xml = deck.xml(part);
  if (xml === null) return null;
  const sh = DeckMod._findShape(xml, name);
  if (!sh) return null;
  if (/<a:fld[^>]*type="slidenum"/.test(sh.xml)) return null;
  return (sh.xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || []).map(r => r.slice(5, -6)).join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
function chartNumbers(deck, part, name) {
  const cp = deck.chartPartFor(part, name);
  if (!cp) return null;
  const xml = deck.xml(cp) || '';
  // An empty cache plots nothing, so it is not a difference either way: the
  // delivered deck keeps one where a series was dropped.
  return (xml.match(/<c:numCache>[\s\S]*?<\/c:numCache>/g) || [])
    .map(c => (c.match(/<c:v>([^<]*)<\/c:v>/g) || []).map(v => v.slice(5, -6)))
    .filter(s => s.length);
}

let textSame = 0, textDiff = 0, chartSame = 0, chartDiff = 0, absent = 0;
const td = [], cd = [];
const near = (x, y) => {
  const p = parseFloat(x), q = parseFloat(y);
  if (isFinite(p) && isFinite(q)) return Math.abs(p - q) <= Math.max(1e-6, Math.abs(q) * 1e-9);
  return String(x) === String(y);
};

for (let i = 0; i < Math.min(a.length, b.length); i++) {
  const names = theirs.shapeNames(b[i]).filter(n => n);
  for (const n of new Set(names)) {
    const t1 = runs(mine, a[i], n), t2 = runs(theirs, b[i], n);
    if (t2 === null) continue;
    if (t1 === null) { absent++; td.push([i + 1, n, '(shape not on our slide)', t2]); continue; }
    if (t1 === t2) textSame++; else { textDiff++; td.push([i + 1, n, t1, t2]); }

    const c1 = chartNumbers(mine, a[i], n), c2 = chartNumbers(theirs, b[i], n);
    if (!c2) continue;
    if (!c1) { cd.push([i + 1, n, '(no chart on ours)', '']); chartDiff++; continue; }
    const flat = c => c.map(s => s.join(',')).join(' | ');
    const ok = c1.length === c2.length
      && c1.every((s, j) => s.length === c2[j].length && s.every((v, k) => near(v, c2[j][k])));
    if (ok) chartSame++; else { chartDiff++; cd.push([i + 1, n, flat(c1), flat(c2)]); }
  }
}

// Differences with a known cause, each checked by hand and recorded here so a
// new one cannot hide among them.
const KNOWN = {
  // PowerPoint renames a pasted shape, so the legend copied onto 9 and 10 keeps
  // the names it has on slide 8 instead of the delivered deck's new ones.
  '9:Group 6': 1, '9:Group 7': 1, '9:Group 8': 1,
  '9:Rectangle 9': 1, '9:Rectangle 11': 1, '9:Rectangle 13': 1,
  '10:Group 6': 1, '10:Group 7': 1, '10:Group 8': 1,
  '10:Rectangle 9': 1, '10:Rectangle 11': 1, '10:Rectangle 13': 1,
  // The macro writes a formatted percentage string into the donut's cell, so
  // Excel reads back 0.34 where the rate is 0.3387. Ours keeps the full value.
  '11:Individuals': 1, '11:IndividualsChart': 1,
  '11:Corporations': 1, '11:CorporationsChart': 1,
  // Same rounding, on the average-gift bars.
  '4:AverageGiftChart': 1,
  // The macro deletes two rows too many from slide 10's copy of the chart,
  // which drops the last year's bar from its top gift level.
  '10:Distribution by Gift Level': 1,
  // The reference workbook's year row is reversed (see alford_ppt_compute),
  // so its retention-by-level chart pairs the wrong years.
  '12:RetentionByAmount': 1,
};
const split = rows => {
  const k = [], u = [];
  rows.forEach(r => (KNOWN[r[0] + ':' + r[1]] ? k : u).push(r));
  return [k, u];
};
const [tdKnown, tdNew] = split(td);
const [cdKnown, cdNew] = split(cd);

console.log('text shapes identical    : %d', textSame);
console.log('text shapes differing    : %d', textDiff);
console.log('shapes missing from ours : %d  (%d explained)', absent, tdKnown.length);
console.log('charts identical         : %d', chartSame);
console.log('charts differing         : %d  (%d explained)', chartDiff, cdKnown.length);
console.log('UNEXPLAINED differences  : %d', tdNew.length + cdNew.length);
const show = (title, rows) => {
  if (!rows.length) return;
  console.log('\n' + title);
  for (const [s, n, g, w] of rows) {
    console.log('   slide %d  %s', s, n);
    console.log('      ours      %s', JSON.stringify(g).slice(0, 170));
    console.log('      delivered %s', JSON.stringify(w).slice(0, 170));
  }
};
show('unexplained text differences:', tdNew);
show('unexplained chart differences:', cdNew);
