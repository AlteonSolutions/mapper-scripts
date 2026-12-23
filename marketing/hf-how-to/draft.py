"""A stand-in for changed narration, in a free offline voice, until the script is final.

    python3 draft.py <clip> <part> [<part> ...]

A part is either new words to speak, or a stretch of the clip as Jo already recorded it,
as from-to in seconds ("0-4.30", or "1.50-" to the end). They play in the order given.
Writes vo/draft/<clip>.flac and the clip's new length in vo.js, so the video re-times
itself. mix.py plays a draft in place of the real clip. Needs pico2wave (apt install
libttspico-utils)."""
import json, os, re, subprocess, sys, tempfile, numpy as np
clip, parts, sr = sys.argv[1], sys.argv[2:], 48000
def read(f, *af):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, *af, '-f', 's16le', '-ac', '1', '-ar', str(sr), '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.int16) / 32768
def trim(x):
    loud = np.flatnonzero(np.abs(x) > 0.01); return x[loud[0]:loud[-1] + 1]
rms = lambda x: np.sqrt(np.mean(x ** 2))
own = f'vo/{clip}.flac'; level = rms(trim(read(own if os.path.exists(own) else 'vo/g1.flac')))
out = []
for i, p in enumerate(parts):
    span = re.fullmatch(r'([\d.]+)-([\d.]*)', p)
    if span:
        x = read(own); out.append(x[int(float(span[1]) * sr):int(float(span[2]) * sr) if span[2] else len(x)]); continue
    with tempfile.TemporaryDirectory() as d:
        w = d + '/s.wav'; subprocess.run(['pico2wave', '-l', 'en-US', '-w', w, p], check=True)
        x = trim(read(w, '-af', 'atempo=1.08'))       # about Jo's pace
    out.append(np.concatenate([x * level / rms(x), np.zeros(int(sr * (0.35 if i + 1 < len(parts) else 0.15)))]))
out = np.concatenate(out)
os.makedirs('vo/draft', exist_ok=True)
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', f'vo/draft/{clip}.flac'],
               input=(np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes(), check=True)
js = open('vo.js').read(); m = re.match(r'window\.VO=(\{.*?\});', js)
vo = json.loads(m[1]); was = vo.get(clip); vo[clip] = round(len(out) / sr, 3)
open('vo.js', 'w').write('window.VO=' + json.dumps(vo) + ';' + js[m.end():])
print(clip, was, '->', vo[clip])
