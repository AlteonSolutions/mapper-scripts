# For every element, the sequence of its direct children. A sequence that
# appears in our output but in neither the template nor a delivered deck is
# something only our editing produces - which is where to look.
import zipfile, re, sys, collections

def seqs(path, want):
    z = zipfile.ZipFile(path)
    out = collections.defaultdict(set)
    for n in z.namelist():
        if not re.match(want, n): continue
        s = z.read(n).decode('utf8', 'ignore')
        stack = []            # (name, [children])
        for m in re.finditer(r'<(/?)([A-Za-z_][\w.:-]*)([^>]*?)(/?)>', s):
            close, name, attrs, sc = m.groups()
            if name.startswith('?') or name.startswith('!'): continue
            if close:
                if stack and stack[-1][0] == name:
                    nm, kids = stack.pop()
                    out[nm].add(' '.join(kids))
                    if stack: stack[-1][1].append(nm)
            elif sc == '/' or attrs.endswith('/'):
                if stack: stack[-1][1].append(name)
                out[name].add('')
            else:
                stack.append((name, []))
    return out

want = r'.*\.(xml|rels)$'
mine = seqs(sys.argv[1], want)
controls = collections.defaultdict(set)
for c in sys.argv[2:]:
    for k, v in seqs(c, want).items(): controls[k] |= v

novel = []
for el, ss in mine.items():
    for s in ss:
        if s not in controls.get(el, set()):
            novel.append((el, s))
print(len(novel), 'child sequences ours has that no control does')
for el, s in sorted(novel)[:40]:
    print('   <%s> : %s' % (el, s[:150] if s else '(empty)'))
