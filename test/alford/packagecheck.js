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
      if (tg[1][0] === '#' && /\/hyperlink"/.test(r)) return;   // a place in this workbook, which Excel writes with no mode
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

  // 5. the package still says where its document is. An empty _rels/.rels has
  //    no dangling target to find, so nothing above notices - and Excel answers
  //    with "file format is not valid" rather than offering to repair.
  const root = text('_rels/.rels');
  if (!root) problems.push('no _rels/.rels');
  else {
    const main = (root.match(/<Relationship\b[^>]*\/>/g) || [])
      .filter(r => /officeDocument"/.test(r));
    if (!main.length) problems.push('_rels/.rels names no officeDocument part');
    else {
      const t = /Target="([^"]+)"/.exec(main[0]);
      if (!t || !zip[t[1].replace(/^\//, '')]) {
        problems.push('the officeDocument relationship points at nothing');
      }
    }
  }

  // 6. the element orders that are easy to get wrong by appending. A schema
  //    sequence is not a set: CT_Scaling runs logBase, orientation, max, min,
  //    and putting the max after the min is enough for PowerPoint to reject the
  //    chart and offer to repair the whole file.
  //
  // Only elements with no nesting of their own can be checked this cheaply. A
  // rule for c:dLbls was tried and withdrawn: each c:dLbl inside carries its own
  // spPr and txPr, and a flat scan reads those as the parent's children out of
  // order - it failed both originals, which are what define correct here.
  const ORDERS = [
    { inside: 'c:scaling', sequence: ['c:logBase', 'c:orientation', 'c:max', 'c:min'] },
  ];
  for (const p of names) {
    if (!p.endsWith('.xml')) continue;
    const s = text(p);
    for (const rule of ORDERS) {
      const re = new RegExp('<' + rule.inside + '>([\\s\\S]*?)</' + rule.inside + '>', 'g');
      let m;
      while ((m = re.exec(s))) {
        let last = -1;
        for (const child of m[1].match(/<([a-z0-9]+:[A-Za-z]+)\b/g) || []) {
          const at = rule.sequence.indexOf(child.slice(1));
          if (at < 0) continue;
          if (at < last) {
            problems.push(rule.inside + ' children out of order in ' + p
              + ' (' + child.slice(1) + ' after ' + rule.sequence[last] + ')');
            break;
          }
          last = at;
        }
      }
    }
  }

  // 6b. Two rules learned from decks PowerPoint refused. Both were well-formed
  //     XML and invalid documents, so nothing above saw them.
  for (const p of names) {
    if (!p.endsWith('.xml')) continue;
    const s = text(p);
    // endParaRPr closes a paragraph: nothing may follow it.
    for (const para of s.match(/<a:p>[\s\S]*?<\/a:p>/g) || []) {
      const at = para.indexOf('<a:endParaRPr');
      if (at < 0) continue;
      if (/<a:(r|br|fld)\b/.test(para.slice(at))) {
        problems.push('a:endParaRPr is not last in a paragraph in ' + p);
        break;
      }
    }
    // Run properties take at most one fill, and a:ln has a fill of its own, so
    // the outline is set aside before the rest is counted.
    // A self-closing rPr has to be matched on its own, or the pattern starts
    // there and runs to the next closing tag, swallowing whatever lies between.
    for (const rpr of s.match(/<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/g) || []) {
      if (rpr.endsWith('/>')) continue;
      const without = rpr.replace(/<a:ln\b(?:[^>]*\/>|[\s\S]*?<\/a:ln>)/, '');
      const fills = (without.match(/<a:(noFill|grpFill)\/>|<a:(solidFill|gradFill|blipFill|pattFill)\b/g) || []).length;
      if (fills > 1) { problems.push('a:rPr with ' + fills + ' fills in ' + p); break; }
    }
  }

  // 7. nothing left stranded. Orphan parts are legal, but both originals have
  //    none, and a deck that deleted slides without taking their charts' colour
  //    and style parts with them had 34.
  const live = new Set(['[Content_Types].xml', '_rels/.rels']);
  const walk = p => {
    if (live.has(p)) return;
    live.add(p);
    const rp = relsFor(p);
    if (!zip[rp]) return;
    live.add(rp);
    (text(rp).match(/<Relationship\b[^>]*\/>/g) || []).forEach(r => {
      if (/TargetMode="External"/.test(r)) return;
      const tg = /Target="([^"]+)"/.exec(r);
      if (!tg) return;
      const abs = resolve(p, tg[1]);
      if (abs && zip[abs]) walk(abs);
    });
  };
  (root ? (root.match(/Target="([^"]+)"/g) || []) : []).forEach(m => {
    const p = /"([^"]+)"/.exec(m)[1].replace(/^\//, '');
    if (zip[p]) walk(p);
  });
  const stranded = names.filter(n => !live.has(n) && !n.endsWith('/'));
  if (stranded.length) {
    problems.push(stranded.length + ' parts nothing can reach, e.g. ' + stranded.slice(0, 3).join(', '));
  }

  // 7b. every slide master is one the presentation lists. A master reachable
  //     only through a slide's layout is a master PowerPoint has no entry for,
  //     and it offers to repair the deck rather than open it. Duplicating a
  //     slide and copying its layout with it is how one gets there: the layout
  //     copy drags a second master, its other layouts and its theme behind it.
  if (zip['ppt/presentation.xml']) {
    const pres = text('ppt/presentation.xml');
    const presRels = text('ppt/_rels/presentation.xml.rels') || '';
    const targetOf = rid => {
      const r = new RegExp('<Relationship\\b[^>]*Id="' + rid + '"[^>]*/>').exec(presRels)
             || new RegExp('<Relationship\\b[^>]*Id="' + rid + '"[^>]*/>').exec(presRels);
      if (!r) return null;
      const t = /Target="([^"]+)"/.exec(r[0]);
      return t ? resolve('ppt/presentation.xml', t[1]) : null;
    };
    const listed = new Set();
    const lst = /<p:sldMasterIdLst>([\s\S]*?)<\/p:sldMasterIdLst>/.exec(pres);
    if (lst) {
      (lst[1].match(/r:id="([^"]+)"/g) || []).forEach(m => {
        const p = targetOf(/"([^"]+)"/.exec(m)[1]);
        if (p) listed.add(p);
      });
    }
    for (const p of names) {
      if (!/^ppt\/slideMasters\/[^/]+\.xml$/.test(p)) continue;
      if (!listed.has(p)) problems.push('slide master not in sldMasterIdLst: ' + p);
    }
    // ...and every slide's layout has to hang off one of those masters.
    for (const p of names) {
      if (!/^ppt\/slides\/slide\d+\.xml$/.test(p)) continue;
      const sr = text(relsFor(p));
      if (!sr) continue;
      const lay = /<Relationship\b[^>]*relationships\/slideLayout"[^>]*Target="([^"]+)"/.exec(sr)
               || /<Relationship\b[^>]*Target="([^"]+)"[^>]*relationships\/slideLayout"/.exec(sr);
      if (!lay) continue;
      const layPart = resolve(p, lay[1]);
      const lr = layPart && text(relsFor(layPart));
      if (!lr) continue;
      const mas = /<Relationship\b[^>]*relationships\/slideMaster"[^>]*Target="([^"]+)"/.exec(lr)
               || /<Relationship\b[^>]*Target="([^"]+)"[^>]*relationships\/slideMaster"/.exec(lr);
      if (!mas) continue;
      const masPart = resolve(layPart, mas[1]);
      if (masPart && !listed.has(masPart)) {
        problems.push(p + ' uses ' + layPart + ', whose master ' + masPart + ' the presentation does not list');
      }
    }
  }

  // 8. every xml part parses. No DOM here, so this is a shallow but real check:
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
