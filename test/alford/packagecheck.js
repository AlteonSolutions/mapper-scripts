/*
 * packagecheck.js — does this file satisfy the rules Office actually enforces?
 *
 * LibreOffice opens a lot of things Office refuses. It rendered both of these
 * deliverables perfectly while PowerPoint and Excel were offering to repair
 * them, so "it converted to a PDF" turned out to mean very little. These are
 * the structural rules an OPC package has to keep, checked directly:
 *
 *   - every part has a content type, from a Default on its extension or an
 *     Override naming it
 *   - every Override names a part that exists
 *   - every relationship points at a part that exists, or is external
 *   - every r:id used in a part's XML is declared in that part's rels
 *   - every .xml part parses
 *
 * Run it on anything: node packagecheck.js file.pptx file.xlsx ...
 */
'use strict';

const fs = require('fs');
const path = require('path');
const fflate = require('fflate');

const dec = new TextDecoder('utf-8');

function resolve(fromPart, target) {
  if (/^[a-z]+:\/\//i.test(target)) return null;
  if (target.startsWith('/')) return target.slice(1);
  const base = fromPart.split('/').slice(0, -1);
  target.split('/').forEach(seg => {
    if (seg === '..') base.pop();
    else if (seg !== '.') base.push(seg);
  });
  return base.join('/');
}
// A part's relationships live beside it, in a _rels folder, named after it.
function relsFor(part) {
  const i = part.lastIndexOf('/');
  return i < 0 ? '_rels/' + part + '.rels'
               : part.slice(0, i) + '/_rels' + part.slice(i) + '.rels';
}
// ...and the part a .rels file describes is the reverse of that.
function ownerOf(relsPart) {
  return relsPart.replace(/_rels\//, '').replace(/\.rels$/, '');
}

function check(file) {
  const zip = fflate.unzipSync(new Uint8Array(fs.readFileSync(file)));
  const names = Object.keys(zip);
  const text = p => (zip[p] ? dec.decode(zip[p]) : null);
  const problems = [];

  const ct = text('[Content_Types].xml');
  if (!ct) return { file, problems: ['no [Content_Types].xml'], parts: names.length };

  const defaults = {};
  (ct.match(/<Default\b[^>]*\/>/g) || []).forEach(d => {
    const e = /Extension="([^"]+)"/.exec(d);
    if (e) defaults[e[1].toLowerCase()] = true;
  });
  const overrides = {};
  (ct.match(/<Override\b[^>]*\/>/g) || []).forEach(o => {
    const p = /PartName="([^"]+)"/.exec(o);
    if (p) overrides[p[1].replace(/^\//, '')] = true;
  });

  // 1. every part typed, 2. every override real
  for (const p of names) {
    if (p === '[Content_Types].xml' || p.endsWith('/')) continue;
    if (overrides[p]) continue;
    // path.extname gives '' for a name that is all extension, like '.rels',
    // so take whatever follows the last dot in the file name itself.
    const base = p.slice(p.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    const ext = dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
    if (defaults[ext]) continue;
    problems.push('no content type for ' + p);
  }
  for (const p of Object.keys(overrides)) {
    if (!zip[p]) problems.push('content type names a part that is not there: ' + p);
  }

  // 3. every relationship resolves, and 4. every r:id used is declared
  for (const rp of names) {
    if (!rp.endsWith('.rels')) continue;
    const owner = ownerOf(rp);
    if (owner && !zip[owner] && owner !== '') problems.push('relationships for a part that is not there: ' + rp);
    const declared = {};
    (text(rp).match(/<Relationship\b[^>]*\/>/g) || []).forEach(r => {
      const id = /Id="([^"]+)"/.exec(r);
      const tg = /Target="([^"]+)"/.exec(r);
      if (id) declared[id[1]] = true;
      if (!tg || /TargetMode="External"/.test(r)) return;
      const abs = resolve(owner || 'x', tg[1]);
      if (abs && !zip[abs]) problems.push('relationship points at nothing: ' + rp + ' -> ' + tg[1]);
    });
    if (!owner || !zip[owner]) continue;
    const body = text(owner);
    if (body === null || /[\x00-\x08]/.test(body.slice(0, 200))) continue;   // binary part
    const used = new Set();
    (body.match(/r:(?:id|embed|link|pict|dm|lo|qs|cs)="([^"]+)"/g) || []).forEach(m => {
      used.add(/"([^"]+)"/.exec(m)[1]);
    });
    for (const id of used) {
      if (!declared[id]) problems.push('part uses an undeclared relationship: ' + owner + ' -> ' + id);
    }
  }

  // 5. every xml part parses. No DOM here, so this is a shallow but real check:
  //    tags balance and nothing is left open.
  for (const p of names) {
    if (!/\.(xml|rels)$/.test(p)) continue;
    const s = text(p);
    const stack = [];
    const tag = /<(\/?)([A-Za-z_][\w.:-]*)([^>]*?)(\/?)>/g;
    let m, broke = null;
    while ((m = tag.exec(s))) {
      if (m[3].endsWith('/') || m[4] === '/') continue;
      if (m[1] === '/') {
        if (stack.pop() !== m[2]) { broke = m[2]; break; }
      } else stack.push(m[2]);
    }
    if (broke) problems.push('tags do not balance in ' + p + ' (at </' + broke + '>)');
    else if (stack.length) problems.push('unclosed <' + stack[stack.length - 1] + '> in ' + p);
  }

  return { file, problems, parts: names.length };
}

let bad = 0;
for (const f of process.argv.slice(2)) {
  const r = check(f);
  console.log('%s  (%d parts)', path.basename(r.file), r.parts);
  if (!r.problems.length) console.log('   package is sound');
  else {
    bad += r.problems.length;
    // one line per distinct problem, with a count where it repeats
    const seen = new Map();
    r.problems.forEach(p => seen.set(p, (seen.get(p) || 0) + 1));
    for (const [p, n] of seen) console.log('   %s%s', p, n > 1 ? '  (x' + n + ')' : '');
  }
}
process.exit(bad ? 1 : 0);
