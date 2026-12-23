"""A stand-in for a changed sentence, in a free offline voice, until the script is final.

    python3 draft.py <clip> <seconds of the clip to keep> "<the new sentence>"

Writes vo/draft/<clip>.flac: the start of vo/<clip>.flac as it is, then the new
sentence, fitted to the time the old one took so nothing after it moves. mix.py plays
a draft in place of the real clip. Needs pico2wave (apt install libttspico-utils)."""
import os, subprocess, sys, tempfile, wave, numpy as np
clip, keep, text = sys.argv[1], float(sys.argv[2]), sys.argv[3]
sr = 48000
def read(f, *af):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, *af, '-f', 's16le', '-ac', '1', '-ar', str(sr), '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.int16) / 32768
def trim(x):
    loud = np.flatnonzero(np.abs(x) > 0.01); return x[loud[0]:loud[-1] + 1]
rms = lambda x: np.sqrt(np.mean(x ** 2))
jo = read(f'vo/{clip}.flac'); head, old = jo[:int(keep * sr)], trim(jo[int(keep * sr):])
with tempfile.TemporaryDirectory() as d:
    w = d + '/s.wav'; subprocess.run(['pico2wave', '-l', 'en-US', '-w', w, text], check=True)
    pace = len(trim(read(w))) / len(old)
    assert 0.7 < pace < 1.4, f'{clip}: the new sentence is {pace:.2f}x the old one, too far to fit; give the clip a new length in vo.js'
    new = trim(read(w, '-af', f'atempo={pace:.4f}'))
new = new * rms(old) / rms(new)
out = np.zeros(len(jo)); out[:len(head)] = head
n = min(len(new), len(out) - len(head)); out[len(head):len(head) + n] = new[:n]
os.makedirs('vo/draft', exist_ok=True)
p = subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', f'vo/draft/{clip}.flac'],
                   input=(np.clip(out, -1, 1) * 32767).astype(np.int16).tobytes(), check=True)
print(clip, f'pace {pace:.2f}', f'{len(out) / sr:.3f}s', 'cut', max(0, len(new) - n))
