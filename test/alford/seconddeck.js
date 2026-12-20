// Diffs the Development deck we built against the one the old pipeline made,
// skipping the original's four map slides since this build has no maps.
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const fs = require('fs');
const DeckMod = require(path.join(ROOT, 'alford_deck'));
const { Deck } = DeckMod;
const ORIG = process.env.ORIG_DECK || '/root/.claude/uploads/549be815-f0b1-5478-80b6-56e8fe15cd37/897eb3bb-Pulmonary_Fibrosis_Foundation_-_Development_Analytics.pptx';
const MINE = process.argv[2];

const theirs = new Deck(new Uint8Array(fs.readFileSync(ORIG)));
const mine = new Deck(new Uint8Array(fs.readFileSync(MINE)));
const a = mine.slideParts();
// A build with no maps drops the original's four map slides and comes out four
// short, so those are skipped to keep the two lined up. A build with maps does
// not, and skipping them then would compare one slide against another and call
// every text on both a difference.
//
// The map slides are found by the shapes on them, not by position. They were
// hardcoded as indices 15 to 18, which is where they sit in a deck with six
// slides already deleted and not where they sit in a full one - on a 26-slide
// deck that silently compared the wrong slides against each other and reported
// 46 shapes missing that were not.
const MAP_SHAPES = ['AllDonors', 'MajorDonors', 'RegionalDonors', 'LocalDonors'];
const theirParts = theirs.slideParts();
const mapIdx = theirParts.reduce(function (acc, p, i) {
  const names = theirs.shapeNames(p);
  if (MAP_SHAPES.some(function (n) { return names.indexOf(n) >= 0; })) acc.push(i);
  return acc;
}, []);
const mapless = a.length === theirParts.length - mapIdx.length && mapIdx.length > 0;
const b = mapless ? theirParts.filter((_, i) => mapIdx.indexOf(i) < 0) : theirParts;
if (mapless) {
  console.log('(ours has no maps, so the original\'s map slides %s are skipped)',
    mapIdx.map(i => i + 1).join(', '));
}
console.log('comparing %d slides against %d', a.length, b.length);

function runs(deck, part, name) {
  const xml = deck.xml(part);
  if (xml === null) return null;
  const sh = DeckMod._findShape(xml, name);
  if (!sh) return null;
  if (/<a:fld[^>]*type="slidenum"/.test(sh.xml)) return null;   // recomputed on open
  return (sh.xml.match(/<a:t>[\s\S]*?<\/a:t>/g) || []).map(r => r.slice(5, -6)).join('')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}
function chartNums(deck, part, name) {
  const cp = deck.chartPartFor(part, name);
  if (!cp) return null;
  const xml = deck.xml(cp) || '';
  const out = (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map(ser => {
    const o = /<c:order val="(\d+)"\/>/.exec(ser);
    const v = (ser.match(/<c:val>[\s\S]*?<\/c:val>/) || [''])[0];
    const pts = [];
    (v.match(/<c:pt idx="(\d+)"><c:v>([^<]*)<\/c:v><\/c:pt>/g) || []).forEach(p => {
      const m = /idx="(\d+)"><c:v>([^<]*)</.exec(p); pts[Number(m[1])] = m[2];
    });
    return { order: o ? Number(o[1]) : 0, vals: pts };
  });
  out.sort((a, b) => a.order - b.order);
  return out.map(s => s.vals).filter(s => s.length);
}
function chartCats(deck, part, name) {
  const cp = deck.chartPartFor(part, name);
  if (!cp) return null;
  const xml = deck.xml(cp) || '';
  return (xml.match(/<c:cat>[\s\S]*?<\/c:cat>/g) || [])
    .map(c => (c.match(/<c:v>([^<]*)<\/c:v>/g) || []).map(v => v.slice(5, -6)))
    .filter(s => s.length);
}
const near = (x, y) => {
  const p = parseFloat(x), q = parseFloat(y);
  if (isFinite(p) && isFinite(q)) return Math.abs(p - q) <= Math.max(1e-6, Math.abs(q) * 1e-9);
  return String(x) === String(y);
};

let tSame = 0, tDiff = 0, cSame = 0, cDiff = 0, absent = 0, kSame = 0, kDiff = 0;
const td = [], cd = [], kd = [];
for (let i = 0; i < Math.min(a.length, b.length); i++) {
  for (const n of new Set(theirs.shapeNames(b[i]).filter(x => x))) {
    const t2 = runs(theirs, b[i], n);
    if (t2 === null) continue;
    const t1 = runs(mine, a[i], n);
    if (t1 === null) { absent++; td.push([i + 1, n, '(not on our slide)', t2]); continue; }
    if (t1 === t2) tSame++; else { tDiff++; td.push([i + 1, n, t1, t2]); }

    const k2 = chartCats(theirs, b[i], n), k1 = chartCats(mine, a[i], n);
    if (k2 && k2.length) {
      const f = c => c.map(s => s.join(',')).join(' | ');
      const ok = k1 && k1.length === k2.length
        && k1.every((s, j) => s.length === k2[j].length && s.every((v, m) => near(v, k2[j][m])));
      if (ok) kSame++; else { kDiff++; kd.push([i + 1, n + ' (categories)', k1 ? f(k1) : '(none)', f(k2)]); }
    }
    const c2 = chartNums(theirs, b[i], n);
    if (!c2) continue;
    const c1 = chartNums(mine, a[i], n);
    const flat = c => c.map(s => s.join(',')).join(' | ');
    const ok = c1 && c1.length === c2.length
      && c1.every((s, j) => s.length === c2[j].length && s.every((v, k) => near(v, c2[j][k])));
    if (ok) cSame++; else { cDiff++; cd.push([i + 1, n, c1 ? flat(c1) : '(no chart)', flat(c2)]); }
  }
}
console.log('\ntext shapes identical : %d', tSame);
console.log('text shapes differing : %d', tDiff);
console.log('shapes not on ours    : %d', absent);
console.log('category axes identical: %d', kSame);
console.log('category axes differing: %d', kDiff);
console.log('charts identical      : %d', cSame);
console.log('charts differing      : %d', cDiff);
const show = (title, rows) => {
  if (!rows.length) return;
  console.log('\n' + title);
  for (const [s, n, g, w] of rows) {
    console.log('   slide %d  %s', s, n);
    console.log('      ours %s', JSON.stringify(g).slice(0, 165));
    console.log('      orig %s', JSON.stringify(w).slice(0, 165));
  }
};
show('text differences:', td);
show('chart differences:', cd);
show('category differences:', kd);
